# 01 · 研发项目（IPD 发布路线图与项目清单）

The R&D Projects view presents all IPD projects across SoundWorkbench product lines in two switchable tabs: a horizontal multi-month release roadmap (`发布路线图`) and a filterable grouped project inventory (`项目清单`), both backed by `GET /api/rdWorkbench:snapshot` and opening the right detail drawer (`aside#detailSheet`).

## Sub-features

- `projects-roadmap`: displays product-line swimlanes across the 13-month timeline (`div#rmScroll`) with today's marker and company-level highlight stars.
- `projects-roadmap-level`: switches between all roadmap models (`全部 N 款`) and company-level focus (`公司级重点`).
- `projects-list`: switches to the grouped project table (`项目清单`) with template (`PDP`/`ALL`), status (`open`/`done`), product-line, and test-project filters.
- `projects-drawer-and-jump`: clicking a roadmap card opens `aside#detailSheet`; clicking a project row in `项目清单` jumps into its IPD workflow in `开发流程`.

## How to get to it (user POV)

- Navigate directly to `https://workbench.example.com/rd-workbench` or `/rd-workbench/projects` (default view).
- Navigate directly to `/rd-workbench/list` (or `#list`) to open the `项目清单` tab immediately.
- Click the `研发项目` button (`button.ops-nav-btn[data-nav="projects"]`) or the top-left brand logo (`a#brandHome`) in the sidebar.

## Driving it with real-browser-shot

Preconditions:

- `node .agents/skills/verify-rd-workbench/scripts/doctor.mjs` exits `0`.
- An authenticated incognito session is established in the `--actions-file` via `/signin` before navigating to `/rd-workbench/projects`.

- **Open roadmap view.** Navigate to `/rd-workbench/projects` and wait for `nav#sideNav` and `div#rmScroll`. Action: `{ "type": "goto", "url": "https://workbench.example.com/rd-workbench/projects" }`, `{ "type": "waitSelector", "selector": "div#rmScroll" }`. Observable result: `header#topBar .ops-topbar-title` reads `研发项目`, `button.cs-tab-line[data-ptab="roadmap"]` has `data-state="active"`, and product-line rows render inside `div#rmScroll`.
- **Filter company-level focus.** Click `button.cs-tab-pill[data-rmlv="公司级"]` with `waitMs: 500`. Observable result: the pill switches to `data-state="active"` and only `公司级` items remain visible on the roadmap canvas.
- **Inspect roadmap detail drawer.** Click the first visible `[data-rm-id]` roadmap item, wait for `aside#detailSheet`. Observable result: `aside#detailSheet[aria-label="详情抽屉"]` slides open showing project stage, planned release date, and PVT milestone; close it via `button#btnCloseSheet`.
- **Switch to project list.** Click `button.cs-tab-line[data-ptab="list"]` with `waitMs: 600`. Observable result: `button.cs-tab-line[data-ptab="list"]` has `data-state="active"`, grouped product-line sections render, and clicking a project row navigates to `开发流程` with that project selected.
- **Capture proof.** Add `{ "type": "shot", "out": "/tmp/verify-rd-workbench-proof/01-rd-projects-roadmap.png", "waitMs": 800 }` and `{ "type": "shot", "out": "/tmp/verify-rd-workbench-proof/01-rd-projects-list.png", "waitMs": 800 }`. Run `/usr/local/bin/real-browser-shot --actions-file /tmp/verify-rd-workbench-plan.json --strict` and verify `headed: true`, `horizontalOverflowPx: 0`, `consoleErrors: []`, and `pageErrors: []`.

## Gotchas

- Unauthenticated visits to `/rd-workbench/projects` redirect silently to `/signin?redirect=%2Frd-workbench%2Fprojects` whenever `localStorage.NOCOBASE_TOKEN` is missing.
- On desktop viewports (`1440x900`), `div#rmScroll` auto-scrolls horizontally toward the right end (`scrollWidth - clientWidth`) on mount so current/upcoming months are in view; do not treat non-zero `scrollLeft` inside `div#rmScroll` as page overflow.
- On mobile viewports (`--mobile`), the roadmap switches to stacked cards (`.rm-m-wrap`) instead of `div#rmScroll`.
