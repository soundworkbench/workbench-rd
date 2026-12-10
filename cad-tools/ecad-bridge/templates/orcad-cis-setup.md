# Cadence OrCAD Capture CIS — 5 分钟直连 PLM 物料库配置指南

本指南用于将硬件工程师本地的 **Cadence OrCAD Capture CIS（17.2 / 17.4 / 22.1 / 23.1）** 通过 PostgreSQL 只读 ODBC 视图 `public.v_plm_ecad_parts` 直连SoundWorkbench PLM（27,193+ SAP 物料主数据），实现原理图选型时实时可见 **SAP 料号（IPN）、生命周期状态、CBB/优选等级、AVL 厂商与 MPN**。

---

## 前置条件

1. DBA 已在 NocoBase PLM PostgreSQL 数据库执行 [v_plm_ecad_parts.sql](../sql/v_plm_ecad_parts.sql)，并向研发部门下发只读账号 `plm_ecad_readonly` 的口令（该账号仅拥有 `v_plm_ecad_parts` 的 `SELECT` 权限，零写权限、零用户表访问权限）。
2. 工程师 Windows 工作站已安装 **psqlODBC x64（PostgreSQL Unicode(x64)）** 驱动（建议 16.00+ 版本）。

---

## 步骤 1：创建 Windows 64 位 ODBC 系统数据源（2 分钟）

1. 打开 **ODBC Data Sources (64-bit)**（`odbcad32.exe`）。
2. 切换到 **System DSN（系统 DSN）**（或 User DSN）→ 点击 **Add...** → 选择 **PostgreSQL Unicode(x64)**。
3. 按下表填写连接信息：
   - **Data Source**: `SWB_PLM_PG`
   - **Description**: `SoundWorkbench PLM Read-Only ECAD View`
   - **Database**: `<由 IT 提供的数据库名，如 nocobase>`
   - **Server**: `<由 IT 提供的只读库地址>`
   - **Port**: `5432`
   - **SSL Mode**: `require`
   - **User Name**: `plm_ecad_readonly`
   - **Password**: `<个人在本地填写，切勿写入任何代码仓或脚本>`
4. 点击 **Datasource** 高级选项：
   - 勾选 **Read Only**
   - 勾选 **Use Declare/Fetch**（确保 27,000+ 行分页流畅）
5. 点击 **Test**，确认提示 `Connection successful` 后保存。

---

## 步骤 2：在 OrCAD Capture CIS 中绑定 DBC 字段映射（2 分钟）

参照 [swb-orcad-cis.dbc.json](./swb-orcad-cis.dbc.json) 完成 CIS Configuration向导（`Options -> CIS Configuration -> New...`）：

1. 选择数据源 `SWB_PLM_PG`。
2. 仅勾选视图表 **`public.v_plm_ecad_parts`**。
3. 配置核心字段映射（确保勾中 **Transfer to Design**）：

| OrCAD CIS 属性名 | 数据库视图列名 (`v_plm_ecad_parts`) | 类型 | Transfer to Design | 说明 |
|---|---|---|---|---|
| `Part Number` | `ipn` | **Part Number (Key)** | 是 | SAP 内部唯一料号 |
| `Part Type` | `category` | **Part Type** | 是 | 器件分类目录 |
| `Value` | `spec` | **Value** | 是（显示） | 规格参数 |
| `Description` | `part_name` | Normal | 是 | SAP 物料名称 |
| `Part Status` | `lifecycle` | Normal | 是 | `WIP` / `变更中` / `已发布` / `已停用` |
| `Preferred Tier` | `reuse_tier` | Normal | 是 | `CBB 复用` / `优选标准件` / `专用件` |
| `Manufacturer` | `manufacturer` | Normal | 是 | 主选 AVL 制造商 |
| `MPN` | `mpn` | Normal | 是 | 制造商料号 |
| `AVL Summary` | `avl_summary` | Normal | 否 | 选型面板预览二供 AVL |

4. 将生成的 `.DBC` 文件保存到本机受控路径（例如 `C:\SoundWorkbench\ECAD\soundworkbench-plm.dbc`），切勿提交含 DSN 凭据的本地缓存文件。

---

## 步骤 3：配置一键发布菜单 Hook（1 分钟）

1. 将 [orcad_publish.tcl](../hooks/orcad_publish.tcl) 复制到 Capture 自动加载目录：
   ```text
   %CDSROOT%\tools\capture\tclscripts\capAutoLoad\orcad_publish.tcl
   ```
2. 设置用户环境变量（仅本机生效）：
   ```powershell
   [Environment]::SetEnvironmentVariable("PLM_BASE_URL", "https://workbench.example.com", "User")
   [Environment]::SetEnvironmentVariable("PLM_API_TOKEN", "<您的 NocoBase 个人 API Key>", "User")
   [Environment]::SetEnvironmentVariable("SWB_ECAD_PUBLISHER", "C:\SoundWorkbench\cad-tools\ecad-bridge\swb_ecad_publish.py", "User")
   ```
3. 重启 OrCAD Capture，顶部菜单将出现 **`SoundWorkbench PLM -> 一键校验并发布到 PLM`**。

---

## 日常选型与 Part Manager 校验规范

- 放置器件时按 **`Z`** 打开 CIS Explorer，优先选择 `Preferred Tier = CBB 复用` 或 `优选标准件` 且 `Part Status = 已发布` 的器件。
- 出 BOM 前在 **Part Manager** 中执行 **Update All Part Status**，若存在 `已停用` 或红色失配器件，必须替换后再运行一键发布脚本。
- 若实在无合适物料，请先在 NocoBase PLM 工作台提交「**新料查重申请**」，审核获得预编码后再选型。
