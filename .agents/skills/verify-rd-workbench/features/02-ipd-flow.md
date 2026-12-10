# 02 · IPD 开发流程（泳道矩阵与阶段评审）

The IPD Flow view displays a project's end-to-end L1 stages, TR/DCP stage reviews (`阶段评审`), and cross-functional PDT swimlanes (`div#boardWrap`), with L2/L3 granularity switching, PDT role filtering, manual Meegle workflow refresh, and integrated PLM TR 5-item readiness verification (`PlmTrReadinessCard`).

## Sub-features

- `flow-project-switch`: switches the active IPD project via `select#projSwitcher` and reloads its stage matrix.
- `flow-l2-l3-toggle`: toggles between compact L2 activity packages (`二级活动`) and expanded L3 node lists (`三级活动`).
- `flow-role-filter`: dims non-matching packages while preserving the active `select#roleFilterSel` highlight even after closing the detail drawer.
- `flow-gate-and-tr-readiness`: clicking a stage review button (`button.ipd-gate-btn[data-pkg]`) opens `aside#detailSheet` with deliverable status and live TR 5-item readiness (`GET /api/rdWorkbench:trReadiness`).
- `flow-manual-refresh`: clicking `button#btnRefreshProject` queues a 60s-debounced single-project refresh via `POST /api/rdWorkbench:requestRefresh`.

## How to get to it (user POV)

- Click `开发流程` (`button.ops-nav-btn[data-nav="flow"]`) in the sidebar.
- Navigate directly to `/rd-workbench/flow` (L2) or `/rd-workbench/flow-l3` (L3 expanded).
- Click a project row in `研发项目 → 项目清单`, or click a linked project jump inside a PLM ECN/BOM drawer.

## Driving it with real-browser-shot

Preconditions:

- `node .agents/skills/verify-rd-workbench/scripts/doctor.mjs` exits `0`.
- Authenticated incognito session in `--actions-file` with at least one IPD project containing workflow nodes.

- **Open IPD Flow (L2).** Navigate to `/rd-workbench/flow` and wait for `div#boardWrap`. Action: `{ "type": "goto", "url": "https://workbench.example.com/rd-workbench/flow" }`, `{ "type": "waitSelector", "selector": "div#boardWrap" }`. Observable result: `header#topBar .ops-topbar-title` reads `开发流程`, `select#projSwitcher` shows the active project, and `button.cs-tab-pill[data-fmode="l2"]` has `data-state="active"`.
- **Switch to L3 activity breakdown.** Click `button.cs-tab-pill[data-fmode="l3"]` with `waitMs: 600`. Observable result: `div#boardWrap` gains class `is-l3` and `.ipd-matrix` renders expanded L3 task items inside each swimlane card.
- **Inspect a stage review and upstream/downstream highlighting.** Click the first `button.ipd-gate-btn[data-pkg]` (or `div.ipd-l2-card[data-pkg]`), wait for `aside#detailSheet`. Observable result: clicked item gains `.is-selected`, related upstream/downstream cards gain `.is-rel`, and `aside#detailSheet` opens with node details (and TR readiness items for TR/DCP reviews). Close via `button#btnCloseSheet`.
- **Verify PDT role filter persistence.** Change `select#roleFilterSel` to a non-`ALL` role (via `eval` dispatching `change`), wait `400ms`. Observable result: unrelated `.ipd-l2-card` elements receive `.is-dim`; opening and closing `aside#detailSheet` keeps the role filter active.
- **Capture proof.** Record `{ "type": "shot", "out": "/tmp/verify-rd-workbench-proof/02-ipd-flow-l2.png" }` and `{ "type": "shot", "out": "/tmp/verify-rd-workbench-proof/02-ipd-flow-l3.png" }`. Confirm `headed: true`, `horizontalOverflowPx: 0`, `consoleErrors: []`, and `pageErrors: []`.

## Gotchas

- Do not click `button#btnRefreshProject` during strictly read-only verification unless explicitly testing the refresh queue: it inserts a row into `rd_refresh_requests` and enters a 60-second debounce window for that project.
- In L3 mode (`div#boardWrap.is-l3`), horizontal panning happens inside `div#boardWrap` via `attachDragPan`; page-level `horizontalOverflowPx` must still remain `0`.
- When a workflow has zero nodes for a given PDT lane, that swimlane is intentionally omitted from the matrix (`activeLanes`).
