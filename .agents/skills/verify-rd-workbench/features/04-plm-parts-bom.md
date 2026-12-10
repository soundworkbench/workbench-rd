# 04 · PLM 物料主数据与多级 EBOM

The PLM Parts & EBOM workspace (`物料与 EBOM` tab inside `/rd-workbench/plm`) combines recursive multi-level EBOM tree browsing with redline diff highlighting (`table[data-plm-table="ebom"]`) and SQL-paginated faceted search across 27,000+ SAP S/4HANA parts (`table[data-plm-table="parts"]`), plus drawers for new part pre-coding requests, BOM baseline freeze/diff, and CAD BOM import.

## Sub-features

- `plm-bom-picker`: opens the searchable BOM parent picker (`button#plmProductSelect`) covering both sample products (`DemoDevice-X1`, `DemoArray-A1`, `DemoDAQ-Go`) and 5,700+ SAP BOM headers.
- `plm-bom-redline`: filters EBOM rows between all lines (`data-plm-redline="all"`) and changed redline items (`data-plm-redline="changed"`), and expands/collapses sub-assemblies (`button[data-plm-tree-toggle]`).
- `plm-parts-facets-pagination`: switches to the 27k parts table (`button[data-plm-view="parts"]`), filters by material group (`ALL`, `9001`, `9006`, `9003`, `9004`, `HAS_BOM`, `SEED`), searches via `input#plmPartsSearch`, and paginates (`data-plm-page-next="true"`).
- `plm-part-detail-where-used`: clicking any BOM/part row opens `aside#detailSheet` showing part attributes, revision history, and multi-level Where-Used (`GET /api/rdWorkbench:plmPartDetail`).
- `plm-bom-drawers`: launches 新料查重预编码 (`[data-plm-open-part-request="true"]`), 冻结基线 (`[data-plm-open-baseline-freeze="true"]`), 基线红线对比 (`[data-plm-open-baseline-diff="true"]`), and CAD BOM 导入 (`[data-plm-open-cad-import="true"]`).

## How to get to it (user POV)

- Click `PLM` (`button.ops-nav-btn[data-nav="plm"]`) in `nav#sideNav` (defaults to the `物料与 EBOM` tab).
- Navigate directly to `https://workbench.example.com/rd-workbench/plm`.
- Click a `查看 BOM` / part cross-link from `产品树` or `开发流程`.

## Driving it with real-browser-shot

Preconditions:

- `node .agents/skills/verify-rd-workbench/scripts/doctor.mjs` exits `0`.
- Authenticated incognito session in `--actions-file`.
- Production/staging `rd_plm_parts` and `rd_plm_bom_rows` contain live SAP + sample records.

- **Open PLM EBOM tree.** Navigate to `/rd-workbench/plm`, wait for `[data-plm-workspace="true"]` and `table[data-plm-table="ebom"]`. Observable result: `button[data-plm-tab="bom"]` has `aria-selected="true"`, `button[data-plm-view="tree"]` has `data-state="active"`, and multi-level EBOM rows (`tr[data-plm-bom-row]`) render.
- **Test redline filter and BOM picker.** Click `button[data-plm-redline="changed"]` (`waitMs: 500`), verify only rows with non-unchanged `data-plm-diff` remain, then switch back to `button[data-plm-redline="all"]`. Click `button#plmProductSelect` and verify `[role="listbox"][aria-label="选择 EBOM 父件"]` opens with `input[data-plm-bom-picker-input="true"]`.
- **Switch to 27k parts table and facet filter.** Click `button[data-plm-view="parts"]`, wait for `table[data-plm-table="parts"]`. Click `button[data-plm-part-filter="9001"]` (`waitMs: 700`). Observable result: `[data-plm-parts-total="true"]` updates with filtered count, rows (`tr[data-plm-part-row]`) display `9001` parts, and `[data-plm-parts-pagination="true"]` renders working next/prev buttons.
- **Inspect part detail drawer and Where-Used.** Click the first `tr[data-plm-part-row]`, wait for `aside#detailSheet`. Observable result: part details and Where-Used section load without errors; close via `button#btnCloseSheet`.
- **Capture proof.** Shoot `/tmp/verify-rd-workbench-proof/04-plm-ebom.png` and `/tmp/verify-rd-workbench-proof/04-plm-parts-27k.png`. Confirm `headed: true`, `horizontalOverflowPx: 0`, `consoleErrors: []`, and `pageErrors: []`.

## Gotchas

- `PlmView` has two search inputs when in `parts` view: topbar `input#plmSearch` and inline `input#plmPartsSearch`. Use `input#plmPartsSearch` for SQL-backed 27k material queries and wait `>= 600ms` for debounce + SQL response.
- Switching BOM parent via `button#plmProductSelect` for deep SAP assemblies can trigger recursive `maxDepth=6` expansion; wait for loading indicators to clear before capturing screenshots.
- Do not submit `plmPartRequestCreate` or `plmBaselineFreeze` against live SAP part numbers during read-only QA; if testing writes, use a clearly prefixed `[QA-VERIFY]` name and revert afterwards.
