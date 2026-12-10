# 07 · 研发工作台 2.0（NocoBase 原生混合页面）

Native Hybrid Workbench 2.0 lives inside the NocoBase `/admin` shell under the top-level menu group `研发工作台 2.0（原生混合）` (`schemaUid: swb-rd-v2-group`). Bootstrapped idempotently by `nocobase-scripts/`, it pairs our 4 custom React blocks (`RdRoadmapBlock`, `RdFlowBlock`, `RdPlanningBlock`, `RdPlmBlock`) with NocoBase native Table, Kanban, Calendar, Gantt, and ECharts blocks across 7 pages, styled with `SoundWorkbench 2.0 Light` / `SoundWorkbench 2.0 Dark` themes.

## Sub-features

- `v2-schema-verify`: read-only CLI check (`npm --prefix nocobase-scripts run verify -- --json`) confirms 10 collection metadata sets, 2 themes, and all 7 pages (`swb-rd-v2-*` schema UIDs) exist without mutating any table.
- `v2-projects-hybrid`: `研发项目` page (`swb-rd-v2-projects-page`) switches across `发布路线图` (`RdRoadmapBlock`), `项目清单与统计` (ECharts + native `rd_projects` table with Filter/Export/Detail Drawer), and `原生甘特图（对比）` (`pvt_date` → `planned_release_date`).
- `v2-flow-and-planning`: `开发流程` (`RdFlowBlock`) and `架构规划` (`RdPlanningBlock`) render inside native NocoBase CardItem layouts.
- `v2-plm-native-views`: `PLM 物料与 BOM` (`RdPlmBlock` + 27k native `rd_plm_parts` table), `PLM 变更管理` (ECN Kanban + `rd_plm_ecns` / `rd_plm_ecrs` tables), `PLM 质量与合规` (DVT ECharts + Kanban, Ex/Safety cert Calendar by `expires_at`, RTM/AVL table), and `PLM 图档与 SAP` (`rd_plm_files`, `rd_plm_release_packages`, `rd_plm_sap_jobs`).

## How to get to it (user POV)

- Click `NocoBase 底座` (`a.ops-nb-admin-link[href="/admin"]`) at the bottom of the `/rd-workbench` sidebar, then expand `研发工作台 2.0（原生混合）` in the NocoBase navigation menu.
- Navigate directly to `https://workbench.example.com/admin` after signing in with a role granted Workbench 2.0 routes (`rd_builder` or `root`).
- Run `npm --prefix nocobase-scripts run verify -- --json` from the terminal for headless schema/metadata verification.

## Driving it with real-browser-shot

Preconditions:

- `node .agents/skills/verify-rd-workbench/scripts/doctor.mjs` exits `0`.
- Authenticated incognito session in `--actions-file` with `rd_builder` or `root` role.
- `研发工作台 2.0（原生混合）` has been bootstrapped on the target instance.

- **Run read-only CLI schema verification (optional when `NOCOBASE_TOKEN` is loaded in env).** Run `npm --prefix nocobase-scripts run verify -- --json`. Observable result: exit code `0`, `missing: 0` across 10 collections, 2 themes (`SoundWorkbench 2.0 Light` / `SoundWorkbench 2.0 Dark`), and 7 pages.
- **Open `/admin` and locate Workbench 2.0 menu group.** Navigate to `https://workbench.example.com/admin`, wait for `.ant-menu` (`waitMs: 1500`). Observable result: menu item `研发工作台 2.0（原生混合）` is visible and active theme uses SoundWorkbench 2.0 primary palette (`#170057` light / `#c4b5fd` dark).
- **Verify hybrid project page tabs.** Open `研发项目` under `研发工作台 2.0（原生混合）`, verify `发布路线图`, click tab `项目清单与统计` (confirm ECharts canvas + native `rd_projects` table + `筛选` / `导出 Excel` toolbar), then click `原生甘特图（对比）`. Observable result: all 3 tabs render cleanly with zero console/page errors.
- **Spot-check native PLM Kanban & Calendar pages.** Open `PLM 变更管理` (confirm `ECN 变更看板` columns render by `status`) and `PLM 质量与合规 → 防爆安规认证日历` (confirm native Calendar grid renders by `expires_at`). Observable result: native cards and calendar events populate from live `rd_plm_*` collections.
- **Capture proof.** Shoot `/tmp/verify-rd-workbench-proof/07-workbench2-projects.png` and `/tmp/verify-rd-workbench-proof/07-workbench2-plm-kanban.png`. Confirm `headed: true`, `horizontalOverflowPx: 0`, `consoleErrors: []`, and `pageErrors: []`.

## Gotchas

- Never run `nocobase-scripts` with `--reset` against production without explicit operator approval and a preceding `--reset --dry-run`; while `--reset` never drops tables, it recreates `swb-rd-v2-*` UI schemas and discards manual visual edits made in the NocoBase UI designer.
- NocoBase `/admin` uses Ant Design 5 menu DOM; do not rely on `/rd-workbench` custom selectors (`.ops-sidebar`, `nav#sideNav`) once navigated to `/admin`.
- Users without `rd_builder` or `root` ACL grants will not see the `研发工作台 2.0（原生混合）` menu group in `/admin`.
