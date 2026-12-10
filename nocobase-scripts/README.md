# SoundWorkbench 研发工作台 2.0（NocoBase 2.2.57 原生混合）初始化脚本

面向 **NocoBase 2.2.57** 的零破坏、幂等 REST API 初始化工具，用于在现有生产实例（默认 `https://workbench.example.com`）中构建 **`研发工作台 2.0（原生混合）`** 菜单体系、10 张核心业务表 UI 元数据、SoundWorkbench 2.0 浅/深色主题与角色路由授权。

## 安全与零破坏铁律

1. **绝不触碰已有物理表与生产数据**：
   - 生产库 `nocobase-pg16` 已存有 27,193 条真实 SAP 物料（`rd_plm_parts`）、5,754 份 BOM 头、25,022 条 BOM 行、83 个研发项目（`rd_projects`）与 2,350 条流程节点。
   - 所有元数据同步均通过主数据源 `/api/collections:create` 显式携带 `from: 'db2cm'` 与 `autoCreate: false`，并通过 `/api/collections/<name>/fields:list` 校验后仅补充缺失字段元数据；HTTP 客户端层硬性拦截一切 `collections:destroy` / `fields:destroy` 调用（即使传入 `--reset` 也绝不删除任何表或字段）。
2. **绝不覆盖线上人工可视化编辑**：
   - 默认模式严格幂等：所有主题按名称（`SoundWorkbench 2.0 Light` / `SoundWorkbench 2.0 Dark`）、所有菜单/页面/区块按确定性 `swb-rd-v2-*` `schemaUid` 匹配；已存在即跳过。
   - 仅当显式传入 `--reset` 时，才重建本脚本自有的 `SoundWorkbench 2.0` 主题与 `swb-rd-v2-*` 路由/Schema，完全不影响旧版 `/rd-workbench` 或其他用户自建页面。
3. **零明文凭证**：
   - 绝不在代码、文档或日志中写入 Token；`NOCOBASE_TOKEN` 必须通过 1Password / 宿主机 `0600` 环境文件或临时环境变量注入。

---

## 目录结构

| 文件 | 职责 |
|---|---|
| `src/collection-metadata.ts` | 10 张核心业务表的完整中文 UI 元数据与枚举色标（与 `plugin-rd-workbench` 服务端表定义 1:1 对齐） |
| `src/theme-config.ts` | `SoundWorkbench 2.0 Light`（`#170057`）与 `SoundWorkbench 2.0 Dark`（`#c4b5fd`）Ant Design v5 主题 Token |
| `src/page-schemas.ts` | 顶层分组「研发工作台 2.0（原生混合）」下 7 个原生混合页面 Schema（含定制 React 区块、原生 Table / Kanban / Calendar / Gantt / ECharts） |
| `src/nocobase-client.ts` | 带重试、只读保护（`--dry-run` / `--verify-only` 零写请求）与防破坏拦截的 NocoBase 2.2.57 REST 客户端 |
| `src/bootstrap.ts` | 幂等编排器与 CLI 入口 |

---

## 覆盖的 7 个原生混合页面

| 菜单 | 标识 (`key`) | 页签与核心区块 |
|---|---|---|
| **研发项目** | `rd-v2-projects` | 1. 发布路线图（`RdRoadmapBlock`）<br>2. 项目清单与统计（ECharts IPD 阶段分布 + 原生 `rd_projects` 表格/筛选/导出/详情抽屉）<br>3. 原生甘特图（对比）（`GanttBlockProvider` on `rd_projects`: `pvt_date` → `planned_release_date`） |
| **开发流程** | `rd-v2-flow` | 定制 `RdFlowBlock`（IPD 泳道矩阵 + L3 展开 + TR 5 项齐套核验） |
| **架构规划** | `rd-v2-planning` | 定制 `RdPlanningBlock`（细腰架构 / 产品树 / 技术树） |
| **PLM 物料与 BOM** | `rd-v2-plm-bom` | 1. 多级 EBOM 与红线对比（`RdPlmBlock`）<br>2. 2.7 万物料主数据表（原生 `rd_plm_parts` 表格，支持 `9001/9006/9003/9004` 筛选、列选择、Excel 导出与详情抽屉） |
| **PLM 变更管理** | `rd-v2-plm-change` | 1. ECN 变更看板（原生 `Kanban` 按 `status` 分组 + `rd_plm_ecns` 表格）<br>2. ECR 变更申请（原生 `rd_plm_ecrs` 表格与详情抽屉） |
| **PLM 质量与合规** | `rd-v2-plm-quality` | 1. DVT 质量缺陷看板（ECharts 严重等级分布 + 原生 `Kanban` 按 `status` 分组）<br>2. 防爆安规认证日历（原生 `Calendar` 按 `expires_at` + 清单表）<br>3. 需求追踪 RTM & 二供 AVL（原生 `rd_plm_requirements` 表格） |
| **PLM 图档与 SAP** | `rd-v2-plm-vault-sap` | 1. 受控电子仓（`rd_plm_files`）<br>2. 供应商外发包（`rd_plm_release_packages`）<br>3. SAP 同步与预检队列（`rd_plm_sap_jobs`） |

> 提示：在「研发项目 → 原生甘特图（对比）」中，默认以 `pvt_date`（PVT 试产日）作为开始字段、`planned_release_date`（计划发布日）作为结束字段；如需改为以 `createdAt` 作为起点，可直接在 NocoBase UI 配置器中调整，后续重复运行本脚本不会覆盖线上修改。

---

## 小满生产执行手册（零明文操作）

### 1. 本地依赖与离线测试校验

```bash
cd nocobase-scripts
npm install --no-audit --no-fund
npm run typecheck
npm test
```

### 2. 注入临时环境变量（绝不写入仓库或 shell 历史）

从 1Password 或宿主机 `0600` 环境文件加载 NocoBase 管理员 Bearer Token：

```bash
set +o history
export NOCOBASE_BASE_URL="https://workbench.example.com"
export NOCOBASE_TOKEN="<从 1Password 注入管理员 Bearer Token>"
set -o history
```

### 3. 先执行只读核验与演练（0 写请求）

```bash
# 只读核验当前实例中 10 张表元数据、2 套主题、7 个页面的就绪状态
npm run verify

# 演练模式：输出计划新建/跳过清单，保证 0 次 POST/PUT/PATCH/DELETE
npm run dry-run
```

### 4. 分阶段或一键幂等执行

推荐首次上线按阶段执行，便于逐步确认效果：

```bash
# 阶段 1：安全补充 10 张核心表 UI 元数据（autoCreate=false，绝不改表）
npm run bootstrap -- --only metadata

# 阶段 2：写入 SoundWorkbench 2.0 Light & Dark 主题
npm run bootstrap -- --only theme

# 阶段 3：创建「研发工作台 2.0（原生混合）」7 个页面与 Schema，并授权给 rd_builder,root
npm run bootstrap -- --only routes --role rd_builder,root
```

或一键全量幂等执行（支持 `--json` 输出结构化报告）：

```bash
npm run bootstrap -- --role rd_builder,root
```

### 5. 二次幂等复验与清理临时变量

```bash
# 第二次运行应全部为「跳过」，新建=0
npm run bootstrap -- --role rd_builder,root

# 只读核验退出码为 0 且 缺失=0
npm run verify -- --json

# 执行完毕立即清除当前终端 Token
unset NOCOBASE_TOKEN
```

### 6. 仅重置工作台 2.0 UI（可选，绝不影响数据表与旧路由）

若需要丢弃对「研发工作台 2.0（原生混合）」的线上试验性调整并按最新脚本重建：

```bash
# 先 dry-run 确认影响范围
npm run bootstrap -- --reset --dry-run

# 确认无误后仅重建工作台 2.0 主题与 swb-rd-v2-* 路由/Schema
npm run bootstrap -- --reset --role rd_builder,root
```
