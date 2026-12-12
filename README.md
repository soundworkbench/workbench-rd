# SoundWorkbench RD

> Open-Core IPD + PLM Engineering Workbench built natively on **NocoBase 2.2.57**.

SoundWorkbench RD provides a unified, extensible engineering platform covering Integrated Product Development (IPD) portfolios, multi-level BOM & change management (ECR/ECN), controlled CAD vaults with browser-native 3D STEP/IGES viewing (`occt-import-js` + Three.js), watermarked supplier release packages, and lightweight 4-CAD desktop integration (SolidWorks, UG/NX, OrCAD CIS, Altium Designer).

---

## Repository Architecture

```text
workbench-rd/
├── nocobase-plugins/
│   ├── plugin-rd-workbench/   # @soundworkbench/plugin-rd-workbench (18 rd_* collections, /api/rdWorkbench:*, 3D viewer, Vault)
│   └── plugin-auth-oidc/      # @soundworkbench/plugin-auth-oidc (PKCE S256, native RS256 JWKS, fail-closed allowlist)
├── nocobase-scripts/          # Idempotent Workbench 2.0 native-hybrid metadata, theme & page bootstrapper
├── cad-tools/
│   ├── cad-agent/             # @soundworkbench/cad-agent (SolidWorks & UG/NX local PLM sync agent)
│   └── ecad-bridge/           # OrCAD CIS & Altium Designer read-only SQL views, templates & publisher
├── org/
│   └── default/
│       └── organization.json  # Neutral default organization overlay (brand, tokens, endpoints, ERP mapping, demo SKUs)
├── scripts/
│   └── verify-all.mjs         # Zero-dependency repository guardrails & multi-package test runner
└── .github/                   # Free GitHub Actions CI, CodeQL security scanning, Dependabot & source checks
```

---

## Organization Overlay Injection

SoundWorkbench RD follows a strict open-core boundary: **zero company-specific branding, endpoints, or proprietary SKUs are hardcoded in the core repository**.

1. **Default Configuration**: `org/default/organization.json` ships a neutral RFC 2606 (`example.com`) configuration and synthetic demo products (`DemoDevice-X1`, `DemoArray-A1`, `DemoDAQ-Go`).
2. **Runtime Overlay**: Inject your own organization settings without forking core code via environment variables or an external JSON file:
   - `RD_WORKBENCH_ORG_CONFIG=/path/to/organization.json`
   - `RD_WORKBENCH_BRAND_NAME`, `RD_WORKBENCH_BRAND_DISPLAY_NAME`, `RD_WORKBENCH_WATERMARK_SUFFIX`
   - `RD_WORKBENCH_DEFAULT_HOST_URL`, `RD_WORKBENCH_FEISHU_PROJECT_BASE_URL`
   - `RD_WORKBENCH_SAP_MATERIAL_TYPE_LABELS`, `RD_WORKBENCH_SAP_PRIORITY_TYPES`
3. **Fail-Closed Auth & SoD**: `@soundworkbench/plugin-auth-oidc` enforces PKCE S256, RS256 JWKS signature validation, and a strict fail-closed `NOCOBASE_OIDC_ALLOWLIST` (empty allowlist returns HTTP `403`). Approval workflows (ECR/ECN/part requests/vault publishing) enforce Separation of Duties (SoD) by authenticated user ID.

---

## Quick Start

### Prerequisites

- **Node.js** `>= 22.0.0` & **npm** `>= 10.0.0`
- **Python** `>= 3.12` (for `cad-tools/ecad-bridge` unit tests)
- **NocoBase** `2.2.57` (for runtime plugin hosting)

### Run Guardrails & Full Verification Locally

```bash
# 1. Static guardrails (plugin artifact parity, zero-PII/zero-secret checks, feature map contract)
npm run check:guardrails

# 2. Install & verify plugin-rd-workbench
npm --prefix nocobase-plugins/plugin-rd-workbench ci --legacy-peer-deps
npm --prefix nocobase-plugins/plugin-rd-workbench run typecheck
npm --prefix nocobase-plugins/plugin-rd-workbench run build
npm --prefix nocobase-plugins/plugin-rd-workbench test

# 3. Install & verify plugin-auth-oidc
npm --prefix nocobase-plugins/plugin-auth-oidc install --legacy-peer-deps
npm --prefix nocobase-plugins/plugin-auth-oidc run typecheck
npm --prefix nocobase-plugins/plugin-auth-oidc run build
npm --prefix nocobase-plugins/plugin-auth-oidc test

# 4. Install & verify nocobase-scripts
npm --prefix nocobase-scripts ci --legacy-peer-deps
npm --prefix nocobase-scripts run typecheck
npm --prefix nocobase-scripts test

# 5. Install & verify CAD tools (TypeScript MCAD agent + Python ECAD bridge)
npm --prefix cad-tools/cad-agent ci --legacy-peer-deps
npm --prefix cad-tools/cad-agent run typecheck
npm --prefix cad-tools/cad-agent test
python3 -m unittest discover -s cad-tools/ecad-bridge/tests -v
```

### Packaging for NocoBase 2.2.57

```bash
npm --prefix nocobase-plugins/plugin-rd-workbench run build
npm --prefix nocobase-plugins/plugin-rd-workbench run pack:tgz
```

The versioned release tarball is generated at `nocobase-plugins/plugin-rd-workbench/dist-tar/soundworkbench-plugin-rd-workbench-<version>.tgz`.

---

## CI/CD & Security Automation

This repository includes ready-to-use GitHub workflows under `.github/`:

- **CI (`.github/workflows/ci.yml`)**: Runs repository guardrails, TypeScript typechecks, production builds, unit tests across all 5 active packages, and STEP/org-contract smoke checks on every push and pull request to `main`.
- **Security (`.github/workflows/security.yml`)**: Weekly and PR CodeQL analysis (`javascript-typescript` & `python`), dependency license/vulnerability review, and public hygiene guardrails.
There is no release trigger. Source CI tests a disposable local archive. Distribution requires separate approval.
- **Dependabot (`.github/dependabot.yml`)**: Weekly automated dependency updates for GitHub Actions and all npm subpackages.

---

## License

Released under the [MIT License](LICENSE). (`nocobase-plugins/plugin-auth-oidc` is licensed under Apache-2.0.)

## Default engineering modules

The plugin registers 60 collections and uses logged-in API actions with
per-module role checks. The client exposes embeddable components through
NocoBase. A page schema supplies component properties. No page or external
notification endpoint is provisioned. The standalone defect board requires
its own service and stays outside this registration.

The default configuration uses synthetic examples, empty measurement
templates and FERT for finished goods. PostgreSQL is required for the
engineering catalog. Tests use an embedded PostgreSQL instance for the
temperature query, an in-memory host adapter for CJS plugin actions and a
local AMD loader for the actual client bundle. They do not install a host.

This is a source candidate. Previous release bundles remain in release history.
The source tree excludes generated workbench distributions. Build from source in a disposable checkout.
The build clears dist and module-build before compiling. A new release
requires a version change and new release artifacts.

Run this from a clean checkout with Node 22, npm 10 and Python 3.12.

```sh
npm ci --ignore-scripts --no-audit --no-fund
for dir in nocobase-plugins/plugin-rd-workbench nocobase-plugins/plugin-auth-oidc nocobase-scripts cad-tools/cad-agent; do
  npm --prefix "$dir" ci --legacy-peer-deps --no-audit --no-fund
done
npm run check:guardrails
npm run check:all
```

Each pull request targeting main and each push to main runs these checks on
standard hosted runners. The tests use local fixtures. No organization
configuration, live service or deployment credential is required.

## Reproducible samples and notices

The STEP examples contain rectangular prisms generated from integer coordinates.
Run `node scripts/fixtures.mjs --write` inside the R&D plugin to regenerate all three.
Every build checks exact bytes. The viewer integration tests verify parsing and part names.
See `dist/THIRD_PARTY_NOTICES.md` after building for locked dependency provenance,
and license texts. Native CAD binaries and loader are excluded from packages. Supply separately reviewed assets at the host path for interactive CAD viewing.
No historical asset or tag should be replaced. Reproduce failures locally since
CI scans command output and suppresses raw logs.

## Engineering examples

The default plugin mounts project lifecycle, part selection, quality, launch,
intelligence, and recommendation actions. The sample process is generated from
small independent rules in the server IPD module. It has no production approval
authority. External connectors are disabled in default registrations. Callback,
role administration and notification delivery are excluded. The shell search
adapter attaches only when a compatible host registry exists.

Use Node 22, Python 3 and the checked-in locks. The R&D tests use an embedded
database and local fixtures. The root guardrail suite uses Vitest from the
R&D package. Use npm run check:all after installing dependencies in each package.

### Quality contracts

The plugin's quality/readonly.mjs exports a conservative route policy for
read-only QA contexts. The caller supplies the context, approved origin and
session checks. The policy rejects unknown API paths. It does not grant access.
Run `node quality/generate.mjs` inside the plugin to reproduce the example
coverage matrix. Its scenarios are synthetic validation inputs, not live results.
The browser CAD runtime must be supplied separately after review. Native assets
are excluded from this source snapshot and its local smoke packages.

See the [CAD parser source and license inventory](licenses/occt/README.md).
