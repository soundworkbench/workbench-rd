# 06 · PLM 工程变更、质量合规与 SAP 边界

This map covers the remaining three PLM module tabs inside `/rd-workbench/plm`: Engineering Change Management (`变更 ECR / ECN`), Quality & Compliance (`质量与合规` — DVT CAPA, RTM, Compliance Certs & AVL), and SAP Sync & System Boundary (`SAP 与系统边界`).

## Sub-features

- `plm-ecn-ecr`: switches between `ECN 变更执行` (`button[data-plm-subtab="ecn"]`) with status pills (`ALL`, `评审中`, `待推 SAP`, `已生效`) and `ECR 变更申请` (`button[data-plm-subtab="ecr"]`), opening detail/create drawers (`button#btnNewEcn`, `button#btnTopNewEcn`).
- `plm-quality-capa`: displays `DVT 质量与 CAPA` (`table[data-plm-table="quality"]`) with severity (`[aria-label="按严重等级筛选"]`) and status (`[aria-label="按闭环状态筛选"]`) filters plus one-click convert to ECR.
- `plm-rtm-certs-avl`: switches to `需求追踪 RTM` (`table[data-plm-table="rtm"]`) and `认证与二供 AVL` (`table[data-plm-table="certs"]` + `table[data-plm-table="avl-qual"]`).
- `plm-sap-boundary`: displays system boundaries, sync freshness health (`GET /api/rdWorkbench:plmSyncHealth`), SAP job queue, and Dry-Run precheck (`运行预检`).

## How to get to it (user POV)

- Inside `/rd-workbench/plm`, click:
  - `变更 ECR / ECN` (`button[role="tab"][data-plm-tab="ecn"]`)
  - `质量与合规` (`button[role="tab"][data-plm-tab="quality"]`)
  - `SAP 与系统边界` (`button[role="tab"][data-plm-tab="sap"]`)
- Jump directly from a TR readiness alert in `开发流程` or from a 3D markup converted into a DVT quality issue.

## Driving it with real-browser-shot

Preconditions:

- `node .agents/skills/verify-rd-workbench/scripts/doctor.mjs` exits `0`.
- Authenticated incognito session in `--actions-file`.

- **Drive Change Management (`变更 ECR / ECN`).** Click `button[role="tab"][data-plm-tab="ecn"]`, wait for `section[data-plm-panel="ecn"]`. Click `button[data-plm-ecn-status="评审中"]` (`waitMs: 400`), then reset to `ALL`. Switch to `button[data-plm-subtab="ecr"]` (`waitMs: 500`). Observable result: ECN list filters by status and topbar primary button switches from `发起工程变更` to `发起 ECR` when `ecr` sub-tab is active.
- **Drive Quality, RTM & Compliance (`质量与合规`).** Click `button[role="tab"][data-plm-tab="quality"]`, wait for `section[data-plm-panel="quality"]` and `table[data-plm-table="quality"]`. Switch through `button[data-plm-subtab="rtm"]` (`table[data-plm-table="rtm"]`) and `button[data-plm-subtab="certs"]` (`table[data-plm-table="certs"]` + `table[data-plm-table="avl-qual"]`). Observable result: all three sub-views render without empty-crash or horizontal overflow.
- **Drive SAP & System Boundary (`SAP 与系统边界`).** Click `button[role="tab"][data-plm-tab="sap"]`, wait `800ms`. Observable result: sync health freshness cards (Meegle / SAP Parts / SAP BOM / Planning / Vault), 4-system boundary table, and SAP job history render; topbar primary button reads `运行预检`.
- **Capture proof.** Shoot `/tmp/verify-rd-workbench-proof/06-plm-ecn.png`, `/tmp/verify-rd-workbench-proof/06-plm-quality.png`, and `/tmp/verify-rd-workbench-proof/06-plm-sap.png`. Confirm `headed: true`, `horizontalOverflowPx: 0`, `consoleErrors: []`, and `pageErrors: []`.

## Gotchas

- ECN/ECR/PartRequest approval enforces Separation of Duties (SoD) via `created_by_user_id`; in production `all_company` mode, approving your own test record returns `403` by design.
- Clicking `运行预检` (`dry_run`) writes an audit entry into `rd_plm_sap_jobs` (even though it does not push to SAP ERP); treat it as a light write action and avoid clicking `push_sap` on production ECNs.
- Clicking `button[data-plm-avl-approve]` atomically mutates `rd_plm_parts.avl_json`; never click it on live production parts during read-only verification.
