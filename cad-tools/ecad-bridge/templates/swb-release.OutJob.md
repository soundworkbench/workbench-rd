# Altium Designer 标准发布 Output Job（OutJob）配置指南

本指南定义SoundWorkbench PCBA 在 **Altium Designer** 中的标准交付输出目录结构，确保一键发布脚本 [swb_ecad_publish.py](../swb_ecad_publish.py) 与 DelphiScript 钩子 [AltiumPublish.pas](../hooks/AltiumPublish.pas) 零配置自动识别全部制造与受控文档。

---

## 1. 标准输出目录结构

在工程 `.OutJob` 中将输出容器统一指向工程根目录下的 `Project Outputs for <ProjectName>\Release\`：

```text
Project Outputs for DemoDevice-X1_MainBoard\
└── Release\
    ├── BOM\
    │   └── DemoDevice-X1_MainBoard_BOM.csv         # 必填：标准化 BOM（含 IPN / Designator / Quantity / MPN）
    ├── Gerber\
    │   ├── *.GTL / *.GBL / *.GTS / *.GBS     # 必填：Gerber RS-274X 或 Gerber X2
    │   ├── *.GTO / *.GBO / *.GKO / *.TXT     # 必填：阻焊 / 丝印 / 边框 / NC Drill 钻孔
    │   └── (可选) ODB++ 压缩包
    ├── PickPlace\
    │   └── DemoDevice-X1_MainBoard_CPL.csv         # 推荐：SMT 贴片坐标文件（单位 mm）
    └── PDF\
        └── DemoDevice-X1_MainBoard_Schematic.pdf   # 推荐：全册原理图受控 PDF
```

---

## 2. OutJob 五类输出项规范

### ① Bill of Materials（BOM CSV）
- **Output Type**: `Report Outputs -> Bill of Materials`
- **File Format**: `CSV (Comma Delimited) (*.csv)`，编码必须为 **UTF-8**。
- **Group By**: `IPN`（或 `SAP_Code`）+ `Comment` + `Footprint`。
- **必须勾选列**（顺序不限，发布脚本自动归一化列名）：
  - `Designator`（位号，逗号分隔，如 `R1, R2, R5`）
  - `Quantity`（数量）
  - `IPN`（或 `SAP_Code`，来源于 `swb-altium.DbLib` 的 `ipn` 字段）
  - `MPN`（制造商料号）
  - `Manufacturer`（制造商）
  - `Comment`（规格值）
  - `Footprint`（PCB 封装）
  - `Description`（物料名称）
- **DNP 处理**：不贴片（Not Fitted）器件建议在 BOM 中单独标记 `Fitted = Not Fitted` 或 `DNP`，发布脚本会自动剔除 DNP 行并在报告中提示剔除数量。

### ② Gerber Files / ODB++ + NC Drill
- **Gerber Setup**: 推荐 **Gerber X2**（或 RS-274X，格式 `2:5`，单位 `Metric (mm)`）。
- **Layers**: 包含全部信号层、电源/地平面层、顶底层丝印/阻焊/钢网层（Paste）、Mechanical 边框层。
- **NC Drill**: 同样使用 `Metric (mm)`, `2:5`，与 Gerber 输出到同一 `Release\Gerber\` 目录。
- **ODB++**（复杂多层高速板推荐）：可额外输出至 `Release\Gerber\`，发布脚本会一并打入确定性制造包并记录 SHA-256。

### ③ Pick and Place（CPL 坐标文件）
- **Output Type**: `Assembly Outputs -> Generates pick and place files`
- **Format**: `CSV`，**Units**: `Metric (mm)`。
- **必需列**: `Designator`, `Layer`, `Footprint`, `Center-X(mm)`, `Center-Y(mm)`, `Rotation`。

### ④ Schematic Prints（受控原理图 PDF）
- **Output Container**: `PDF`（Folder Structure -> `Release\PDF\`）。
- 勾选 **Include Component Parameters** 与 **Bookmarks**，方便 PLM 电子仓在线预览检索位号。

### ⑤ Project Parameters（供 AltiumPublish.pas 自动读取）
在 Altium 工程属性（`Project Options -> Parameters`）中预先维护以下两个参数：
- `SAP_Code`: 父件 PCBA SAP 料号（例如 `101-PCBA-2730`）
- `Revision`: 目标发布版本（例如 `B.2`）

---

## 3. 执行一键发布

1. 运行 OutJob 生成 `Release\` 下全部制造文件。
2. 在 Altium 中运行脚本 `DXP -> Run Script -> AltiumPublish.pas -> soundworkbenchPublishToPlm`（或直接在命令行执行）：
   ```powershell
   python C:\SoundWorkbench\cad-tools\ecad-bridge\swb_ecad_publish.py `
     --sap-code 101-PCBA-2730 `
     --tool altium `
     --version B.2 `
     --bom "Release\BOM\DemoDevice-X1_MainBoard_BOM.csv" `
     --gerber-dir "Release\Gerber" `
     --cpl "Release\PickPlace\DemoDevice-X1_MainBoard_CPL.csv" `
     --pdf "Release\PDF\DemoDevice-X1_MainBoard_Schematic.pdf"
   ```
3. 脚本自动完成：BOM 强校验 → SAP 全库对账与差异红线汇总 → 确定性制造 ZIP + SHA-256 清单打包 → 幂等上传至 PLM 受控电子仓。
