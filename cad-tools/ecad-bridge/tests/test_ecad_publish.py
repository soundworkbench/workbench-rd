"""Automated tests for SoundWorkbench One-Click ECAD Release Publisher.

Uses a real local HTTP mock NocoBase PLM server (http.server.ThreadingHTTPServer)
matching the exact live NocoBase REST endpoints and schemas.
"""

from __future__ import annotations

import base64
import hashlib
import http.server
import io
import json
import sys
import tempfile
import threading
import unittest
import urllib.parse
import zipfile
from pathlib import Path
from typing import Any, Dict, List

ECAD_BRIDGE_DIR = Path(__file__).resolve().parents[1]
if str(ECAD_BRIDGE_DIR) not in sys.path:
    sys.path.insert(0, str(ECAD_BRIDGE_DIR))

import swb_ecad_publish as pub  # noqa: E402


class MockPlmState:
    def __init__(self) -> None:
        self.expected_token = "test-ephemeral-token-001"
        self.parts: Dict[str, Dict[str, Any]] = {
            "ROH-RES-10K": {"sap": "ROH-RES-10K", "name": "贴片电阻 10K 0402", "lifecycle": "已发布"},
            "ROH-CAP-100N": {"sap": "ROH-CAP-100N", "name": "贴片电容 100nF 0402", "lifecycle": "已发布"},
            "ROH-MCU-STM32": {"sap": "ROH-MCU-STM32", "name": "STM32H7 主控芯片", "lifecycle": "已发布"},
            "ROH-LDO-3V3": {"sap": "ROH-LDO-3V3", "name": "低噪声 3.3V LDO", "lifecycle": "已发布"},
            "ROH-OLD-OBS": {"sap": "ROH-OLD-OBS", "name": "已停产旧版运放", "lifecycle": "已停用"},
        }
        # Existing controlled EBOM for parent 101-PCBA-X1
        self.current_ebom: Dict[str, Dict[str, float]] = {
            "101-PCBA-X1": {
                "ROH-RES-10K": 2.0,
                "ROH-CAP-100N": 1.0,
                "ROH-LEGACY-LED": 1.0,
            }
        }
        self.vault_files: List[Dict[str, Any]] = []
        self.bom_import_calls: List[Dict[str, Any]] = []
        self.vault_upload_calls: List[Dict[str, Any]] = []
        self.last_auth_header: str = ""


def _make_handler(state: MockPlmState):
    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:
            return  # Keep unittest output clean

        def _send_json(self, status: int, payload: Any) -> None:
            body = json.dumps({"data": payload}, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _check_auth(self) -> bool:
            auth = self.headers.get("Authorization", "")
            state.last_auth_header = auth
            if auth != f"Bearer {state.expected_token}":
                self._send_json(401, {"code": "UNAUTHORIZED", "message": "Invalid Bearer token"})
                return False
            return True

        def do_GET(self) -> None:
            if not self._check_auth():
                return
            parsed = urllib.parse.urlparse(self.path)
            qs = urllib.parse.parse_qs(parsed.query)

            if parsed.path == "/api/rdWorkbench:plmVaultFiles":
                sap_filter = (qs.get("sapCode") or [""])[0]
                page = max(1, int((qs.get("page") or ["1"])[0] or "1"))
                req_page_size = int((qs.get("pageSize") or ["50"])[0] or "50")
                page_size = min(50, max(1, req_page_size))
                matched = [
                    f for f in state.vault_files if not sap_filter or f["sapCode"] == sap_filter
                ]
                total = len(matched)
                total_pages = max(1, (total + page_size - 1) // page_size)
                start = (page - 1) * page_size
                page_items = matched[start : start + page_size]
                self._send_json(
                    200,
                    {
                        "total": total,
                        "totalAll": len(state.vault_files),
                        "page": page,
                        "pageSize": page_size,
                        "totalPages": total_pages,
                        "items": page_items,
                        "files": page_items,
                    },
                )
                return

            if parsed.path == "/api/rdWorkbench:plmParts":
                q = (qs.get("q") or [""])[0].lower()
                items = [
                    p
                    for p in state.parts.values()
                    if not q or q in p["sap"].lower() or q in p["name"].lower()
                ]
                self._send_json(200, {"total": len(items), "page": 1, "pageSize": 20, "items": items})
                return

            self._send_json(404, {"code": "NOT_FOUND", "message": f"Unknown GET {parsed.path}"})

        def do_POST(self) -> None:
            if not self._check_auth():
                return
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length).decode("utf-8")
            body = json.loads(raw) if raw else {}
            parsed = urllib.parse.urlparse(self.path)

            if parsed.path == "/api/rdWorkbench:plmCadBomImport":
                # Verify strict NocoBase schema keys
                allowed = {"tool", "parentMaterial", "rows", "csvText"}
                unknown = set(body.keys()) - allowed
                if unknown:
                    self._send_json(400, {"code": "INVALID_CAD_BOM_IMPORT", "message": f"Unexpected keys: {unknown}"})
                    return

                state.bom_import_calls.append(body)
                parent = body["parentMaterial"]
                current = state.current_ebom.get(parent, {})
                analyzed = []
                matched_count = 0
                unmatched_count = 0
                added_count = 0
                qty_changed_count = 0
                seen = set()

                for idx, row in enumerate(body.get("rows", []), start=1):
                    sap = row["sapCode"]
                    seen.add(sap)
                    part = state.parts.get(sap)
                    cur_qty = current.get(sap)
                    if not part:
                        unmatched_count += 1
                        bom_diff = "unmatched_sap"
                        detail = "SAP 全库未命中该料号"
                    else:
                        matched_count += 1
                        if cur_qty is None:
                            added_count += 1
                            bom_diff = "added"
                            detail = "相对当前 EBOM 为新增子件"
                        elif float(cur_qty) != float(row["qty"]):
                            qty_changed_count += 1
                            bom_diff = "qty_changed"
                            detail = f"用量差异: {cur_qty} -> {row['qty']}"
                        else:
                            bom_diff = "matched"
                            detail = "与当前受控 EBOM 一致"

                    analyzed.append(
                        {
                            "lineNo": idx,
                            "sapCode": sap,
                            "inputName": row.get("name") or sap,
                            "sapName": part["name"] if part else None,
                            "sapLifecycle": part["lifecycle"] if part else None,
                            "qty": row["qty"],
                            "unit": row.get("unit") or "EA",
                            "designator": row.get("designator"),
                            "matchedInSap": bool(part),
                            "bomDiff": bom_diff,
                            "currentBomQty": cur_qty,
                            "detail": detail,
                        }
                    )

                removed = [
                    {"sapCode": sap, "name": sap, "currentBomQty": qty, "unit": "EA"}
                    for sap, qty in current.items()
                    if sap not in seen
                ]
                self._send_json(
                    200,
                    {
                        "tool": body["tool"],
                        "parentMaterial": parent,
                        "totalRows": len(analyzed),
                        "matchedCount": matched_count,
                        "unmatchedCount": unmatched_count,
                        "addedCount": added_count,
                        "qtyChangedCount": qty_changed_count,
                        "removedFromCurrentBom": removed,
                        "rows": analyzed,
                    },
                )
                return

            if parsed.path == "/api/rdWorkbench:plmVaultUpload":
                allowed = {
                    "sapCode",
                    "fileName",
                    "fileCategory",
                    "cadTool",
                    "version",
                    "mimeType",
                    "contentBase64",
                    "note",
                }
                unknown = set(body.keys()) - allowed
                if unknown:
                    self._send_json(400, {"code": "INVALID_VAULT_UPLOAD", "message": f"Unexpected keys: {unknown}"})
                    return

                content = base64.b64decode(body["contentBase64"])
                digest = hashlib.sha256(content).hexdigest()
                file_id = f"VLT-20261209-{len(state.vault_files) + 1:04d}"
                record = {
                    "id": len(state.vault_files) + 1,
                    "fileId": file_id,
                    "sapCode": body["sapCode"],
                    "fileName": body["fileName"],
                    "fileCategory": body["fileCategory"],
                    "cadTool": body.get("cadTool", ""),
                    "version": body.get("version", "A.1"),
                    "mimeType": body.get("mimeType", "application/octet-stream"),
                    "sizeBytes": len(content),
                    "sha256": digest,
                    "lifecycle": "WIP",
                    "note": body.get("note", ""),
                }
                state.vault_files.append(record)
                state.vault_upload_calls.append(body)
                self._send_json(201, {"ok": True, "file": record})
                return

            self._send_json(404, {"code": "NOT_FOUND", "message": f"Unknown POST {parsed.path}"})

    return Handler


class EcadPublisherTestSuite(unittest.TestCase):
    def setUp(self) -> None:
        self.state = MockPlmState()
        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _make_handler(self.state))
        self.port = self.server.server_address[1]
        self.base_url = f"http://127.0.0.1:{self.port}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.tmp = tempfile.TemporaryDirectory()
        self.work_dir = Path(self.tmp.name)

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)
        self.tmp.cleanup()

    def _create_sample_manufacturing_files(self) -> Dict[str, Path]:
        gerber_dir = self.work_dir / "gerber"
        gerber_dir.mkdir(parents=True, exist_ok=True)
        (gerber_dir / "main.GTL").write_text("G04 SoundWorkbench Top Layer*\nM02*\n", encoding="utf-8")
        (gerber_dir / "main.GBL").write_text("G04 SoundWorkbench Bottom Layer*\nM02*\n", encoding="utf-8")
        (gerber_dir / "main.TXT").write_text("M48\nMETRIC\nM30\n", encoding="utf-8")

        cpl_path = self.work_dir / "main_cpl.csv"
        cpl_path.write_text(
            "Designator,Layer,Footprint,Center-X(mm),Center-Y(mm),Rotation\n"
            "R1,Top,0402,12.5,8.0,0\n"
            "U1,Top,LQFP100,25.0,15.0,90\n",
            encoding="utf-8",
        )
        pdf_path = self.work_dir / "main_schematic.pdf"
        pdf_path.write_bytes(b"%PDF-1.4\n% SoundWorkbench Test Schematic\n%%EOF\n")
        return {"gerber_dir": gerber_dir, "cpl": cpl_path, "pdf": pdf_path}

    def test_cadence_bom_reconciliation_packaging_and_upload(self) -> None:
        files = self._create_sample_manufacturing_files()
        # OrCAD style BOM with preamble lines & Reference/Qty/Part Number/Value/PCB Footprint
        bom_path = self.work_dir / "orcad_bom.csv"
        bom_path.write_text(
            "SoundWorkbench OrCAD Capture CIS Bill of Materials\n"
            "\n"
            "Reference,Qty,Part Number,MPN,Value,PCB Footprint,Description\n"
            '"R1, R2",2,ROH-RES-10K,RC0402FR-0710KL,10K,R0402,贴片电阻 10K\n'
            '"C1, C2",2,ROH-CAP-100N,GRM155R71C104KA88D,100nF,C0402,贴片电容 100nF\n'
            "U1,1,ROH-MCU-STM32,STM32H743VIT6,STM32H743,LQFP100,主控芯片\n",
            encoding="utf-8",
        )
        out_dir = self.work_dir / "out"

        args = pub.build_arg_parser().parse_args(
            [
                "--sap-code",
                "101-PCBA-X1",
                "--tool",
                "cadence",
                "--version",
                "B.2",
                "--bom",
                str(bom_path),
                "--gerber-dir",
                str(files["gerber_dir"]),
                "--cpl",
                str(files["cpl"]),
                "--pdf",
                str(files["pdf"]),
                "--output-dir",
                str(out_dir),
                "--release-date",
                "20261209",
                "--base-url",
                self.base_url,
                "--token",
                self.state.expected_token,
            ]
        )

        code, res = pub.run_publish(args)
        self.assertEqual(code, 0)
        self.assertTrue(res["ok"])
        self.assertEqual(res["tool"], "Cadence")
        self.assertEqual(res["bom"]["lineCount"], 3)
        self.assertEqual(res["bom"]["uniqueIpns"], 3)

        # Verify redline diff reconciliation
        rec = res["reconciliation"]
        self.assertEqual(rec["matchedCount"], 3)
        self.assertEqual(rec["unmatchedCount"], 0)
        self.assertEqual(rec["addedCount"], 1)  # ROH-MCU-STM32 is added
        self.assertEqual(rec["qtyChangedCount"], 1)  # ROH-CAP-100N 1 -> 2
        self.assertEqual(len(rec["removedFromCurrentBom"]), 1)  # ROH-LEGACY-LED removed

        # Verify deterministic ZIP + release-manifest.json contents
        zip_path = Path(res["package"]["zipPath"])
        self.assertTrue(zip_path.is_file())
        self.assertEqual(zip_path.name, "101-PCBA-X1_B.2_cadence_20261209_mfg.zip")
        with zipfile.ZipFile(zip_path, "r") as zf:
            names = zf.namelist()
            self.assertIn("release-manifest.json", names)
            self.assertIn("bom/orcad_bom.csv", names)
            self.assertIn("cpl/main_cpl.csv", names)
            self.assertIn("gerber/main.GTL", names)
            self.assertIn("gerber/main.GBL", names)
            self.assertIn("gerber/main.TXT", names)
            manifest = json.loads(zf.read("release-manifest.json").decode("utf-8"))
            self.assertEqual(manifest["schema"], "soundworkbench.ecad.release_manifest.v1")
            self.assertEqual(manifest["sapCode"], "101-PCBA-X1")
            self.assertEqual(len(manifest["files"]), 5)
            for mf in manifest["files"]:
                self.assertEqual(mf["sha256"], hashlib.sha256(zf.read(mf["path"])).hexdigest())

        # Verify 2 vault uploads (gerber zip + pdf_2d)
        self.assertEqual(len(self.state.vault_upload_calls), 2)
        self.assertEqual([u["status"] for u in res["uploads"]], ["uploaded", "uploaded"])
        self.assertEqual(self.state.last_auth_header, f"Bearer {self.state.expected_token}")

    def test_altium_bom_dnp_filtering_and_idempotent_retry(self) -> None:
        files = self._create_sample_manufacturing_files()
        # Pre-zip Gerber to test --gerber-zip path
        gerber_zip = self.work_dir / "altium_gerber.zip"
        with zipfile.ZipFile(gerber_zip, "w") as zf:
            zf.writestr("board.GTL", "G04 Altium Top*\n")
            zf.writestr("board.GKO", "G04 Outline*\n")

        bom_path = self.work_dir / "altium_bom.csv"
        bom_path.write_text(
            "Designator,Quantity,SAP_Code,Supplier Part Number 1,Comment,Footprint,Fitted\n"
            '"R1, R2",2,ROH-RES-10K,RC0402FR-0710KL,10K,0402,Fitted\n'
            "U2,1,ROH-LDO-3V3,TPS7A2033,3.3V LDO,SOT23-5,Fitted\n"
            "R99,1,,DNP-PART,DNP,0402,Not Fitted\n",
            encoding="utf-8-sig",
        )
        out_dir_1 = self.work_dir / "out1"
        out_dir_2 = self.work_dir / "out2"

        argv_common = [
            "--sap-code",
            "101-PCBA-X1",
            "--tool",
            "altium",
            "--version",
            "C.1",
            "--bom",
            str(bom_path),
            "--gerber-zip",
            str(gerber_zip),
            "--cpl",
            str(files["cpl"]),
            "--pdf",
            str(files["pdf"]),
            "--release-date",
            "20261209",
            "--base-url",
            self.base_url,
            "--token",
            self.state.expected_token,
        ]

        # First run uploads both ZIP and PDF
        code1, res1 = pub.run_publish(
            pub.build_arg_parser().parse_args(argv_common + ["--output-dir", str(out_dir_1)])
        )
        self.assertEqual(code1, 0)
        self.assertEqual(res1["bom"]["skippedDnpCount"], 1)
        self.assertEqual(res1["bom"]["lineCount"], 2)
        self.assertEqual(len(self.state.vault_upload_calls), 2)
        self.assertEqual([u["status"] for u in res1["uploads"]], ["uploaded", "uploaded"])

        # Second run on identical inputs produces IDENTICAL SHA-256 and skips duplicate upload!
        code2, res2 = pub.run_publish(
            pub.build_arg_parser().parse_args(argv_common + ["--output-dir", str(out_dir_2)])
        )
        self.assertEqual(code2, 0)
        self.assertEqual(res1["package"]["sha256"], res2["package"]["sha256"])
        self.assertEqual(len(self.state.vault_upload_calls), 2)  # No new uploads!
        self.assertEqual(
            [u["status"] for u in res2["uploads"]], ["skipped_duplicate", "skipped_duplicate"]
        )

    def test_validation_failure_pinpoints_missing_ipn_and_duplicate_refdes(self) -> None:
        bom_path = self.work_dir / "bad_bom.csv"
        bom_path.write_text(
            "Designator,Quantity,IPN,Value,Footprint\n"
            '"R1, R5",2,ROH-RES-10K,10K,0402\n'
            "U12,1,,LDO-MISSING,SOT23-5\n"
            "R5,1,ROH-RES-10K,10K,0402\n",
            encoding="utf-8",
        )
        args = pub.build_arg_parser().parse_args(
            [
                "--sap-code",
                "101-PCBA-X1",
                "--tool",
                "altium",
                "--bom",
                str(bom_path),
                "--base-url",
                self.base_url,
                "--token",
                self.state.expected_token,
            ]
        )
        code, res = pub.run_publish(args)
        self.assertEqual(code, 2)
        self.assertFalse(res["ok"])
        codes = {e["code"] for e in res["errors"]}
        self.assertIn("MISSING_IPN", codes)
        self.assertIn("DUPLICATE_REFDES", codes)

        missing_ipn_err = next(e for e in res["errors"] if e["code"] == "MISSING_IPN")
        self.assertEqual(missing_ipn_err["refdes"], ["U12"])
        self.assertIn("U12", missing_ipn_err["message"])

        dup_err = next(e for e in res["errors"] if e["code"] == "DUPLICATE_REFDES")
        self.assertEqual(dup_err["refdes"], ["R5"])
        self.assertIn("R5", dup_err["message"])

        # Must NEVER call PLM upload on local validation failure
        self.assertEqual(len(self.state.vault_upload_calls), 0)

    def test_plm_rejects_unmatched_and_deprecated_parts_with_exact_refdes(self) -> None:
        bom_path = self.work_dir / "deprecated_bom.csv"
        bom_path.write_text(
            "Reference,Quantity,Part Number,Value\n"
            "R1,1,ROH-RES-10K,10K\n"
            "U99,1,ROH-UNKNOWN-999,MysteryIC\n"
            "C88,1,ROH-OLD-OBS,OldOpAmp\n",
            encoding="utf-8",
        )
        args = pub.build_arg_parser().parse_args(
            [
                "--sap-code",
                "101-PCBA-X1",
                "--tool",
                "cadence",
                "--bom",
                str(bom_path),
                "--base-url",
                self.base_url,
                "--token",
                self.state.expected_token,
            ]
        )
        code, res = pub.run_publish(args)
        self.assertEqual(code, 2)
        self.assertFalse(res["ok"])

        unmatched = next(e for e in res["errors"] if e["code"] == "UNMATCHED_SAP_PART")
        self.assertEqual(unmatched["refdes"], ["U99"])
        self.assertIn("U99", unmatched["message"])

        deprecated = next(e for e in res["errors"] if e["code"] == "DEPRECATED_PART")
        self.assertEqual(deprecated["refdes"], ["C88"])
        self.assertIn("C88", deprecated["message"])
        self.assertIn("已停用", deprecated["message"])

        # Human report also surfaces offending RefDes clearly
        report = pub.format_human_report(res)
        self.assertIn("U99", report)
        self.assertIn("C88", report)

        # Must abort BEFORE uploading to Vault
        self.assertEqual(len(self.state.vault_upload_calls), 0)

    def test_dry_run_validates_and_packages_without_uploading(self) -> None:
        files = self._create_sample_manufacturing_files()
        bom_path = self.work_dir / "dryrun_bom.csv"
        bom_path.write_text(
            "Designator,Quantity,IPN,Value\n"
            "R1,1,ROH-RES-10K,10K\n",
            encoding="utf-8",
        )
        out_dir = self.work_dir / "dry_out"
        buf = io.StringIO()
        args = [
            "--sap-code",
            "101-PCBA-X1",
            "--tool",
            "altium",
            "--version",
            "A.3",
            "--bom",
            str(bom_path),
            "--gerber-dir",
            str(files["gerber_dir"]),
            "--pdf",
            str(files["pdf"]),
            "--output-dir",
            str(out_dir),
            "--base-url",
            self.base_url,
            "--token",
            self.state.expected_token,
            "--dry-run",
            "--json",
        ]
        orig_stdout = sys.stdout
        try:
            sys.stdout = buf
            exit_code = pub.main(args)
        finally:
            sys.stdout = orig_stdout

        self.assertEqual(exit_code, 0)
        parsed = json.loads(buf.getvalue())
        self.assertTrue(parsed["ok"])
        self.assertTrue(parsed["dryRun"])
        self.assertEqual(len(self.state.bom_import_calls), 1)
        self.assertEqual(len(self.state.vault_upload_calls), 0)
        self.assertTrue(Path(parsed["package"]["zipPath"]).is_file())
        self.assertEqual([u["status"] for u in parsed["uploads"]], ["dry_run", "dry_run"])

    def test_p1_missing_token_without_base_url_returns_exit_3_no_assertion_error(self) -> None:
        import os
        from unittest import mock

        bom_path = self.work_dir / "valid_bom.csv"
        bom_path.write_text("Designator,Quantity,IPN,Value\nR1,1,ROH-RES-10K,10K\n", encoding="utf-8")

        args = pub.build_arg_parser().parse_args(
            [
                "--sap-code",
                "101-PCBA-X1",
                "--tool",
                "altium",
                "--bom",
                str(bom_path),
            ]
        )
        clean_env = {
            k: v
            for k, v in os.environ.items()
            if k not in {"PLM_API_TOKEN", "NOCOBASE_API_TOKEN", "PLM_BASE_URL"}
        }
        clean_env["PLM_CREDENTIALS_FILE"] = str(self.work_dir / "nonexistent-creds.json")
        with mock.patch.dict(os.environ, clean_env, clear=True):
            code, res = pub.run_publish(args)

        self.assertEqual(code, 3)
        self.assertFalse(res["ok"])
        self.assertEqual(res["errors"][0]["code"], "MISSING_PLM_TOKEN")

    def test_p1_rejects_non_http_url_schemes(self) -> None:
        with self.assertRaises(ValueError):
            pub.PlmHttpClient("file:///etc/passwd", "dummy-token")
        with self.assertRaises(ValueError):
            pub.PlmHttpClient("ftp://example.com", "dummy-token")
        with self.assertRaises(ValueError):
            pub.validate_plm_base_url("javascript:alert(1)")

    def test_p1_blocks_gerber_dir_symlink_escape(self) -> None:
        outside_secret = self.work_dir / "outside_secret.txt"
        outside_secret.write_text("SENSITIVE_DATA", encoding="utf-8")
        gerber_dir = self.work_dir / "gerber_symlink_test"
        gerber_dir.mkdir(parents=True, exist_ok=True)
        (gerber_dir / "main.GTL").write_text("G04 OK*\n", encoding="utf-8")
        (gerber_dir / "leak.GTL").symlink_to(outside_secret)

        bom_path = self.work_dir / "bom.csv"
        bom_path.write_text("Designator,Quantity,IPN\nR1,1,ROH-RES-10K\n", encoding="utf-8")

        with self.assertRaises(ValueError) as ctx:
            pub._collect_release_inputs(bom_path, gerber_dir, None, None)
        self.assertIn("符号链接", str(ctx.exception))

    def test_p1_blocks_gerber_zip_drive_letter_traversal_and_zip_bomb(self) -> None:
        bom_path = self.work_dir / "bom.csv"
        bom_path.write_text("Designator,Quantity,IPN\nR1,1,ROH-RES-10K\n", encoding="utf-8")

        # 1. Windows drive-letter path inside ZIP
        drive_zip = self.work_dir / "drive.zip"
        with zipfile.ZipFile(drive_zip, "w") as zf:
            zf.writestr("C:/Windows/win.ini", "bad")
        with self.assertRaises(ValueError):
            pub._collect_release_inputs(bom_path, None, drive_zip, None)

        # 2. Relative traversal inside ZIP
        trav_zip = self.work_dir / "trav.zip"
        with zipfile.ZipFile(trav_zip, "w") as zf:
            zf.writestr("../escape.gbr", "bad")
        with self.assertRaises(ValueError):
            pub._collect_release_inputs(bom_path, None, trav_zip, None)

        # 3. Uncompressed size zip-bomb cap (compressed zeroes compress to ~50 KB)
        bomb_zip = self.work_dir / "bomb.zip"
        with zipfile.ZipFile(bomb_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("huge.gbr", b"\x00" * (pub.MAX_GERBER_ZIP_UNCOMPRESSED_BYTES + 1024))
        with self.assertRaises(ValueError) as ctx:
            pub._collect_release_inputs(bom_path, None, bomb_zip, None)
        self.assertIn("安全上限", str(ctx.exception))

    def test_p1_sql_ddl_dynamic_revoke_and_restricted_avl_filter(self) -> None:
        sql_path = ECAD_BRIDGE_DIR / "sql" / "v_plm_ecad_parts.sql"
        sql_text = sql_path.read_text(encoding="utf-8")
        # Must NOT contain invalid PostgreSQL DDL bare function call
        self.assertNotIn("REVOKE ALL PRIVILEGES ON DATABASE current_database()", sql_text)
        # Must use dynamic EXECUTE format for database REVOKE and GRANT
        self.assertIn(
            "EXECUTE format('REVOKE ALL PRIVILEGES ON DATABASE %I FROM plm_ecad_readonly', current_database())",
            sql_text,
        )
        # Both primary_avl and avl_agg must exclude restricted AVL entries
        self.assertGreaterEqual(
            sql_text.count("WHERE COALESCE(elem->>'status', 'approved') <> 'restricted'"), 2
        )

    def test_p1_list_vault_files_paginates_beyond_50_rows_for_dedup(self) -> None:
        # Seed 65 vault files for the same sapCode so the 65th file lives on page 2
        for idx in range(1, 66):
            self.state.vault_files.append(
                {
                    "fileId": f"VLT-ECAD-{idx:04d}",
                    "sapCode": "101-PCBA-X1",
                    "fileName": f"101-PCBA-X1_rev{idx:03d}.pdf",
                    "fileCategory": "pdf_2d",
                    "cadTool": "Cadence",
                    "version": "A.1",
                    "sha256": f"sha256-{idx:04d}",
                    "lifecycle": "已发布",
                }
            )
        client = pub.PlmHttpClient(self.base_url, self.state.expected_token)
        res = client.list_vault_files("101-PCBA-X1")
        self.assertEqual(res["total"], 65)
        self.assertEqual(len(res["items"]), 65)
        self.assertEqual(res["items"][-1]["fileId"], "VLT-ECAD-0065")


if __name__ == "__main__":
    unittest.main()
