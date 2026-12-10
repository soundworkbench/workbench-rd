# SoundWorkbench 4-CAD / ECAD 轻量化集成套件 (`cad-tools/`)

本目录包含SoundWorkbench面向 **Cadence OrCAD CIS、Altium Designer、SolidWorks、UG (Siemens NX)** 四大研发设计工具的**零侵入、轻量化 PLM 集成套件**，直接对接线上 NocoBase PLM（默认地址 `https://workbench.example.com`）与 27,193+ SAP S/4HANA 物料主数据。

---

## 整体架构一览

```text
┌─────────────────────────────────────────────────────────────────────────────┐
│                   SoundWorkbench NocoBase PLM (Live REST + PG)                    │
│  • PostgreSQL 只读视图 public.v_plm_ecad_parts (plm_ecad_readonly 最小权限)   │
│  • REST API: plmParts / plmCadBridgeExport / plmCadBomImport                │
│              plmVaultFiles / plmVaultUpload / plmVaultDownload / plmCadLock │
└──────────────────┬───────────────────────────────────────┬──────────────────┘
                   │                                       │
     ┌─────────────▼────────────────┐        ┌─────────────▼──────────────────┐
     │ Part 1: ecad-bridge/         │        │ Part 2: swb-cad-agent/    │
     │  Cadence OrCAD CIS + Altium  │        │  SolidWorks + UG (NX) 桌面代理  │
     ├──────────────────────────────┤        ├────────────────────────────────┤
     │ 1. ODBC 直连只读库选型        │        │ 1. 本地受控工作区 + OS 0444 只读 │
     │    • v_plm_ecad_parts.sql    │        │    • pull → 0444 只读保护       │
     │    • soundworkbench-orcad-cis.dbc  │        │    • checkout → 行锁 + 0644 可写 │
     │    • swb-altium.DbLib   │        │    • checkin → 上传+解锁+0444   │
     │ 2. 一键校验与发布 CLI        │        │ 2. 无界面 BOM/STEP/PDF 提取器   │
     │    • swb_ecad_publish.py│        │    • Extract-SolidWorksBom.ps1 │
     │      (零 pip 依赖，纯标准库)  │        │    • Export-SolidWorksNeutral  │
     │    • orcad_publish.tcl Hook  │        │    • nx_extract_bom.py (NXOpen)│
     │    • AltiumPublish.pas Hook  │        │ 3. 127.0.0.1 轻量化浏览器面板   │
     └──────────────────────────────┘        └────────────────────────────────┘
```

### 安全与密钥零硬编码原则
- **严禁提交任何真实 Token 或数据库密码**：所有凭据统一从环境变量（`PLM_API_TOKEN`、`SW_DM_LICENSE_KEY`）或用户本机私有路径（`~/.soundworkbench/plm-credentials.json`、`~/.soundworkbench/cad-agent.json`、Windows ODBC DSN）读取。
- 环境变量模板见 [cad-tools/.env.example](./.env.example)。

---

## ① PostgreSQL ECAD 只读视图与最小权限角色部署（DBA 一次性操作）

在 NocoBase PLM PostgreSQL 数据库中执行幂等脚本 [ecad-bridge/sql/v_plm_ecad_parts.sql](./ecad-bridge/sql/v_plm_ecad_parts.sql)：

```bash
psql -h <pg-host> -U <dba-user> -d <nocobase-db> -f cad-tools/ecad-bridge/sql/v_plm_ecad_parts.sql
# 交互式设置只读角色密码（严禁写入脚本或 Git）
psql -h <pg-host> -U <dba-user> -d <nocobase-db> -c "\password plm_ecad_readonly"
```

视图 `public.v_plm_ecad_parts` 统一暴露 12 个标准 ECAD 字段：
`ipn`, `part_name`, `spec`, `product_type`, `category`, `reuse_tier`, `lifecycle`, `manufacturer`, `mpn`, `avl_summary`, `has_bom`, `updated_at`。

权限隔离保障：
- `plm_ecad_readonly` 仅授予 `public.v_plm_ecad_parts` 的 `SELECT` 权限；
- 对 `users`、`roles`、其他 NocoBase 表以及任何写操作均为 **零权限**，且强制开启 `default_transaction_read_only = on` 与 `statement_timeout = '10s'`。

---

## ② Cadence OrCAD CIS 与 Altium Designer 5 分钟直连选型配置

### Cadence OrCAD Capture CIS
1. 在 Windows 安装 **PostgreSQL Unicode(x64)** ODBC 驱动，创建系统 DSN `SWB_PLM_PG`（`SSL Mode=require`、`Read Only=1`、账号 `plm_ecad_readonly`）。
2. 按 [orcad-cis-setup.md](./ecad-bridge/templates/orcad-cis-setup.md) 与 [swb-orcad-cis.dbc.json](./ecad-bridge/templates/swb-orcad-cis.dbc.json) 绑定字段映射（`Part Number -> ipn`、`Part Status -> lifecycle`、`Preferred Tier -> reuse_tier`、`Manufacturer -> manufacturer`、`MPN -> mpn`）。
3. 将 [orcad_publish.tcl](./ecad-bridge/hooks/orcad_publish.tcl) 放入 `%CDSROOT%\tools\capture\tclscripts\capAutoLoad\` 获得菜单栏一键发布入口。

### Altium Designer DbLib
1. 复用同一个 Windows 64 位 ODBC DSN `SWB_PLM_PG`。
2. 在 Altium 中加载 [swb-altium.DbLib](./ecad-bridge/templates/swb-altium.DbLib)（已内置 `lifecycle <> '已停用'` 过滤及完整 12 字段参数映射）。
3. 参考 [swb-release.OutJob.md](./ecad-bridge/templates/swb-release.OutJob.md) 配置标准 Gerber / ODB++ / CPL / BOM / 原理图 PDF 输出，并通过 [AltiumPublish.pas](./ecad-bridge/hooks/AltiumPublish.pas) 一键调用发布器。

---

## ③ ECAD 一键校验、打包与受控发布

`swb_ecad_publish.py` 采用 **纯 Python 3 标准库**（Windows 研发电脑无需 `pip install` 任何第三方包）：

```bash
export PLM_BASE_URL="https://workbench.example.com"
export PLM_API_TOKEN="<您的 NocoBase 个人 API Key>"

python3 cad-tools/ecad-bridge/swb_ecad_publish.py \
  --sap-code 101-PCBA-2730 \
  --tool altium \
  --version B.2 \
  --bom ./Release/BOM/main_bom.csv \
  --gerber-dir ./Release/Gerber \
  --cpl ./Release/PickPlace/main_cpl.csv \
  --pdf ./Release/PDF/main_schematic.pdf
```

执行流程：
1. **BOM 归一化与强校验**：自动兼容 OrCAD / Altium 各类列名（`Designator/Reference`、`Quantity/Qty`、`IPN/SAP_Code/Part Number`、`MPN`、`Value/Comment`、`Footprint`），自动剔除 DNP 行，严格拦截缺失 IPN、缺失位号或重复位号，错误报告**精准定位到具体位号（RefDes）**。
2. **SAP 全库对账与红线差异**：调用 `POST /api/rdWorkbench:plmCadBomImport`，若发现未建档料号或 `已停用` 料号，立即在上传前阻断并指出违规位号。
3. **确定性制造包 + SHA-256 清单**：将 Gerber + CPL + BOM + `release-manifest.json` 打成字节级确定性的带日期标签 ZIP。
4. **幂等电子仓上传**：先查询 `GET /api/rdWorkbench:plmVaultFiles`，若相同 SHA-256 已存在则自动跳过重复上传，重试绝不产生垃圾副本；支持 `--dry-run` 预演模式和 `--json` 结构化输出。

---

## ④ SolidWorks / UG (NX) 轻量化桌面同步代理日常工作流

### 安装与构建
```bash
cd cad-tools/cad-agent
npm install --no-audit --no-fund
npm run build
```

### 配置环境变量（或写入 `~/.soundworkbench/cad-agent.json`）
```bash
export PLM_BASE_URL="https://workbench.example.com"
export PLM_API_TOKEN="<您的 NocoBase 个人 API Key>"
```

### 工程师日常 4 步受控闭环 (`pull → checkout → edit → checkin`)

```bash
# 1. 初始化本地受控工作区（不落盘任何密钥）
node dist/cli.js init --workspace ~/soundworkbench-cad-work --tool SolidWorks

# 2. 从 PLM 拉取受控图档（自动写入并施加 OS 级 0444 只读保护，防止未检出误改）
node dist/cli.js pull --workspace ~/soundworkbench-cad-work --sap 101-ASM-2730

# 3. 检出图档（申请远端 PLM FOR UPDATE 行锁；若他人已锁返回 409 且本地保持 0444 只读！）
node dist/cli.js checkout 101-ASM-2730 DemoDevice-X1_Housing.sldasm --workspace ~/soundworkbench-cad-work

# 4. 在 SolidWorks / UG 中正常编辑保存，完成后一键检入升版（自动上传原生图档 + 可选 STEP/PDF + BOM 对账 + 释放锁 + 恢复 0444 只读）
node dist/cli.js checkin 101-ASM-2730 DemoDevice-X1_Housing.sldasm \
  --workspace ~/soundworkbench-cad-work \
  --version B.2 \
  --step ./staging/DemoDevice-X1_Housing.step \
  --pdf ./staging/DemoDevice-X1_Housing.pdf \
  --bom ./staging/bom_manifest.json \
  --note "优化防爆壳体密封槽公差"

# 可选：同步 SolidWorks/UG 标准自定义属性字典
node dist/cli.js sync-props --workspace ~/soundworkbench-cad-work

# 可选：启动本机 127.0.0.1 SoundWorkbench 2.0 可视化桌面工作台
node dist/cli.js ui --workspace ~/soundworkbench-cad-work --port 47820
```

### Windows SolidWorks / UG 无界面提取器
- **SolidWorks 无界面装配体 BOM 提取**：[windows/Extract-SolidWorksBom.ps1](./swb-cad-agent/windows/Extract-SolidWorksBom.ps1)（调用 `SwDocumentMgr.dll`，许可密钥仅通过 `$env:SW_DM_LICENSE_KEY` 注入，无需启动 SolidWorks GUI）。
- **SolidWorks 中性件批量导出**：[windows/Export-SolidWorksNeutral.ps1](./swb-cad-agent/windows/Export-SolidWorksNeutral.ps1)（一键导出 AP214 `.step` 与 2D `.pdf`）。
- **UG (Siemens NX) 批处理提取**：[windows/nx_extract_bom.py](./swb-cad-agent/windows/nx_extract_bom.py)（兼容 `run_journal`，同时提取装配体 BOM JSON 并导出 STEP）。

---

## 本地自动化测试验证

```bash
# 1. ECAD 一键发布器测试（Python stdlib unittest + 本地 Mock PLM HTTP 服务）
python3 -m unittest discover -s cad-tools/ecad-bridge/tests -v

# 2. SolidWorks / UG 桌面代理类型检查与端到端测试（Vitest + 本地 Mock PLM HTTP 服务）
cd cad-tools/cad-agent
npm install --no-audit --no-fund
npm run typecheck
npm test
```
