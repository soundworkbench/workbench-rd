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
└── .github/                   # Free GitHub Actions CI, CodeQL security scanning, Dependabot & automated releases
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
- **Release (`.github/workflows/release.yml`)**: Tagging `v*.*.*` verifies all suites, builds & packs plugin tarballs + CAD tools archives, generates `SHA256SUMS.txt`, and publishes a GitHub Release automatically.
- **Dependabot (`.github/dependabot.yml`)**: Weekly automated dependency updates for GitHub Actions and all npm subpackages.

---

## License

Released under the [MIT License](LICENSE). (`nocobase-plugins/plugin-auth-oidc` is licensed under Apache-2.0.)
