# 05 · PLM 受控电子仓、外发包与 3D 看图

The Controlled Vault & 3D Viewer workspace (`图档与外发仓` tab inside `/rd-workbench/plm`) manages immutable document version chains (`A.1 → A.2 → B.1`), CAD checkout row locks, watermarked supplier release packages, 4-CAD bridge exports, and an in-browser WebGL 3D STEP/IGES viewer (`Plm3dViewerModal`) with explode, section, measure, and 3D pin markups.

## Sub-features

- `vault-files-and-history`: lists controlled files (`table[data-plm-table="vault-files"]`), filters by category/lifecycle, and expands immutable version chain rows (`button[data-plm-vault-history-btn]` → `tr[data-plm-vault-history-row]`).
- `vault-cad-locks`: toggles the inline segment to `CAD 检入锁` to view and filter SolidWorks/UG/Cadence/Altium checkout locks.
- `vault-release-packages`: switches to `外发受控包` (`button[data-plm-subtab="packages"]`) showing `table[data-plm-table="release-packages"]`, package detail drawer, and dynamic PDF watermark downloads (`button[data-plm-pkg-wm-download]`).
- `vault-cad-bridge`: switches to `CAD 集成桥` (`button[data-plm-subtab="bridge"]`) showing OrCAD CIS / Altium DbLib / SolidWorks export cards (`div[data-plm-bridge]`).
- `vault-3d-viewer`: opens `Plm3dViewerModal` (`button[data-plm-3d-open]`) loading self-hosted `occt-import-js` WASM + Three.js (`canvas[data-plm-3d-canvas="true"]`) with assembly tree, explode slider, section plane, measure, and 3D markups sidebar (`aside[data-plm-3d-markups-panel="true"]`).

## How to get to it (user POV)

- Inside `/rd-workbench/plm`, click the `图档与外发仓` tab (`button[role="tab"][data-plm-tab="cad"]`).
- Switch sub-tabs via `button[data-plm-subtab="vault"]` (`受控电子仓`), `button[data-plm-subtab="packages"]` (`外发受控包`), or `button[data-plm-subtab="bridge"]` (`CAD 集成桥`).
- Click `3D 看图` (`button[data-plm-3d-open]`) on any `.step` / `.stp` / `.iges` / `.stl` row in `table[data-plm-table="vault-files"]`.

## Driving it with real-browser-shot

Preconditions:

- `node .agents/skills/verify-rd-workbench/scripts/doctor.mjs` exits `0`.
- Authenticated incognito session in `--actions-file`.
- At least one controlled STEP file (e.g. seeded `sample-demo-x1.step`) exists in `rd_plm_files`.

- **Open Controlled Vault table.** On `/rd-workbench/plm`, click `button[role="tab"][data-plm-tab="cad"]` and wait for `section[data-plm-panel="cad"]` and `table[data-plm-table="vault-files"]`. Observable result: `button[data-plm-subtab="vault"]` has `data-state="active"` and controlled rows (`tr[data-plm-vault-row]`) render with version, lifecycle badge, and SHA-256 indicator.
- **Expand immutable version history.** Click the first `button[data-plm-vault-history-btn]` (`waitMs: 600`). Observable result: an expanded `tr[data-plm-vault-history-row]` appears listing ordered revisions (`A.1`, `A.2`, ...) without console errors.
- **Open 3D STEP Viewer and test interactive tools.** Click `button[data-plm-3d-open]` on a STEP row, wait for `[data-plm-3d-modal]` and `canvas[data-plm-3d-canvas="true"]` (allow `waitMs: 2500` for WASM STEP parse). Observable result: `[data-plm-3d-loading="true"]` disappears, `[data-plm-3d-error="true"]` is absent, and multi-part 3D geometry renders on the WebGL canvas. Click `button[data-plm-3d-tool="explode"]` and `button[data-plm-3d-tool="markups"]` to verify `[data-plm-3d-explode-bar="true"]` and `aside[data-plm-3d-markups-panel="true"]` appear. Close via `button[data-plm-3d-close="true"]`.
- **Inspect Release Packages and CAD Bridge.** Click `button[data-plm-subtab="packages"]`, wait for `table[data-plm-table="release-packages"]`; then click `button[data-plm-subtab="bridge"]`, wait for `div[data-plm-cad-bridge="true"]`. Observable result: release packages table and CAD bridge cards render cleanly.
- **Capture proof.** Shoot `/tmp/verify-rd-workbench-proof/05-vault-files.png` and `/tmp/verify-rd-workbench-proof/05-3d-viewer.png` (while the 3D modal is open and rendered). Confirm `headed: true`, `horizontalOverflowPx: 0`, `consoleErrors: []`, and `pageErrors: []`.

## Gotchas

- `occt-import-js.wasm` is lazy-loaded from `/static/plugins/@soundworkbench/plugin-rd-workbench/dist/client/assets/occt-import-js.wasm` only when `3D 看图` is clicked; verify zero `404` in `httpErrors` and wait until `[data-plm-3d-loading="true"]` clears before snapping the screenshot.
- Never publish or supersede real production drawings during QA: published files are locked `chmod 0444` on disk and cannot be overwritten.
- Downloading a release package file (`plmReleasePkgFileDownload`) increments the package download counter and writes an audit record; only trigger it on a dedicated QA package.
