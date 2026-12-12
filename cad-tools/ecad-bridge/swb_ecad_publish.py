#!/usr/bin/env python3
"""SoundWorkbench One-Click ECAD Release Publisher (Cadence OrCAD CIS & Altium Designer).

Pure Python 3 standard-library CLI (zero external pip dependencies required on Windows).
Validates ECAD BOM CSVs, reconciles against live NocoBase PLM SAP catalog, builds a
deterministic timestamped manufacturing ZIP with SHA-256 manifest (release-manifest.json),
and performs idempotent SHA-256-checked uploads to the PLM controlled electronic vault.

Security:
- Zero hardcoded tokens, passwords, or PII.
- Reads credentials strictly from --token, env (PLM_API_TOKEN / NOCOBASE_API_TOKEN),
  or user-local config (~/.soundworkbench/plm-credentials.json). Never logs secrets.
"""

from __future__ import annotations

import argparse
import base64
import csv
import datetime as dt
import hashlib
import io
import json
import os
import re
import stat
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from dataclasses import asdict, dataclass, field
from pathlib import Path, PurePosixPath
from typing import Any, Dict, List, Optional, Sequence, Tuple

DEFAULT_BASE_URL = "https://workbench.example.com"
MAX_VAULT_UPLOAD_BYTES = 15 * 1024 * 1024  # Matches NocoBase plm-vault-service.ts (15 MB)
MAX_GERBER_ZIP_MEMBERS = 2000
MAX_GERBER_ZIP_UNCOMPRESSED_BYTES = 50 * 1024 * 1024  # 50 MB zip-bomb cap
FIXED_ZIP_DATETIME = (2026, 1, 1, 0, 0, 0)
DEPRECATED_LIFECYCLES = {"已停用", "obsolete", "deprecated", "nrnd", "discontinued", "eol"}

TOOL_DISPLAY_MAP = {
    "cadence": "Cadence",
    "orcad": "Cadence",
    "altium": "Altium",
}

COLUMN_ALIASES: Dict[str, Tuple[str, ...]] = {
    "designator": (
        "designator",
        "reference",
        "refdes",
        "partreference",
        "referencedesignator",
        "ref",
        "位号",
        "参考位号",
    ),
    "quantity": ("quantity", "qty", "count", "数量", "用量"),
    "ipn": (
        "ipn",
        "sapcode",
        "sappartnumber",
        "partnumber",
        "sap",
        "material",
        "materialnumber",
        "料号",
        "sap料号",
        "物料编码",
        "内部料号",
    ),
    "mpn": (
        "mpn",
        "manufacturerpartnumber",
        "mfrpartnumber",
        "supplierpartnumber1",
        "厂商料号",
        "制造商料号",
    ),
    "manufacturer": (
        "manufacturer",
        "vendor",
        "supplier1",
        "mfr",
        "brand",
        "厂商",
        "制造商",
        "供应商",
    ),
    "value": ("value", "comment", "valuespec", "spec", "规格", "参数", "规格型号"),
    "footprint": ("footprint", "pcbfootprint", "package", "封装", "pcb封装"),
    "description": ("description", "partname", "name", "物料名称", "名称", "描述"),
    "unit": ("unit", "baseunit", "单位", "基本单位"),
    "fitted": ("fitted", "dnp", "dni", "populate", "assembly", "是否贴片"),
}


@dataclass
class BomLine:
    line_no: int
    designator: str
    refdes_list: List[str]
    quantity: float
    ipn: str
    mpn: str = ""
    manufacturer: str = ""
    value: str = ""
    footprint: str = ""
    description: str = ""
    unit: str = "EA"


@dataclass
class ValidationIssue:
    severity: str  # "error" | "warning"
    code: str
    message: str
    refdes: List[str] = field(default_factory=list)
    sap_code: str = ""
    line_no: Optional[int] = None


@dataclass
class ParsedBomResult:
    rows: List[BomLine]
    issues: List[ValidationIssue]
    skipped_dnp_count: int
    detected_columns: Dict[str, str]
    encoding: str


class PlmApiError(RuntimeError):
    def __init__(self, status: int, code: str, message: str, details: Optional[Any] = None) -> None:
        super().__init__(f"HTTP {status} [{code}]: {message}")
        self.status = status
        self.code = code
        self.message = message
        self.details = details


def _norm_header(raw: str) -> str:
    cleaned = raw.strip().lstrip("\ufeff").lower()
    return re.sub(r"[\s_\-./()（）\[\]:：]+", "", cleaned)


def _split_refdes(raw: str) -> List[str]:
    if not raw or not raw.strip():
        return []
    tokens = [t.strip() for t in re.split(r"[,;，；\s]+", raw.strip()) if t.strip()]
    return tokens


def _is_dnp_row(fitted_val: str, value_val: str, ipn_val: str) -> bool:
    f = fitted_val.strip().lower()
    if f in {"not fitted", "dnp", "dni", "no", "false", "0", "不贴", "不贴片", "nc"}:
        return True
    v = value_val.strip().lower()
    if v in {"dnp", "dni", "not fitted"} and not ipn_val.strip():
        return True
    return False


def _read_text_with_fallback(path: Path) -> Tuple[str, str]:
    raw = path.read_bytes()
    for enc in ("utf-8-sig", "utf-8", "gb18030"):
        try:
            return raw.decode(enc), enc
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace"), "utf-8-replace"


def _detect_delimiter(sample_lines: Sequence[str]) -> str:
    non_empty = [line for line in sample_lines if line.strip()][:10]
    if not non_empty:
        return ","
    candidates = [",", "\t", ";"]
    scores: Dict[str, int] = {}
    for delim in candidates:
        counts = [line.count(delim) for line in non_empty]
        scores[delim] = max(counts) if counts else 0
    best = max(candidates, key=lambda d: (scores[d], 1 if d == "," else 0))
    return best if scores[best] > 0 else ","


def _map_columns(header_cells: Sequence[str]) -> Tuple[Dict[str, int], Dict[str, str]]:
    col_indices: Dict[str, int] = {}
    col_names: Dict[str, str] = {}
    alias_lookup: Dict[str, str] = {}
    for canonical, aliases in COLUMN_ALIASES.items():
        for alias in aliases:
            alias_lookup[_norm_header(alias)] = canonical

    for idx, cell in enumerate(header_cells):
        norm = _norm_header(cell)
        canonical = alias_lookup.get(norm)
        if canonical and canonical not in col_indices:
            col_indices[canonical] = idx
            col_names[canonical] = cell.strip().lstrip("\ufeff")
    return col_indices, col_names


def parse_bom_csv(bom_path: Path) -> ParsedBomResult:
    """Parse and validate a Cadence OrCAD or Altium Designer BOM CSV."""
    text, encoding = _read_text_with_fallback(bom_path)
    lines_raw = text.splitlines()
    delimiter = _detect_delimiter(lines_raw)
    reader = csv.reader(io.StringIO(text), delimiter=delimiter)
    all_rows = list(reader)

    if not all_rows:
        return ParsedBomResult(
            rows=[],
            issues=[
                ValidationIssue(
                    severity="error",
                    code="BOM_EMPTY",
                    message=f"BOM 文件为空：{bom_path.name}",
                )
            ],
            skipped_dnp_count=0,
            detected_columns={},
            encoding=encoding,
        )

    header_row_idx: Optional[int] = None
    col_indices: Dict[str, int] = {}
    col_names: Dict[str, str] = {}

    for idx, row in enumerate(all_rows[:20]):
        if not any(cell.strip() for cell in row):
            continue
        mapped_idx, mapped_names = _map_columns(row)
        if ("designator" in mapped_idx or "ipn" in mapped_idx) and len(mapped_idx) >= 2:
            header_row_idx = idx
            col_indices = mapped_idx
            col_names = mapped_names
            break

    if header_row_idx is None:
        return ParsedBomResult(
            rows=[],
            issues=[
                ValidationIssue(
                    severity="error",
                    code="BOM_HEADER_NOT_FOUND",
                    message=(
                        "未能识别 BOM 表头，请确保包含 Designator/Reference、Quantity/Qty、"
                        "IPN/SAP_Code/Part Number 等标准列"
                    ),
                )
            ],
            skipped_dnp_count=0,
            detected_columns={},
            encoding=encoding,
        )

    issues: List[ValidationIssue] = []
    if "designator" not in col_indices:
        issues.append(
            ValidationIssue(
                severity="error",
                code="MISSING_DESIGNATOR_COLUMN",
                message="BOM 缺少位号列（Designator / Reference / RefDes）",
            )
        )
    if "ipn" not in col_indices:
        issues.append(
            ValidationIssue(
                severity="error",
                code="MISSING_IPN_COLUMN",
                message="BOM 缺少 SAP 料号列（IPN / SAP_Code / Part Number）",
            )
        )

    parsed_lines: List[BomLine] = []
    seen_refdes: Dict[str, Tuple[int, str]] = {}
    skipped_dnp = 0

    def _cell(row: Sequence[str], key: str) -> str:
        c_idx = col_indices.get(key)
        if c_idx is None or c_idx >= len(row):
            return ""
        return row[c_idx].strip()

    for offset, row in enumerate(all_rows[header_row_idx + 1 :], start=header_row_idx + 2):
        if not any(cell.strip() for cell in row):
            continue

        fitted = _cell(row, "fitted")
        value = _cell(row, "value")
        ipn = _cell(row, "ipn")
        designator_raw = _cell(row, "designator")

        if _is_dnp_row(fitted, value, ipn):
            skipped_dnp += 1
            continue

        refdes_list = _split_refdes(designator_raw)
        qty_raw = _cell(row, "quantity")
        mpn = _cell(row, "mpn")
        manufacturer = _cell(row, "manufacturer")
        footprint = _cell(row, "footprint")
        description = _cell(row, "description")
        unit = _cell(row, "unit") or "EA"

        if not refdes_list:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="MISSING_REFDES",
                    line_no=offset,
                    sap_code=ipn,
                    message=f"第 {offset} 行缺少位号 (RefDes / Designator)，料号：{ipn or '<空>'}",
                )
            )

        if not ipn:
            ref_label = ",".join(refdes_list) if refdes_list else f"第 {offset} 行"
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="MISSING_IPN",
                    line_no=offset,
                    refdes=refdes_list,
                    message=f"位号 [{ref_label}]（第 {offset} 行）缺少 SAP 料号 (IPN)，请通过 CIS/DbLib 重新选型",
                )
            )

        # Parse quantity
        qty: float = 0.0
        if qty_raw:
            try:
                qty = float(qty_raw)
            except ValueError:
                ref_label = ",".join(refdes_list) if refdes_list else f"第 {offset} 行"
                issues.append(
                    ValidationIssue(
                        severity="error",
                        code="INVALID_QUANTITY",
                        line_no=offset,
                        refdes=refdes_list,
                        sap_code=ipn,
                        message=f"位号 [{ref_label}]（第 {offset} 行）数量非法：'{qty_raw}'",
                    )
                )
                qty = 0.0
        elif refdes_list:
            qty = float(len(refdes_list))

        if qty <= 0:
            ref_label = ",".join(refdes_list) if refdes_list else f"第 {offset} 行"
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="NON_POSITIVE_QUANTITY",
                    line_no=offset,
                    refdes=refdes_list,
                    sap_code=ipn,
                    message=f"位号 [{ref_label}]（第 {offset} 行）数量必须大于 0（当前值：{qty_raw or '空'}）",
                )
            )

        if refdes_list and qty > 0 and float(len(refdes_list)) != qty:
            issues.append(
                ValidationIssue(
                    severity="warning",
                    code="QTY_REFDES_MISMATCH",
                    line_no=offset,
                    refdes=refdes_list,
                    sap_code=ipn,
                    message=(
                        f"位号 [{','.join(refdes_list)}]（第 {offset} 行）位号个数 ({len(refdes_list)}) "
                        f"与 Quantity ({qty:g}) 不一致"
                    ),
                )
            )

        # Check duplicate RefDes across BOM lines
        for ref in refdes_list:
            ref_key = ref.upper()
            if ref_key in seen_refdes:
                prev_line, prev_ipn = seen_refdes[ref_key]
                issues.append(
                    ValidationIssue(
                        severity="error",
                        code="DUPLICATE_REFDES",
                        line_no=offset,
                        refdes=[ref],
                        sap_code=ipn,
                        message=(
                            f"位号 [{ref}] 重复出现：第 {prev_line} 行（{prev_ipn or '<空>'}）"
                            f"与第 {offset} 行（{ipn or '<空>'}）"
                        ),
                    )
                )
            else:
                seen_refdes[ref_key] = (offset, ipn)

        parsed_lines.append(
            BomLine(
                line_no=offset,
                designator=",".join(refdes_list),
                refdes_list=refdes_list,
                quantity=qty,
                ipn=ipn,
                mpn=mpn,
                manufacturer=manufacturer,
                value=value,
                footprint=footprint,
                description=description,
                unit=unit,
            )
        )

    if not parsed_lines and not any(i.severity == "error" for i in issues):
        issues.append(
            ValidationIssue(
                severity="error",
                code="BOM_NO_POPULATED_ROWS",
                message="BOM 中未解析到任何有效贴片物料行（可能全部为 DNP 或空行）",
            )
        )

    return ParsedBomResult(
        rows=parsed_lines,
        issues=issues,
        skipped_dnp_count=skipped_dnp,
        detected_columns=col_names,
        encoding=encoding,
    )


def aggregate_bom_for_plm(
    rows: Sequence[BomLine],
) -> Tuple[List[Dict[str, Any]], Dict[str, List[str]]]:
    """Aggregate normalized BOM rows by SAP IPN for POST /api/rdWorkbench:plmCadBomImport."""
    grouped: Dict[str, Dict[str, Any]] = {}
    refdes_by_sap: Dict[str, List[str]] = {}

    for line in rows:
        if not line.ipn or line.quantity <= 0:
            continue
        sap = line.ipn
        refdes_by_sap.setdefault(sap, []).extend(line.refdes_list)
        if sap not in grouped:
            note_parts = [
                f"MPN:{line.mpn}" if line.mpn else "",
                f"Value:{line.value}" if line.value else "",
                f"FP:{line.footprint}" if line.footprint else "",
            ]
            note = " | ".join(p for p in note_parts if p)[:300]
            grouped[sap] = {
                "sapCode": sap,
                "name": (line.description or line.value or sap)[:240],
                "qty": float(line.quantity),
                "unit": (line.unit or "EA")[:24],
                "designators": list(line.refdes_list),
                "note": note,
            }
        else:
            grouped[sap]["qty"] = round(grouped[sap]["qty"] + float(line.quantity), 6)
            grouped[sap]["designators"].extend(line.refdes_list)

    payload_rows: List[Dict[str, Any]] = []
    for sap, item in grouped.items():
        designator_str = ",".join(item["designators"])[:120]
        row_obj: Dict[str, Any] = {
            "sapCode": sap,
            "name": item["name"],
            "qty": int(item["qty"]) if float(item["qty"]).is_integer() else item["qty"],
            "unit": item["unit"],
        }
        if designator_str:
            row_obj["designator"] = designator_str
        if item["note"]:
            row_obj["note"] = item["note"]
        payload_rows.append(row_obj)

    return payload_rows, refdes_by_sap


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _sanitize_filename_segment(raw: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", raw.strip())
    return cleaned.strip("._") or "release"


def _validate_zip_member_path(raw_name: str) -> str:
    if "\x00" in raw_name:
        raise ValueError(f"Gerber ZIP 包含非法空字节路径：{raw_name!r}")
    normalized = raw_name.replace("\\", "/")
    if normalized.startswith("/") or re.match(r"^[A-Za-z]:", normalized):
        raise ValueError(f"Gerber ZIP 包含绝对路径或 Windows 盘符路径：{raw_name}")
    posix_path = PurePosixPath(normalized)
    parts = posix_path.parts
    if not parts or posix_path.is_absolute():
        raise ValueError(f"Gerber ZIP 包含非法路径：{raw_name}")
    for part in parts:
        if part in ("", ".", "..") or ":" in part:
            raise ValueError(f"Gerber ZIP 包含路径穿越或非法字符：{raw_name}")
    return "/".join(parts)


def _read_zip_member_bounded(
    zf: zipfile.ZipFile,
    info: zipfile.ZipInfo,
    remaining_budget: int,
) -> bytes:
    if info.file_size > remaining_budget:
        raise ValueError(
            f"Gerber ZIP 解压体积超过安全上限（{MAX_GERBER_ZIP_UNCOMPRESSED_BYTES} 字节），疑似 Zip Bomb：{info.filename}"
        )
    chunks: List[bytes] = []
    read_total = 0
    with zf.open(info, "r") as stream:
        while True:
            chunk = stream.read(65536)
            if not chunk:
                break
            read_total += len(chunk)
            if read_total > remaining_budget:
                raise ValueError(
                    f"Gerber ZIP 实际解压体积超过安全上限（{MAX_GERBER_ZIP_UNCOMPRESSED_BYTES} 字节），已阻断：{info.filename}"
                )
            chunks.append(chunk)
    return b"".join(chunks)


def _collect_release_inputs(
    bom_path: Path,
    gerber_dir: Optional[Path],
    gerber_zip: Optional[Path],
    cpl_path: Optional[Path],
) -> Tuple[List[Tuple[str, str, bytes]], float]:
    """Collect deterministic (arcname, category, bytes) entries and max input mtime."""
    entries: List[Tuple[str, str, bytes]] = []
    max_mtime: float = bom_path.stat().st_mtime

    entries.append((f"bom/{bom_path.name}", "bom", bom_path.read_bytes()))

    if cpl_path is not None:
        max_mtime = max(max_mtime, cpl_path.stat().st_mtime)
        entries.append((f"cpl/{cpl_path.name}", "cpl", cpl_path.read_bytes()))

    if gerber_dir is not None:
        if not gerber_dir.is_dir():
            raise FileNotFoundError(f"Gerber 目录不存在：{gerber_dir}")
        gerber_root = gerber_dir.resolve()
        for dirpath, dirnames, filenames in os.walk(gerber_root, followlinks=False):
            dirnames.sort()
            filenames.sort()
            cur_dir = Path(dirpath)
            for dname in dirnames:
                dpath = cur_dir / dname
                if dpath.is_symlink():
                    raise ValueError(f"检测到 Gerber 目录包含符号链接目录，已拦截：{dpath}")
            for fname in filenames:
                child = cur_dir / fname
                if child.is_symlink():
                    raise ValueError(f"检测到 Gerber 目录包含符号链接文件，已拦截：{child}")
                resolved_child = child.resolve()
                if not resolved_child.is_relative_to(gerber_root):
                    raise ValueError(f"检测到 Gerber 文件路径逃逸目录边界，已拦截：{child}")
                if resolved_child.is_file():
                    max_mtime = max(max_mtime, resolved_child.stat().st_mtime)
                    rel = resolved_child.relative_to(gerber_root).as_posix()
                    if ".." in PurePosixPath(rel).parts:
                        raise ValueError(f"检测到非法路径：{rel}")
                    entries.append((f"gerber/{rel}", "gerber", resolved_child.read_bytes()))

    if gerber_zip is not None:
        if not gerber_zip.is_file():
            raise FileNotFoundError(f"Gerber 压缩包不存在：{gerber_zip}")
        max_mtime = max(max_mtime, gerber_zip.stat().st_mtime)
        with zipfile.ZipFile(gerber_zip, "r") as zf:
            infos = sorted(zf.infolist(), key=lambda i: i.filename)
            if len(infos) > MAX_GERBER_ZIP_MEMBERS:
                raise ValueError(
                    f"Gerber ZIP 成员数量 ({len(infos)}) 超过安全上限 ({MAX_GERBER_ZIP_MEMBERS})"
                )
            total_uncompressed = 0
            for info in infos:
                if info.is_dir():
                    continue
                if stat.S_ISLNK(info.external_attr >> 16):
                    raise ValueError(f"Gerber ZIP 包含符号链接条目，已拦截：{info.filename}")
                clean_rel = _validate_zip_member_path(info.filename)
                remaining = MAX_GERBER_ZIP_UNCOMPRESSED_BYTES - total_uncompressed
                payload = _read_zip_member_bounded(zf, info, remaining)
                total_uncompressed += len(payload)
                entries.append((f"gerber/{clean_rel}", "gerber", payload))

    # Deduplicate by arcname deterministically (last wins only if identical, else sort)
    dedup: Dict[str, Tuple[str, bytes]] = {}
    for arc, cat, data in sorted(entries, key=lambda x: x[0]):
        dedup[arc] = (cat, data)

    ordered = [(arc, cat, data) for arc, (cat, data) in sorted(dedup.items(), key=lambda kv: kv[0])]
    return ordered, max_mtime


def build_deterministic_release_zip(
    sap_code: str,
    tool_display: str,
    version: str,
    bom_path: Path,
    parsed_bom: ParsedBomResult,
    output_dir: Path,
    gerber_dir: Optional[Path] = None,
    gerber_zip: Optional[Path] = None,
    cpl_path: Optional[Path] = None,
    release_date: Optional[str] = None,
) -> Dict[str, Any]:
    """Create a deterministic timestamped manufacturing ZIP with release-manifest.json."""
    entries, max_mtime = _collect_release_inputs(bom_path, gerber_dir, gerber_zip, cpl_path)

    date_tag = (
        re.sub(r"[^0-9]", "", release_date)[:8]
        if release_date
        else dt.datetime.fromtimestamp(max_mtime, tz=dt.timezone.utc).strftime("%Y%m%d")
    )
    if len(date_tag) != 8:
        date_tag = dt.datetime.fromtimestamp(max_mtime, tz=dt.timezone.utc).strftime("%Y%m%d")

    manifest_files: List[Dict[str, Any]] = []
    for arcname, category, payload in entries:
        manifest_files.append(
            {
                "path": arcname,
                "category": category,
                "sizeBytes": len(payload),
                "sha256": sha256_bytes(payload),
            }
        )

    canonical_table_bytes = json.dumps(manifest_files, sort_keys=True, separators=(",", ":")).encode(
        "utf-8"
    )
    manifest: Dict[str, Any] = {
        "schema": "soundworkbench.ecad.release_manifest.v1",
        "sapCode": sap_code,
        "tool": tool_display,
        "version": version,
        "releaseDate": date_tag,
        "bomSummary": {
            "lineCount": len(parsed_bom.rows),
            "uniqueIpns": len({r.ipn for r in parsed_bom.rows if r.ipn}),
            "totalQuantity": sum(r.quantity for r in parsed_bom.rows),
            "skippedDnpCount": parsed_bom.skipped_dnp_count,
        },
        "contentDigestSha256": sha256_bytes(canonical_table_bytes),
        "files": manifest_files,
    }
    manifest_bytes = (
        json.dumps(manifest, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    ).encode("utf-8")

    output_dir.mkdir(parents=True, exist_ok=True)
    zip_name = (
        f"{_sanitize_filename_segment(sap_code)}_{_sanitize_filename_segment(version)}_"
        f"{tool_display.lower()}_{date_tag}_mfg.zip"
    )
    zip_path = output_dir / zip_name

    all_zip_members: List[Tuple[str, bytes]] = [(arc, data) for arc, _cat, data in entries]
    all_zip_members.append(("release-manifest.json", manifest_bytes))
    all_zip_members.sort(key=lambda pair: pair[0])

    with zipfile.ZipFile(zip_path, mode="w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for arcname, payload in all_zip_members:
            zi = zipfile.ZipInfo(filename=arcname, date_time=FIXED_ZIP_DATETIME)
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = 0o644 << 16
            zf.writestr(zi, payload)

    zip_bytes = zip_path.read_bytes()
    return {
        "zipPath": str(zip_path),
        "zipFileName": zip_name,
        "sizeBytes": len(zip_bytes),
        "sha256": sha256_bytes(zip_bytes),
        "manifest": manifest,
    }


def load_credentials(
    cli_base_url: Optional[str], cli_token: Optional[str]
) -> Tuple[str, str]:
    """Load PLM base URL and Bearer token from CLI -> env -> user-local file."""
    file_cfg: Dict[str, Any] = {}
    cred_path_env = os.environ.get("PLM_CREDENTIALS_FILE", "").strip()
    cred_path = (
        Path(cred_path_env).expanduser()
        if cred_path_env
        else Path.home() / ".soundworkbench" / "plm-credentials.json"
    )
    if cred_path.is_file():
        try:
            loaded = json.loads(cred_path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                file_cfg = loaded
        except (OSError, json.JSONDecodeError):
            file_cfg = {}

    base_url = (
        (cli_base_url or "").strip()
        or os.environ.get("PLM_BASE_URL", "").strip()
        or str(file_cfg.get("baseUrl", "")).strip()
        or DEFAULT_BASE_URL
    ).rstrip("/")

    token = (
        (cli_token or "").strip()
        or os.environ.get("PLM_API_TOKEN", "").strip()
        or os.environ.get("NOCOBASE_API_TOKEN", "").strip()
        or str(file_cfg.get("apiToken", "") or file_cfg.get("token", "")).strip()
    )
    return base_url, token


def validate_plm_base_url(base_url: str) -> str:
    cleaned = base_url.strip().rstrip("/")
    parsed = urllib.parse.urlparse(cleaned)
    if parsed.scheme.lower() not in {"http", "https"} or not parsed.netloc:
        raise ValueError(f"非法的 PLM URL 协议或地址（仅允许 http:// 或 https://）：{base_url}")
    return cleaned


class PlmHttpClient:
    """Zero-dependency HTTP client for NocoBase PLM REST endpoints."""

    def __init__(self, base_url: str, token: str, timeout_sec: float = 30.0) -> None:
        self.base_url = validate_plm_base_url(base_url)
        self.token = token
        self.timeout_sec = timeout_sec

    def _request_json(
        self,
        method: str,
        path: str,
        query: Optional[Dict[str, str]] = None,
        body: Optional[Dict[str, Any]] = None,
    ) -> Any:
        url = f"{self.base_url}{path}"
        if query:
            qs = urllib.parse.urlencode({k: v for k, v in query.items() if v != ""})
            if qs:
                url = f"{url}?{qs}"

        headers = {
            "Accept": "application/json",
            "User-Agent": "SWB-ECAD-Publisher/1.0",
        }
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"

        data_bytes: Optional[bytes] = None
        if body is not None:
            data_bytes = json.dumps(body, ensure_ascii=False).encode("utf-8")
            headers["Content-Type"] = "application/json; charset=utf-8"

        req = urllib.request.Request(url, data=data_bytes, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=self.timeout_sec) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
                parsed = json.loads(raw) if raw.strip() else {}
                if isinstance(parsed, dict) and "data" in parsed:
                    return parsed["data"]
                return parsed
        except urllib.error.HTTPError as exc:
            raw_err = exc.read().decode("utf-8", errors="replace")
            code = f"HTTP_{exc.code}"
            msg = exc.reason or "PLM 请求失败"
            details: Any = None
            try:
                err_json = json.loads(raw_err)
                if isinstance(err_json, dict):
                    if isinstance(err_json.get("errors"), list) and err_json["errors"]:
                        first = err_json["errors"][0]
                        code = str(first.get("code") or code)
                        msg = str(first.get("message") or msg)
                        details = first.get("details")
                    else:
                        code = str(err_json.get("code") or code)
                        msg = str(err_json.get("message") or err_json.get("error") or msg)
                        details = err_json.get("details")
            except json.JSONDecodeError:
                if raw_err.strip():
                    msg = raw_err.strip()[:300]
            raise PlmApiError(exc.code, code, msg, details) from exc
        except urllib.error.URLError as exc:
            raise PlmApiError(0, "NETWORK_ERROR", f"无法连接 PLM 服务器 {self.base_url}: {exc.reason}") from exc

    def search_parts(self, q: str, page_size: int = 10) -> Dict[str, Any]:
        return self._request_json(
            "GET",
            "/api/rdWorkbench:plmParts",
            query={"q": q, "page": "1", "pageSize": str(page_size)},
        )

    def import_cad_bom(
        self,
        tool: str,
        parent_material: str,
        rows: List[Dict[str, Any]],
    ) -> Dict[str, Any]:
        return self._request_json(
            "POST",
            "/api/rdWorkbench:plmCadBomImport",
            body={
                "tool": tool,
                "parentMaterial": parent_material,
                "rows": rows,
            },
        )

    def list_vault_files(self, sap_code: str, page_size: int = 200) -> Dict[str, Any]:
        collected: List[Dict[str, Any]] = []
        seen_ids: set = set()
        page = 1
        total = 0
        max_pages = 500

        while page <= max_pages:
            res = self._request_json(
                "GET",
                "/api/rdWorkbench:plmVaultFiles",
                query={
                    "sapCode": sap_code,
                    "page": str(page),
                    "pageSize": str(page_size),
                },
            )
            if not isinstance(res, dict):
                break
            batch = res.get("items")
            if not isinstance(batch, list):
                batch = res.get("files") if isinstance(res.get("files"), list) else []

            if isinstance(res.get("total"), int):
                total = res["total"]

            added = 0
            for item in batch:
                if not isinstance(item, dict):
                    continue
                key = str(
                    item.get("fileId")
                    or f"{item.get('sapCode', '')}:{item.get('fileName', '')}:{item.get('version', '')}"
                )
                if key not in seen_ids:
                    seen_ids.add(key)
                    collected.append(item)
                    added += 1

            total_pages = res.get("totalPages")
            effective_page_size = (
                res["pageSize"]
                if isinstance(res.get("pageSize"), int) and res["pageSize"] > 0
                else page_size
            )
            if len(batch) == 0 or added == 0:
                break
            if isinstance(total_pages, int) and page >= total_pages:
                break
            if isinstance(res.get("total"), int) and len(collected) >= res["total"]:
                break
            if not isinstance(total_pages, int) and len(batch) < effective_page_size:
                break
            page += 1

        return {
            "total": max(total, len(collected)),
            "items": collected,
            "files": collected,
        }

    def upload_vault_file(
        self,
        sap_code: str,
        file_name: str,
        file_category: str,
        cad_tool: str,
        version: str,
        mime_type: str,
        content_bytes: bytes,
        note: str,
    ) -> Dict[str, Any]:
        if len(content_bytes) > MAX_VAULT_UPLOAD_BYTES:
            raise PlmApiError(
                413,
                "FILE_TOO_LARGE",
                f"文件 {file_name} 大小 {len(content_bytes)} 字节超过 PLM 电子仓 15MB 上限",
            )
        return self._request_json(
            "POST",
            "/api/rdWorkbench:plmVaultUpload",
            body={
                "sapCode": sap_code,
                "fileName": file_name,
                "fileCategory": file_category,
                "cadTool": cad_tool,
                "version": version,
                "mimeType": mime_type,
                "contentBase64": base64.b64encode(content_bytes).decode("ascii"),
                "note": note[:400],
            },
        )


def reconcile_and_validate_with_plm(
    client: PlmHttpClient,
    tool_display: str,
    sap_code: str,
    payload_rows: List[Dict[str, Any]],
    refdes_by_sap: Dict[str, List[str]],
) -> Tuple[Dict[str, Any], List[ValidationIssue]]:
    """Run BOM reconciliation against PLM and flag unmatched or deprecated parts by RefDes."""
    reconcile = client.import_cad_bom(tool_display, sap_code, payload_rows)
    issues: List[ValidationIssue] = []

    for row in reconcile.get("rows", []):
        row_sap = str(row.get("sapCode", ""))
        refs = refdes_by_sap.get(row_sap) or _split_refdes(str(row.get("designator") or ""))
        ref_label = ",".join(refs) if refs else row_sap

        if not row.get("matchedInSap", False) or row.get("bomDiff") == "unmatched_sap":
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="UNMATCHED_SAP_PART",
                    refdes=refs,
                    sap_code=row_sap,
                    message=(
                        f"位号 [{ref_label}] 使用的料号 {row_sap} 在 PLM/SAP 全库中不存在，"
                        "请核对料号或先发起「新料查重申请」"
                    ),
                )
            )
            continue

        lifecycle = str(row.get("sapLifecycle") or "").strip()
        if lifecycle.lower() in DEPRECATED_LIFECYCLES or lifecycle in DEPRECATED_LIFECYCLES:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="DEPRECATED_PART",
                    refdes=refs,
                    sap_code=row_sap,
                    message=(
                        f"位号 [{ref_label}] 使用的料号 {row_sap} 处于「{lifecycle}」停用态，"
                        "严禁发布至生产制造包"
                    ),
                )
            )

    return reconcile, issues


def upload_artifact_idempotent(
    client: PlmHttpClient,
    existing_files: Sequence[Dict[str, Any]],
    sap_code: str,
    file_path: Path,
    file_category: str,
    cad_tool: str,
    version: str,
    mime_type: str,
    note: str,
) -> Dict[str, Any]:
    """Upload artifact to PLM vault unless an identical SHA-256 already exists."""
    raw = file_path.read_bytes()
    digest = sha256_bytes(raw)

    for existing in existing_files:
        if str(existing.get("lifecycle", "")) == "已作废":
            continue
        if (
            str(existing.get("sha256", "")).lower() == digest.lower()
            and str(existing.get("fileCategory", "")) == file_category
        ):
            return {
                "status": "skipped_duplicate",
                "fileId": existing.get("fileId"),
                "fileName": existing.get("fileName") or file_path.name,
                "fileCategory": file_category,
                "sha256": digest,
                "sizeBytes": len(raw),
                "message": "PLM 电子仓已存在相同 SHA-256 的受控文件，幂等跳过重复上传",
            }

    uploaded = client.upload_vault_file(
        sap_code=sap_code,
        file_name=file_path.name,
        file_category=file_category,
        cad_tool=cad_tool,
        version=version,
        mime_type=mime_type,
        content_bytes=raw,
        note=note,
    )
    file_meta = uploaded.get("file", uploaded) if isinstance(uploaded, dict) else {}
    return {
        "status": "uploaded",
        "fileId": file_meta.get("fileId"),
        "fileName": file_meta.get("fileName") or file_path.name,
        "fileCategory": file_category,
        "sha256": file_meta.get("sha256") or digest,
        "sizeBytes": len(raw),
        "version": file_meta.get("version") or version,
    }


def format_human_report(result: Dict[str, Any]) -> str:
    lines: List[str] = []
    status_label = "成功" if result.get("ok") else "阻断失败"
    lines.append("=" * 68)
    lines.append(
        f"SoundWorkbench ECAD 一键发布报告  [{status_label}]"
        + ("  (DRY-RUN 预演模式)" if result.get("dryRun") else "")
    )
    lines.append("=" * 68)
    lines.append(
        f"父件 SAP 料号 : {result.get('sapCode')}    "
        f"设计工具 : {result.get('tool')}    版本 : {result.get('version')}"
    )

    bom = result.get("bom") or {}
    lines.append(
        f"BOM 解析汇总  : 有效行 {bom.get('lineCount', 0)} 行 / 唯一料号 {bom.get('uniqueIpns', 0)} 种"
        f" / 剔除 DNP {bom.get('skippedDnpCount', 0)} 行"
    )

    reconcile = result.get("reconciliation")
    if isinstance(reconcile, dict) and "totalRows" in reconcile:
        removed_count = len(reconcile.get("removedFromCurrentBom") or [])
        lines.append(
            f"SAP 对账红线  : 命中 {reconcile.get('matchedCount', 0)} | "
            f"未建档 {reconcile.get('unmatchedCount', 0)} | "
            f"新增子件 {reconcile.get('addedCount', 0)} | "
            f"用量变更 {reconcile.get('qtyChangedCount', 0)} | "
            f"相对现版移除 {removed_count}"
        )

    pkg = result.get("package")
    if isinstance(pkg, dict):
        lines.append(
            f"确定性制造包  : {pkg.get('zipFileName')} ({pkg.get('sizeBytes', 0)} bytes)"
        )
        lines.append(f"制造包 SHA-256: {pkg.get('sha256')}")

    uploads = result.get("uploads") or []
    if uploads:
        lines.append("-" * 68)
        lines.append("PLM 受控电子仓上传结果:")
        for item in uploads:
            st = item.get("status")
            badge = (
                "[已上传]"
                if st == "uploaded"
                else "[幂等跳过]"
                if st == "skipped_duplicate"
                else "[预演未上传]"
            )
            lines.append(
                f"  {badge} {item.get('fileName')} ({item.get('fileCategory')}) "
                f"fileId={item.get('fileId') or '-'} sha256={str(item.get('sha256', ''))[:16]}..."
            )

    errors = result.get("errors") or []
    warnings = result.get("warnings") or []
    if warnings:
        lines.append("-" * 68)
        lines.append(f"校验告警 ({len(warnings)} 项):")
        for w in warnings:
            lines.append(f"  [WARN] {w.get('message')}")
    if errors:
        lines.append("-" * 68)
        lines.append(f"阻断错误 ({len(errors)} 项，请按位号修正后重试):")
        for e in errors:
            ref_tag = f" [位号: {','.join(e['refdes'])}]" if e.get("refdes") else ""
            lines.append(f"  [ERR/{e.get('code')}]{ref_tag} {e.get('message')}")

    lines.append("=" * 68)
    return "\n".join(lines)


def run_publish(args: argparse.Namespace) -> Tuple[int, Dict[str, Any]]:
    tool_key = args.tool.strip().lower()
    if tool_key not in TOOL_DISPLAY_MAP:
        raise ValueError(f"不支持的 --tool 参数：{args.tool}（支持 cadence / altium）")
    tool_display = TOOL_DISPLAY_MAP[tool_key]

    bom_path = Path(args.bom).expanduser().resolve()
    if not bom_path.is_file():
        raise FileNotFoundError(f"BOM 文件不存在：{bom_path}")

    gerber_dir = Path(args.gerber_dir).expanduser().resolve() if args.gerber_dir else None
    gerber_zip = Path(args.gerber_zip).expanduser().resolve() if args.gerber_zip else None
    cpl_path = Path(args.cpl).expanduser().resolve() if args.cpl else None
    pdf_path = Path(args.pdf).expanduser().resolve() if args.pdf else None

    if cpl_path and not cpl_path.is_file():
        raise FileNotFoundError(f"CPL 坐标文件不存在：{cpl_path}")
    if pdf_path and not pdf_path.is_file():
        raise FileNotFoundError(f"原理图 PDF 文件不存在：{pdf_path}")

    parsed_bom = parse_bom_csv(bom_path)
    errors = [i for i in parsed_bom.issues if i.severity == "error"]
    warnings = [i for i in parsed_bom.issues if i.severity == "warning"]

    payload_rows, refdes_by_sap = aggregate_bom_for_plm(parsed_bom.rows)

    result: Dict[str, Any] = {
        "ok": False,
        "dryRun": bool(args.dry_run),
        "sapCode": args.sap_code.strip(),
        "tool": tool_display,
        "version": args.version.strip(),
        "bom": {
            "path": str(bom_path),
            "encoding": parsed_bom.encoding,
            "detectedColumns": parsed_bom.detected_columns,
            "lineCount": len(parsed_bom.rows),
            "uniqueIpns": len(payload_rows),
            "skippedDnpCount": parsed_bom.skipped_dnp_count,
        },
        "reconciliation": None,
        "package": None,
        "uploads": [],
        "warnings": [asdict(w) for w in warnings],
        "errors": [asdict(e) for e in errors],
    }

    # Abort early if local BOM validation failed (zero missing IPNs / RefDes / duplicates)
    if errors:
        return 2, result

    base_url, token = load_credentials(args.base_url, args.token)
    timeout_sec = float(os.environ.get("PLM_ECAD_TIMEOUT_SEC", "30"))
    validate_plm_base_url(base_url)

    if not token and not args.dry_run:
        result["errors"].append(
            asdict(
                ValidationIssue(
                    severity="error",
                    code="MISSING_PLM_TOKEN",
                    message=(
                        "缺少 PLM API Token：请设置环境变量 PLM_API_TOKEN、"
                        "配置 ~/.soundworkbench/plm-credentials.json 或传入 --token"
                    ),
                )
            )
        )
        return 3, result

    client: Optional[PlmHttpClient] = None
    if not args.dry_run or token:
        client = PlmHttpClient(base_url=base_url, token=token, timeout_sec=timeout_sec)

    # Step 1: PLM SAP Reconciliation & Lifecycle Check
    if client is not None and (token or not args.dry_run):
        reconcile, plm_issues = reconcile_and_validate_with_plm(
            client=client,
            tool_display=tool_display,
            sap_code=args.sap_code.strip(),
            payload_rows=payload_rows,
            refdes_by_sap=refdes_by_sap,
        )
        result["reconciliation"] = reconcile
        for issue in plm_issues:
            if args.allow_unmatched and issue.code == "UNMATCHED_SAP_PART":
                issue.severity = "warning"
                result["warnings"].append(asdict(issue))
            else:
                result["errors"].append(asdict(issue))

        if result["errors"]:
            return 2, result

    # Step 2: Deterministic Manufacturing ZIP Packaging + SHA-256 Manifest
    output_dir = (
        Path(args.output_dir).expanduser().resolve()
        if args.output_dir
        else Path(tempfile.mkdtemp(prefix="soundworkbench-ecad-pkg-"))
    )
    pkg = build_deterministic_release_zip(
        sap_code=args.sap_code.strip(),
        tool_display=tool_display,
        version=args.version.strip(),
        bom_path=bom_path,
        parsed_bom=parsed_bom,
        output_dir=output_dir,
        gerber_dir=gerber_dir,
        gerber_zip=gerber_zip,
        cpl_path=cpl_path,
        release_date=args.release_date,
    )
    result["package"] = pkg

    # Step 3: Dry-run stops cleanly before mutating PLM Vault
    if args.dry_run:
        result["uploads"].append(
            {
                "status": "dry_run",
                "fileName": pkg["zipFileName"],
                "fileCategory": "gerber",
                "sha256": pkg["sha256"],
                "sizeBytes": pkg["sizeBytes"],
            }
        )
        if pdf_path:
            result["uploads"].append(
                {
                    "status": "dry_run",
                    "fileName": pdf_path.name,
                    "fileCategory": "pdf_2d",
                    "sha256": sha256_file(pdf_path),
                    "sizeBytes": pdf_path.stat().st_size,
                }
            )
        result["ok"] = True
        return 0, result

    assert client is not None
    vault_list = client.list_vault_files(args.sap_code.strip())
    existing_files = vault_list.get("items", []) if isinstance(vault_list, dict) else []

    release_note = (
        args.note.strip()
        if args.note
        else f"{tool_display} 一键发布制造包 ({args.version.strip()}) · SHA256:{pkg['sha256'][:12]}"
    )

    # Upload deterministic manufacturing ZIP (Gerber + CPL + BOM + manifest)
    zip_upload = upload_artifact_idempotent(
        client=client,
        existing_files=existing_files,
        sap_code=args.sap_code.strip(),
        file_path=Path(pkg["zipPath"]),
        file_category="gerber",
        cad_tool=tool_display,
        version=args.version.strip(),
        mime_type="application/zip",
        note=release_note,
    )
    result["uploads"].append(zip_upload)

    # Upload optional Schematic PDF
    if pdf_path is not None:
        pdf_note = (
            args.note.strip()
            if args.note
            else f"{tool_display} 受控原理图 PDF ({args.version.strip()})"
        )
        pdf_upload = upload_artifact_idempotent(
            client=client,
            existing_files=existing_files,
            sap_code=args.sap_code.strip(),
            file_path=pdf_path,
            file_category="pdf_2d",
            cad_tool=tool_display,
            version=args.version.strip(),
            mime_type="application/pdf",
            note=pdf_note,
        )
        result["uploads"].append(pdf_upload)

    result["ok"] = True
    return 0, result


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="swb_ecad_publish.py",
        description="SoundWorkbench ECAD (Cadence OrCAD / Altium Designer) 一键校验、打包与 PLM 受控发布工具",
    )
    parser.add_argument("--sap-code", required=True, help="父件 PCBA SAP 料号，例如 101-PCBA-X1")
    parser.add_argument(
        "--tool",
        required=True,
        choices=["cadence", "altium", "Cadence", "Altium"],
        help="来源 ECAD 工具：cadence 或 altium",
    )
    parser.add_argument("--version", default="A.1", help="发布受控版本号，例如 B.2（默认 A.1）")
    parser.add_argument("--bom", required=True, help="ECAD 导出的 BOM CSV 路径")
    parser.add_argument("--gerber-dir", help="Gerber/Drill/ODB++ 输出目录路径")
    parser.add_argument("--gerber-zip", help="已打包的 Gerber ZIP 路径（与 --gerber-dir 二选一或同时合并）")
    parser.add_argument("--pdf", help="原理图受控 PDF 路径（可选）")
    parser.add_argument("--cpl", help="SMT 贴片坐标 CPL CSV 路径（可选）")
    parser.add_argument("--output-dir", help="本地制造 ZIP 输出目录（可选，默认临时目录）")
    parser.add_argument("--release-date", help="可选固定发布日期标签 YYYYMMDD（用于确定性归档）")
    parser.add_argument("--base-url", help="PLM API 基础 URL（默认读取 PLM_BASE_URL）")
    parser.add_argument("--token", help="PLM API Bearer Token（建议优先使用环境变量 PLM_API_TOKEN）")
    parser.add_argument("--note", default="", help="本次发布变更说明")
    parser.add_argument(
        "--allow-unmatched",
        action="store_true",
        help="允许未命中 SAP 全库的料号降级为告警（仅限早期打样，默认严格阻断）",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="预演模式：仅校验 BOM、对账并生成本地确定性 ZIP，不上传 PLM 电子仓",
    )
    parser.add_argument("--json", action="store_true", help="输出标准 JSON 结果供 TCL/DelphiScript 解析")
    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = build_arg_parser()
    args = parser.parse_args(argv)
    try:
        code, result = run_publish(args)
    except (FileNotFoundError, ValueError, PlmApiError) as exc:
        err_code = exc.code if isinstance(exc, PlmApiError) else type(exc).__name__
        err_result = {
            "ok": False,
            "dryRun": bool(args.dry_run),
            "sapCode": args.sap_code,
            "tool": args.tool,
            "version": args.version,
            "errors": [{"severity": "error", "code": err_code, "message": str(exc), "refdes": []}],
            "warnings": [],
        }
        if args.json:
            print(json.dumps(err_result, ensure_ascii=False, indent=2))
        else:
            print(format_human_report(err_result), file=sys.stderr)
        return 1

    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        stream = sys.stdout if code == 0 else sys.stderr
        print(format_human_report(result), file=stream)
    return code


if __name__ == "__main__":
    raise SystemExit(main())
