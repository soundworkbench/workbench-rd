#!/usr/bin/env python3
r"""SoundWorkbench UG (Siemens NX) Headless BOM & Neutral STEP Extractor (NXOpen Journal).

Compatible with Siemens NX batch runner (`run_journal`):
    "%UGII_BASE_DIR%\NXBIN\run_journal.exe" nx_extract_bom.py -args ^
        "C:\Work\101-ASM-2730\DemoDevice-X1_Shell.prt" ^
        "C:\Work\101-ASM-2730\nx_bom_manifest.json" ^
        "C:\Work\101-ASM-2730\DemoDevice-X1_Shell.step"

Outputs standardized JSON manifest (`schema: soundworkbench.cad.bom_manifest.v1`)
consumed directly by `swb-cad-agent checkin --bom <json> --step <step>`.
"""

from __future__ import annotations

import datetime as dt
import json
import os
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


def _read_part_attr(nx_obj: Any, candidates: Tuple[str, ...], default: str = "") -> str:
    for attr_name in candidates:
        try:
            if nx_obj.HasUserAttribute(attr_name, 0, -1):
                info = nx_obj.GetUserAttribute(attr_name, 0, -1)
                val = str(getattr(info, "StringValue", "") or "").strip()
                if val:
                    return val
        except Exception:
            continue
    return default


def _collect_direct_children(root_comp: Any) -> Dict[str, Dict[str, Any]]:
    counts: Dict[str, Dict[str, Any]] = {}
    if root_comp is None:
        return counts

    for child in root_comp.GetChildren():
        try:
            if child.IsSuppressed:
                continue
        except Exception:
            pass

        proto = getattr(child, "Prototype", None)
        part_name = getattr(proto, "Leaf", None) or getattr(child, "DisplayName", "UNKNOWN")
        sap_code = (
            _read_part_attr(child, ("SAP_CODE", "DB_PART_NO", "PART_NUMBER", "IPN"))
            or (_read_part_attr(proto, ("SAP_CODE", "DB_PART_NO", "PART_NUMBER", "IPN")) if proto else "")
            or str(part_name)
        )
        desc = (
            _read_part_attr(child, ("DB_PART_NAME", "DESCRIPTION", "PART_NAME"))
            or (_read_part_attr(proto, ("DB_PART_NAME", "DESCRIPTION", "PART_NAME")) if proto else "")
            or str(part_name)
        )
        unit = (
            _read_part_attr(child, ("UNIT", "UNITS", "BASE_UNIT"))
            or (_read_part_attr(proto, ("UNIT", "UNITS", "BASE_UNIT")) if proto else "")
            or "EA"
        )
        material = _read_part_attr(proto, ("MATERIAL", "MAT")) if proto else ""
        revision = _read_part_attr(proto, ("DB_PART_REV", "REVISION", "REV")) if proto else ""

        if sap_code not in counts:
            counts[sap_code] = {
                "sapCode": sap_code,
                "name": desc,
                "qty": 0,
                "unit": unit,
                "material": material,
                "revision": revision,
                "note": f"NX Part: {part_name}",
            }
        counts[sap_code]["qty"] += 1

    return counts


def _export_step(session: Any, part: Any, step_out_path: str) -> None:
    import NXOpen  # type: ignore[import-not-found]

    creator = session.DexManager.CreateStepCreator()
    try:
        creator.ExportAs = NXOpen.StepCreator.ExportAsOption.Ap214
        creator.ExportFrom = NXOpen.StepCreator.ExportFromOption.ExistingPart
        creator.InputFile = part.FullPath
        creator.OutputFile = str(Path(step_out_path).resolve())
        creator.ObjectTypes.Solids = True
        creator.ObjectTypes.Surfaces = True
        creator.FileSaveFlag = False
        creator.Commit()
    finally:
        creator.Destroy()


def run_nx_extract(prt_path: str, out_json_path: str, step_out_path: Optional[str] = None) -> Dict[str, Any]:
    try:
        import NXOpen  # type: ignore[import-not-found]
    except ImportError as exc:
        raise RuntimeError(
            "未检测到 NXOpen Python 运行环境，请通过 Siemens NX 的 run_journal.exe 执行本脚本。"
        ) from exc

    resolved_prt = str(Path(prt_path).expanduser().resolve())
    if not Path(resolved_prt).is_file():
        raise FileNotFoundError(f"UG/NX 零件/装配文件不存在: {resolved_prt}")

    session = NXOpen.Session.GetSession()
    base_part, _load_status = session.Parts.OpenBaseDisplay(resolved_prt)
    try:
        root_comp = base_part.ComponentAssembly.RootComponent
        base_stem = Path(resolved_prt).stem
        parent_sap = _read_part_attr(base_part, ("SAP_CODE", "DB_PART_NO", "PART_NUMBER", "IPN"), base_stem)
        parent_name = _read_part_attr(base_part, ("DB_PART_NAME", "DESCRIPTION", "PART_NAME"), base_stem)

        grouped = _collect_direct_children(root_comp)
        items: List[Dict[str, Any]] = []
        for idx, (_sap, entry) in enumerate(sorted(grouped.items(), key=lambda kv: kv[0]), start=1):
            items.append(
                {
                    "itemNo": str(idx),
                    "level": 1,
                    "sapCode": entry["sapCode"],
                    "name": entry["name"],
                    "qty": entry["qty"],
                    "unit": entry["unit"],
                    "material": entry["material"],
                    "revision": entry["revision"],
                    "note": entry["note"],
                }
            )

        exported_step: Optional[str] = None
        if step_out_path:
            Path(step_out_path).parent.mkdir(parents=True, exist_ok=True)
            _export_step(session, base_part, step_out_path)
            exported_step = str(Path(step_out_path).resolve())

        manifest: Dict[str, Any] = {
            "schema": "soundworkbench.cad.bom_manifest.v1",
            "sourceTool": "UG",
            "parentSapCode": parent_sap,
            "parentName": parent_name,
            "assemblyFile": Path(resolved_prt).name,
            "extractedAt": dt.datetime.now(tz=dt.timezone.utc).isoformat(),
            "neutralFiles": {"step": exported_step} if exported_step else {},
            "items": items,
        }

        out_path = Path(out_json_path).expanduser().resolve()
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"[OK] UG/NX 提取完成：{len(items)} 项子件 -> {out_path}")
        return manifest
    finally:
        base_part.Close(NXOpen.BasePart.CloseWholeTree.TrueValue, NXOpen.BasePart.CloseModified.CloseModified, None)


def main(argv: List[str]) -> int:
    # Support both direct CLI args and NX `run_journal ... -args <prt> <out_json> [step_out]`
    cleaned = [a for a in argv if a != "-args"]
    if len(cleaned) < 2:
        print(
            "用法: run_journal nx_extract_bom.py -args <input.prt> <output_bom.json> [output.step]",
            file=sys.stderr,
        )
        return 1

    prt_path = cleaned[0]
    out_json = cleaned[1]
    step_out = cleaned[2] if len(cleaned) >= 3 and cleaned[2].strip() else None
    run_nx_extract(prt_path, out_json, step_out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
