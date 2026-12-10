# AGENTS.md — SoundWorkbench RD Engineering Guidelines

This file defines the engineering invariants for human contributors and AI agents working in `soundworkbench/workbench-rd`. Read this before making changes.

---

## 1. Architecture & Package Boundaries

- `nocobase-plugins/plugin-rd-workbench/` — Native NocoBase 2.2.57 plugin (`@soundworkbench/plugin-rd-workbench`): 18 `rd_*` collections, `/api/rdWorkbench:*` endpoints, browser-native 3D STEP/IGES viewer, controlled CAD vault, and watermarked release packages.
- `nocobase-plugins/plugin-auth-oidc/` — Lightweight OIDC authentication plugin (`@soundworkbench/plugin-auth-oidc`): PKCE S256, native RS256 JWKS verification, fail-closed allowlist, and one-time HttpOnly ticket exchange.
- `nocobase-scripts/` — Idempotent REST API bootstrapper for Workbench 2.0 native-hybrid collections, themes, and pages.
- `cad-tools/` — Lightweight 4-CAD integration suite (`cad-agent/` for SolidWorks & UG/NX, `ecad-bridge/` for OrCAD CIS & Altium Designer).
- `org/default/organization.json` — Neutral default organization overlay using RFC 2606 `example.com` placeholders and synthetic demo SKUs.

## 2. Open-Core & UI Principles

1. **NocoBase Native First**: Prefer NocoBase native collections, blocks, filters, Kanban, Calendar, Gantt, workflows, and ACLs whenever possible.
2. **Permissive Open-Source Dependencies**: Only introduce MIT / Apache-2.0 / BSD compatible dependencies (avoid GPL/AGPL/SSPL).
3. **Scoped Custom Styling**: Keep custom React panel CSS strictly isolated under `.cry-rd-root`; confine Ant Design 5 to NocoBase host shell integration.
4. **Zero Organization Lock-In**: Never hardcode private company names, internal domains, private employee identities, or proprietary product SKUs in core source, tests, or seed data. Inject organization-specific settings via `RD_WORKBENCH_ORG_CONFIG` or environment variables.

## 3. Plugin Release Parity

Every release of `@soundworkbench/plugin-rd-workbench` must atomically satisfy:

1. Bump `nocobase-plugins/plugin-rd-workbench/package.json` `version`.
2. Rebuild `dist/server/` and `dist/client/` via `npm run build`.
3. Repack `nocobase-plugins/plugin-rd-workbench/dist-tar/soundworkbench-plugin-rd-workbench-<version>.tgz` so version and tarball match strictly.
4. Ensure static client bundles are served with cache-busting `?hash=` and `cache-control: no-cache` in production deployments.

## 4. Security, Zero-PII & Verification Invariants

- **Zero Secrets**: Never hardcode API tokens, passwords, private keys, or credentials. Inject secrets exclusively via environment variables or secret managers.
- **Zero PII**: Never commit real personal names, phone numbers, personal/corporate emails, or external personal user IDs in code, seed fixtures, tests, or docs; use role titles (`PDT经理`, `硬件工程师`, `结构工程师`, `测试负责人`) and RFC 2606 `example.com` addresses.
- **Fail-Closed Auth & SoD**: Keep `NOCOBASE_OIDC_ALLOWLIST` fail-closed (`403` when empty) and enforce Separation of Duties by authenticated `created_by_user_id`.
- **Mandatory Pre-PR Checks**:
  ```bash
  npm run check:guardrails
  npm run check:all
  npm --prefix cad-tools/cad-agent run typecheck && npm --prefix cad-tools/cad-agent test
  python3 -m unittest discover -s cad-tools/ecad-bridge/tests -v
  ```
