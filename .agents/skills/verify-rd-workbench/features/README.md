# SoundWorkbench R&D Workbench verification map

This directory is the maintained source for verifying the user-facing behavior of SoundWorkbench R&D Workbench (`/rd-workbench` 6 menus + NocoBase Native Hybrid Workbench 2.0). Read this index before driving the app, then follow the matching feature file as the exact recipe.

## Baseline preconditions

- Live or staging NocoBase `2.2.57` instance is reachable at `https://workbench.example.com` (override with `--url` if testing staging).
- Run `node .agents/skills/verify-rd-workbench/scripts/doctor.mjs` first and require exit code `0` (API healthy, `@soundworkbench/plugin-rd-workbench` enabled with `?hash=`, bundle `cache-control` contains `no-cache`, and `/usr/local/bin/real-browser-shot --health` returns `headed: true`).
- For authenticated views (`/rd-workbench/*` and `/admin`), sign in inside the isolated `real-browser-shot` incognito context via `/signin` using a controlled QA account (never hardcode or print credentials; delete any temporary `0600` actions file immediately after the run).
- Default mode is **read-only inspection**. Any recipe that tests writes must isolate mutations to `[QA-VERIFY]` test records and clean them up before finishing.

## Driving conventions

- Drive every browser scenario through `/usr/local/bin/real-browser-shot` (`1440x900@2x` headed desktop Chrome, never HeadlessChrome, never `file://`).
- Prefer stable DOM handles observed in source (`id`, `data-nav`, `data-plm-*`, `aria-label`, `role`) over fragile CSS hierarchy or pixel coordinates.
- Treat every command and selector in the feature files as literal.
- After opening the right detail drawer (`aside#detailSheet`), close it via `button#btnCloseSheet` or `Escape` before asserting background state.
- Retain proof screenshots in `/tmp/verify-rd-workbench-proof/` during cleanup; remove only temporary action scripts and `[QA-VERIFY]` test data.

## Proof and skip reporting

- Capture both the user action (or active filter/tab state) and the resulting observable UI state, not only an initial landing screen.
- Every UI proof must include: `doctor.mjs` bundle `?hash=`, `real-browser-shot` JSON diagnostics (`headed: true`, `horizontalOverflowPx: 0`, `consoleErrors: []`, `pageErrors: []`), and visual verification of the PNG via `read_file`.
- For write journeys, verify persistence via a second read-only view (re-open list or reload) before cleaning up.
- Record the feature ID (e.g. `plm-bom-redline`) and entry point used alongside each artifact.
- If a feature or entry point cannot be driven (e.g. missing QA credentials or absent seed precondition), report it explicitly as skipped with the unmet precondition — never claim an untested path passed.

## Feature entry contract

Each feature file in this directory starts with a single H1 title and one summary paragraph, followed by exactly four H2 sections in this order:

1. `Sub-features` — short IDs with one line per user-visible behavior.
2. `How to get to it (user POV)` — every real user entry point (sidebar button, direct URL, cross-link).
3. `Driving it with real-browser-shot` — begins with `Preconditions:` and pairs each user step with an exact handle/command and observable result.
4. `Gotchas` — concrete traps that can waste or invalidate a verification run.

`npm run check:guardrails` enforces this contract automatically on every commit and PR.

## Features

- [01 · 研发项目（IPD 发布路线图与项目清单）](./01-rd-projects.md) covers `/rd-workbench/projects`, roadmap vs list tabs, level/line filters, and project detail drawer.
- [02 · IPD 开发流程（泳道矩阵与阶段评审）](./02-ipd-flow.md) covers `/rd-workbench/flow`, project switcher, manual Meegle refresh, PDT role filter, L2/L3 toggle, and TR readiness card.
- [03 · 规划中心三视图（细腰架构 / 产品树 / 技术树）](./03-planning-trees.md) covers `/rd-workbench/waist`, `/rd-workbench/ptree`, and `/rd-workbench/ttree` bidirectional highlighting, search, and detail drawer.
- [04 · PLM 物料主数据与多级 EBOM](./04-plm-parts-bom.md) covers `/rd-workbench/plm` (`bom` tab): SAP BOM picker, 27k parts pagination/facets, redline filter, baseline freeze/diff, new part request, and CAD BOM import.
- [05 · PLM 受控电子仓、外发包与 3D 看图](./05-plm-vault-3d.md) covers `/rd-workbench/plm` (`cad` tab): immutable vault version history, CAD checkout locks, release packages with PDF watermark, CAD bridge, and in-browser 3D STEP viewer with markups.
- [06 · PLM 工程变更、质量合规与 SAP 边界](./06-plm-change-quality.md) covers `/rd-workbench/plm` (`ecn`, `quality`, `sap` tabs): ECN/ECR workflows, DVT quality & CAPA, RTM, compliance certs & AVL, and SAP dry-run precheck.
- [07 · 研发工作台 2.0（NocoBase 原生混合页面）](./07-native-workbench-2.md) covers `/admin` sidebar group `研发工作台 2.0（原生混合）`, 7 native hybrid pages (Table / Kanban / Calendar / Gantt / ECharts + custom React blocks), SoundWorkbench 2.0 themes, and `nocobase-scripts` schema verification.
