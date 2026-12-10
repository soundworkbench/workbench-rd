# 03 · 规划中心三视图（细腰架构 / 产品树 / 技术树）

The three Planning Center views render live architecture relationships from `GET /api/rdWorkbench:planningBundle` (10-minute server-side single-flight cache over Planning MCP with built-in fallback): Waist Architecture (`细腰架构`), Product Tree (`产品树`), and Tech Tree (`技术树`).

## Sub-features

- `planning-waist-highlight`: clicking any node across Industry / Application / Family / Product Line / Platform (`button.waist-node[data-w-kind][data-w-id]`) highlights its full connected chain (`.is-rel`) and reveals `button#btnClearWaist` (`清除选中`).
- `planning-ptree-filter-search`: switches product lines (`button[data-ptline]`), filters by product family (`select#ptFamSel`), and live-searches models via `input#ptSearch`.
- `planning-ptree-drawer`: clicking any product chip (`button.ptree-prod[data-prod-id]`) opens `aside#detailSheet` with series metadata and PLM cross-links.
- `planning-ttree-status`: filters technology cards by maturity pill (`button[data-ttst="ALL|已成熟|需迭代|未掌握|规划方向"]`) and cross-highlights linked tech platforms and product platforms (`button[data-tt-kind]`).

## How to get to it (user POV)

- Click `细腰架构` (`button[data-nav="waist"]`), `产品树` (`button[data-nav="ptree"]`), or `技术树` (`button[data-nav="ttree"]`) in `nav#sideNav`.
- Navigate directly to `/rd-workbench/waist`, `/rd-workbench/ptree`, or `/rd-workbench/ttree`.
- Jump to `产品树` from a PLM Part Where-Used cross-link (`onJumpToProductTree`).

## Driving it with real-browser-shot

Preconditions:

- `node .agents/skills/verify-rd-workbench/scripts/doctor.mjs` exits `0`.
- Authenticated incognito session in `--actions-file`.

- **Drive Waist Architecture (`细腰架构`).** Navigate to `/rd-workbench/waist`, wait for `.waist-diagram`. Click a waist line node `button.waist-node[data-w-kind="line"]` with `waitMs: 500`. Observable result: clicked node gets `.is-selected`, connected nodes across all layers get `.is-rel`, `button#btnClearWaist` appears in `header#topBar`, and `aside#detailSheet` opens. Click `button#btnClearWaist` and confirm `.is-dim` clears.
- **Drive Product Tree (`产品树`).** Click `button.ops-nav-btn[data-nav="ptree"]`, wait for `div#ptreeBody`. Fill `input#ptSearch[aria-label="搜索产品或型号"]` with `CRY` (`waitMs: 400`). Observable result: `div#ptreeBody` filters down to matching models (`button.ptree-prod`); clearing the input restores all families; clicking a `button.ptree-prod` opens `aside#detailSheet`.
- **Drive Tech Tree (`技术树`).** Click `button.ops-nav-btn[data-nav="ttree"]`, wait for `.ttree-grid`. Click `button.cs-tab-pill[data-ttst="需迭代"]` (`waitMs: 400`), then click the first `button.ttree-card[data-tt-kind="tech"]`. Observable result: filtered cards display `需迭代`, and linked platform chips in `技术平台` / `产品平台` bands highlight with `.is-rel`.
- **Capture proof.** Shoot `/tmp/verify-rd-workbench-proof/03-waist.png`, `/tmp/verify-rd-workbench-proof/03-ptree.png`, and `/tmp/verify-rd-workbench-proof/03-ttree.png`. Confirm `headed: true`, `horizontalOverflowPx: 0`, `consoleErrors: []`, and `pageErrors: []`.

## Gotchas

- If `PLANNING_MCP_TOKEN` is absent or upstream Planning MCP times out, the backend transparently falls back to bundled snapshot JSON (`dev-planning.json`); check the API response metadata (`source`) if live planning freshness is what you are verifying.
- Selecting a non-existent search query in `input#ptSearch` renders `.ptree-empty` (`未找到匹配「...」的产品`); always clear `input#ptSearch` before testing `select#ptFamSel` counts.
- Clicking a node in `细腰架构` or `技术树` opens `aside#detailSheet` on top of the right edge; capture the highlight state after closing or with the drawer intentionally visible depending on what the proof asserts.
