---
name: verify-rd-workbench
description: "Project-local verification skill for SoundWorkbench R&D Workbench (IPD + PLM + Native Hybrid Workbench 2.0) on NocoBase 2.2.57. Use when verifying UI changes, plugin releases, cache-busting headers, 6 /rd-workbench menus, or 7 Native Hybrid Workbench 2.0 pages via headed real-browser-shot."
---

# Verify SoundWorkbench R&D Workbench (`verify-rd-workbench`)

This skill drives the live SoundWorkbench R&D Workbench (`https://workbench.example.com`) the way an R&D engineer uses it, using the host's headed desktop Chrome wrapper (`/usr/local/bin/real-browser-shot`) and read-only health diagnostics (`scripts/doctor.mjs`).

Read [features/README.md](./features/README.md) before driving individual pages, then follow the matching feature recipe under `features/01`–`07`.

## Launch

Production / staging verification targets the live NocoBase `2.2.57` instance at `https://workbench.example.com` (serving `@soundworkbench/plugin-rd-workbench`, `@soundworkbench/plugin-auth-oidc`, and Workbench 2.0 schemas). There is no standalone local NocoBase server started inside a feature worktree.

Before driving any UI after a code change:

1. Build and verify the repo locally first:
   ```bash
   npm run check:all
   ```
2. For `@soundworkbench/plugin-rd-workbench` releases, verify `package.json` `version`, `dist/`, and `dist-tar/soundworkbench-plugin-rd-workbench-<version>.tgz` are bumped in lockstep, deployed to NocoBase, and enabled (`yarn pm enable @soundworkbench/plugin-rd-workbench`).
3. Confirm the host headed desktop Chrome daemon (`127.0.0.1:9227`) is online:
   ```bash
   /usr/local/bin/real-browser-shot --health
   ```
   Ready means JSON output reports `"ok": true` and `"headed": true` (never HeadlessChrome).

**Isolation rule (shared live instance):**
- Never mutate production IPD projects, live SAP parts, or published vault files during read-only QA.
- Any write verification (ECR/ECN creation, WIP vault upload, 3D markup creation, quality issue creation) MUST target dedicated clearly-prefixed test records (e.g. `[QA-VERIFY]`) and revert or delete them immediately after capturing proof.
- Never share login state across runs: `real-browser-shot` opens a fresh incognito browser context per invocation and closes it on exit.

## Doctor

Run the read-only health check first before every verification session or whenever a page looks stale:

```bash
node .agents/skills/verify-rd-workbench/scripts/doctor.mjs
```

Optional flags:
- `--url <origin>` — override target origin (default: `https://workbench.example.com`)
- `--json` — emit machine-readable JSON diagnostics

What `doctor.mjs` checks (read-only, zero mutations):
1. `GET /api/app:getInfo` returns HTTP 200 and reports NocoBase version + `postgres` dialect.
2. `GET /api/pm:listEnabled` returns HTTP 200 and includes `@soundworkbench/plugin-rd-workbench` with a client bundle URL carrying `?hash=<rev>`.
3. `HEAD <bundleUrl>` returns HTTP 200 and `cache-control` contains `no-cache` (fails immediately if `max-age=31536000` or `immutable` is detected).
4. `GET /rd-workbench` returns HTTP 200.
5. `/usr/local/bin/real-browser-shot --health` exits 0 with `ok: true` and `headed: true`.

Do NOT proceed to UI driving if `doctor.mjs` exits non-zero.

## Drive

All browser verification MUST use `/usr/local/bin/real-browser-shot` at default `1440x900@2x` (`2880x1800` Retina PNG). Never fall back to headless browsers or `file://` mock HTML.

### Unauthenticated surface (smoke proof)
```bash
mkdir -p /tmp/verify-rd-workbench-proof
/usr/local/bin/real-browser-shot \
  --url 'https://workbench.example.com/signin' \
  --wait-ms 1200 \
  --out '/tmp/verify-rd-workbench-proof/signin-proof.png'
```

### Authenticated multi-step workflow (`--actions-file`)
Unauthenticated requests to `/rd-workbench` silently redirect to `/signin?redirect=...` when `localStorage.NOCOBASE_TOKEN` is absent. For authenticated feature recipes, write a `0600` temporary JSON actions plan (injecting a controlled QA account or token via runtime environment, never committed or echoed) and delete it immediately after the run:

```bash
umask 077
cat <<'EOF' > /tmp/verify-rd-workbench-plan.json
[
  { "type": "goto", "url": "https://workbench.example.com/signin" },
  { "type": "waitSelector", "selector": "form" },
  { "type": "goto", "url": "https://workbench.example.com/rd-workbench/projects" },
  { "type": "waitSelector", "selector": "nav#sideNav" },
  { "type": "shot", "out": "/tmp/verify-rd-workbench-proof/01-projects.png", "waitMs": 1200 },
  { "type": "click", "selector": "button.ops-nav-btn[data-nav=\"plm\"]", "waitMs": 1200 },
  { "type": "waitSelector", "selector": "[data-plm-workspace=\"true\"]" },
  { "type": "shot", "out": "/tmp/verify-rd-workbench-proof/04-plm-bom.png", "waitMs": 1200 }
]
EOF
/usr/local/bin/real-browser-shot --actions-file /tmp/verify-rd-workbench-plan.json --strict
rm -f /tmp/verify-rd-workbench-plan.json
```

Stable top-level navigation handles in `/rd-workbench`:
- Sidebar nav (`nav#sideNav`): `button[data-nav="projects"]` (`研发项目`), `button[data-nav="flow"]` (`开发流程`), `button[data-nav="waist"]` (`细腰架构`), `button[data-nav="ptree"]` (`产品树`), `button[data-nav="ttree"]` (`技术树`), `button[data-nav="plm"]` (`PLM`).
- Direct deep links: `/rd-workbench/projects`, `/rd-workbench/list`, `/rd-workbench/flow`, `/rd-workbench/flow-l3`, `/rd-workbench/waist`, `/rd-workbench/ptree`, `/rd-workbench/ttree`, `/rd-workbench/plm`.
- NocoBase admin / Workbench 2.0 switch: `a.ops-nb-admin-link[href="/admin"]` (`NocoBase 底座`).
- Right detail drawer: `aside#detailSheet[aria-label="详情抽屉"]`, close button `button#btnCloseSheet[aria-label="关闭"]`.

## Evidence

Store proof artifacts in `/tmp/verify-rd-workbench-proof/` (or a task-scoped `/tmp/verify-rd-workbench-<run-id>/` directory).

Every valid UI proof MUST record:
1. `doctor.mjs` exit code `0` and the active plugin bundle `?hash=`.
2. `real-browser-shot` JSON output confirming:
   - `"headed": true`
   - `width` / `height` matching `2880x1800` (desktop `1440x900@2x`) or `1170x2532` (mobile `390x844@3x`)
   - `"horizontalOverflowPx": 0`
   - `"consoleErrors": []` and `"pageErrors": []`
3. Visual inspection of every captured PNG via `read_file` to verify no blank screens, clipped Chinese text, overlapping headers, or broken WebGL canvas.
4. For write flows, a read-only second check (re-opening the view or querying the corresponding read API) proving persistence and subsequent cleanup.

## Cleanup

1. Delete any temporary credentialed actions file immediately:
   ```bash
   rm -f /tmp/verify-rd-workbench-plan.json
   ```
2. Delete or revert any `[QA-VERIFY]` test records created during write verification.
3. Confirm no stray browser tabs remain (note: `real-browser-shot` automatically closes its isolated incognito context on exit; never kill the host Chrome daemon `127.0.0.1:9227`).
4. **Never delete proof artifacts** in `/tmp/verify-rd-workbench-proof/` during cleanup; confirm the PNG files still exist after cleanup.

## Helpers

- **`scripts/doctor.mjs`** (executable Node 22 ESM, zero external deps):
  ```bash
  node .agents/skills/verify-rd-workbench/scripts/doctor.mjs
  node .agents/skills/verify-rd-workbench/scripts/doctor.mjs --url https://workbench.example.com --json
  ```
- **Host browser harness (`/usr/local/bin/real-browser-shot`)**:
  ```bash
  /usr/local/bin/real-browser-shot --health
  /usr/local/bin/real-browser-shot --url <https-url> --out <png-path> --wait-ms 1200
  /usr/local/bin/real-browser-shot --actions-file <plan.json> --strict
  ```
- **Workbench 2.0 read-only schema verifier** (requires `NOCOBASE_TOKEN` in env, zero writes):
  ```bash
  npm --prefix nocobase-scripts run verify -- --json
  ```
