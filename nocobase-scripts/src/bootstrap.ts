import { fileURLToPath } from 'node:url';
import {
  buildSafeCollectionCreatePayload,
  buildSafeFieldCreatePayload,
  WORKBENCH_COLLECTION_METADATA,
} from './collection-metadata.js';
import { NocoBaseRestClient } from './nocobase-client.js';
import {
  buildRootGridSchema,
  buildRootPageSchema,
  WORKBENCH_V2_GROUP_TITLE,
  WORKBENCH_V2_GROUP_UID,
  WORKBENCH_V2_MENU_GROUP,
  WORKBENCH_V2_UID_PREFIX,
} from './page-schemas.js';
import { buildThemeCreatePayload, WORKBENCH_LIGHT_THEME, WORKBENCH_THEMES } from './theme-config.js';
import type {
  BootstrapCliOptions,
  BootstrapScope,
  BootstrapStepLog,
  BootstrapSummary,
  DesktopRouteRecord,
  NocoBaseUiSchemaNode,
  StepOutcome,
} from './types.js';

export const DEFAULT_NOCOBASE_BASE_URL = 'https://workbench.example.com';
export const DEFAULT_ROLES = ['rd_builder', 'root'] as const;
const ALL_SCOPES: readonly BootstrapScope[] = ['metadata', 'theme', 'routes'];

function parseScopeList(raw: string): BootstrapScope[] {
  const parts = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const valid = new Set<BootstrapScope>();
  for (const part of parts) {
    if (part === 'metadata' || part === 'theme' || part === 'routes') {
      valid.add(part);
    } else {
      throw new Error(`Invalid --only scope "${part}". Allowed values: metadata, theme, routes`);
    }
  }
  if (valid.size === 0) {
    throw new Error('--only requires at least one of: metadata, theme, routes');
  }
  return Array.from(valid);
}

function parseRoleList(raw: string): string[] {
  const roles = raw
    .split(',')
    .map((r) => r.trim())
    .filter(Boolean);
  if (roles.length === 0) {
    throw new Error('--role requires at least one role name (e.g. rd_builder,root)');
  }
  return Array.from(new Set(roles));
}

export function parseCliArgs(
  argv: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): { help: boolean; options: BootstrapCliOptions } {
  let dryRun = false;
  let verifyOnly = false;
  let reset = false;
  let json = false;
  let help = false;
  let only: BootstrapScope[] = [...ALL_SCOPES];
  let roles: string[] = [...DEFAULT_ROLES];

  const collectedScopes: BootstrapScope[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--verify-only') {
      verifyOnly = true;
    } else if (arg === '--reset') {
      reset = true;
    } else if (arg === '--json') {
      json = true;
    } else if (arg === '--only') {
      const next = argv[++i];
      if (!next) throw new Error('Missing value for --only');
      collectedScopes.push(...parseScopeList(next));
    } else if (arg.startsWith('--only=')) {
      collectedScopes.push(...parseScopeList(arg.slice('--only='.length)));
    } else if (arg === '--role' || arg === '--roles') {
      const next = argv[++i];
      if (!next) throw new Error(`Missing value for ${arg}`);
      roles = parseRoleList(next);
    } else if (arg.startsWith('--role=')) {
      roles = parseRoleList(arg.slice('--role='.length));
    } else if (arg.startsWith('--roles=')) {
      roles = parseRoleList(arg.slice('--roles='.length));
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  if (collectedScopes.length > 0) {
    only = Array.from(new Set(collectedScopes));
  }

  const baseUrl = (env.NOCOBASE_BASE_URL ?? DEFAULT_NOCOBASE_BASE_URL).trim();
  const token = (env.NOCOBASE_TOKEN ?? '').trim();

  return {
    help,
    options: {
      baseUrl,
      token,
      dryRun,
      verifyOnly,
      reset,
      only,
      roles,
      json,
    },
  };
}

export function formatCliHelp(): string {
  return [
    'SoundWorkbench 研发工作台 2.0（NocoBase 2.2.57 原生混合）幂等初始化工具',
    '',
    '用法:',
    '  NOCOBASE_TOKEN=<BearerToken> npm run bootstrap -- [选项]',
    '',
    '环境变量（绝不硬编码密钥）:',
    `  NOCOBASE_BASE_URL   NocoBase 服务地址（默认：${DEFAULT_NOCOBASE_BASE_URL}）`,
    '  NOCOBASE_TOKEN      管理员 Bearer Token（必填，由 1Password / 环境变量注入）',
    '',
    '选项:',
    '  --dry-run                演练模式：只读探测（0 写请求），输出计划新建/跳过清单',
    '  --verify-only            只读核验：检查 10 张业务表元数据、主题与 7 个原生页面是否就绪',
    '  --only <scopes>          仅执行指定阶段：metadata | theme | routes（支持逗号分隔）',
    '  --role <roles>           授权可见路由的角色列表（默认：rd_builder,root）',
    '  --reset                  仅重建工作台 2.0 自有主题与 swb-rd-v2-* 路由/Schema（绝不删除数据表！）',
    '  --json                   以结构化 JSON 输出完整执行报告',
    '  -h, --help               显示帮助说明',
  ].join('\n');
}

function recordStep(
  steps: BootstrapStepLog[],
  phase: BootstrapStepLog['phase'],
  target: string,
  outcome: StepOutcome,
  detail: string,
): void {
  steps.push({ phase, target, outcome, detail });
}

function summarizeSteps(
  options: BootstrapCliOptions,
  steps: BootstrapStepLog[],
): BootstrapSummary {
  const counts = {
    created: 0,
    skipped: 0,
    resetRecreated: 0,
    plannedCreate: 0,
    verified: 0,
    missing: 0,
    warnings: 0,
  };

  for (const step of steps) {
    switch (step.outcome) {
      case 'created':
        counts.created += 1;
        break;
      case 'skipped':
        counts.skipped += 1;
        break;
      case 'reset_recreated':
        counts.resetRecreated += 1;
        break;
      case 'planned_create':
        counts.plannedCreate += 1;
        break;
      case 'verified':
        counts.verified += 1;
        break;
      case 'missing':
        counts.missing += 1;
        break;
      case 'warning':
        counts.warnings += 1;
        break;
    }
  }

  const mode: BootstrapSummary['mode'] = options.verifyOnly
    ? 'verify-only'
    : options.dryRun
      ? 'dry-run'
      : 'apply';

  return {
    ok: options.verifyOnly ? counts.missing === 0 : true,
    mode,
    reset: options.reset,
    baseUrl: options.baseUrl,
    only: options.only,
    roles: options.roles,
    counts,
    steps,
  };
}

function isOwnedWorkbenchRoute(route: DesktopRouteRecord): boolean {
  if (typeof route.schemaUid === 'string' && route.schemaUid.startsWith(WORKBENCH_V2_UID_PREFIX)) {
    return true;
  }
  if (
    typeof route.menuSchemaUid === 'string' &&
    route.menuSchemaUid.startsWith(WORKBENCH_V2_UID_PREFIX)
  ) {
    return true;
  }
  if (route.type === 'group' && route.title === WORKBENCH_V2_GROUP_TITLE) {
    return true;
  }
  return false;
}

async function syncCollectionMetadataPhase(
  client: NocoBaseRestClient,
  options: BootstrapCliOptions,
  steps: BootstrapStepLog[],
): Promise<void> {
  const existingCollections = await client.listCollections();
  const byName = new Map(existingCollections.map((c) => [c.name, c]));

  for (const colDef of WORKBENCH_COLLECTION_METADATA) {
    const existing = byName.get(colDef.name);

    if (!existing) {
      if (options.verifyOnly) {
        recordStep(
          steps,
          'metadata',
          colDef.name,
          'missing',
          `数据表 ${colDef.name}（${colDef.title}）尚未注册到 UI Collection Manager 元数据`,
        );
        continue;
      }
      if (options.dryRun) {
        recordStep(
          steps,
          'metadata',
          colDef.name,
          'planned_create',
          `[演练] 将以 from=db2cm, autoCreate=false 安全注册 ${colDef.name}（${colDef.title}，${colDef.fields.length} 个字段）`,
        );
        continue;
      }

      await client.createCollectionMetadata(buildSafeCollectionCreatePayload(colDef));
      recordStep(
        steps,
        'metadata',
        colDef.name,
        'created',
        `已以 from=db2cm, autoCreate=false 安全注册 ${colDef.name}（${colDef.title}，${colDef.fields.length} 个字段，零物理表变更）`,
      );
      continue;
    }

    const listedFields = await client.listCollectionFields(colDef.name);
    const knownFields = listedFields.length > 0 ? listedFields : (existing.fields ?? []);
    const existingFieldNames = new Set(knownFields.map((f) => f.name));
    const missingFields = colDef.fields.filter((f) => !existingFieldNames.has(f.name));

    if (missingFields.length === 0) {
      recordStep(
        steps,
        'metadata',
        colDef.name,
        options.verifyOnly ? 'verified' : 'skipped',
        `已存在且 ${colDef.fields.length} 个字段元数据完整，跳过（保留现有 UI 配置）`,
      );
      continue;
    }

    if (options.verifyOnly) {
      recordStep(
        steps,
        'metadata',
        colDef.name,
        'missing',
        `数据表已存在，但缺失 ${missingFields.length} 个字段 UI 元数据：${missingFields.map((f) => f.name).join(', ')}`,
      );
      continue;
    }

    if (options.dryRun) {
      recordStep(
        steps,
        'metadata',
        colDef.name,
        'planned_create',
        `[演练] 数据表已存在，将为 ${colDef.name} 补充 ${missingFields.length} 个缺失字段元数据：${missingFields.map((f) => f.name).join(', ')}`,
      );
      continue;
    }

    for (const field of missingFields) {
      await client.createFieldMetadata(colDef.name, buildSafeFieldCreatePayload(field));
    }
    recordStep(
      steps,
      'metadata',
      colDef.name,
      'created',
      `数据表已存在，已以 autoCreate=false 补充 ${missingFields.length} 个缺失字段元数据：${missingFields.map((f) => f.name).join(', ')}`,
    );
  }
}

async function syncThemesPhase(
  client: NocoBaseRestClient,
  options: BootstrapCliOptions,
  steps: BootstrapStepLog[],
): Promise<void> {
  const existingThemes = await client.listThemes();
  let lightThemeId: number | string | undefined;

  for (const theme of WORKBENCH_THEMES) {
    const matched = existingThemes.find((t) => t.config?.name === theme.name);

    if (matched && !options.reset) {
      if (theme.name === WORKBENCH_LIGHT_THEME.name) {
        lightThemeId = matched.id;
      }
      recordStep(
        steps,
        'theme',
        theme.name,
        options.verifyOnly ? 'verified' : 'skipped',
        `主题「${theme.name}」已存在（id=${matched.id}），跳过以保留线上自定义配色`,
      );
      continue;
    }

    if (options.verifyOnly) {
      recordStep(steps, 'theme', theme.name, 'missing', `主题「${theme.name}」尚未创建`);
      continue;
    }

    if (options.dryRun) {
      if (matched && theme.name === WORKBENCH_LIGHT_THEME.name && !options.reset) {
        lightThemeId = matched.id;
      }
      recordStep(
        steps,
        'theme',
        theme.name,
        'planned_create',
        matched
          ? `[演练] --reset 将重建主题「${theme.name}」（原 id=${matched.id}）`
          : `[演练] 将创建主题「${theme.name}」（${theme.algorithm}）`,
      );
      continue;
    }

    if (matched && options.reset) {
      await client.destroyTheme(matched.id);
      const created = await client.createTheme(buildThemeCreatePayload(theme));
      if (theme.name === WORKBENCH_LIGHT_THEME.name && created?.id !== undefined) {
        lightThemeId = created.id;
      }
      recordStep(
        steps,
        'theme',
        theme.name,
        'reset_recreated',
        `已重建主题「${theme.name}」（新 id=${created?.id ?? 'ok'}）`,
      );
      continue;
    }

    const created = await client.createTheme(buildThemeCreatePayload(theme));
    if (theme.name === WORKBENCH_LIGHT_THEME.name && created?.id !== undefined) {
      lightThemeId = created.id;
    }
    recordStep(
      steps,
      'theme',
      theme.name,
      'created',
      `已创建主题「${theme.name}」（id=${created?.id ?? 'ok'}）`,
    );
  }

  // Activate SoundWorkbench 2.0 Light as default system theme via systemSettings:update (merging options safely)
  const defaultThemeTarget = 'systemSettings.options.themeId';
  const settings = await client.getSystemSettings();
  const currentThemeId = settings.options?.themeId;
  const dryRunReset = options.reset && options.dryRun && !options.verifyOnly;

  const numericLightThemeId =
    lightThemeId === undefined
      ? undefined
      : typeof lightThemeId === 'number'
        ? lightThemeId
        : Number.isFinite(Number(lightThemeId))
          ? Number(lightThemeId)
          : lightThemeId;

  const alreadyActive =
    !dryRunReset &&
    numericLightThemeId !== undefined &&
    currentThemeId !== undefined &&
    String(currentThemeId) === String(numericLightThemeId);

  if (alreadyActive) {
    recordStep(
      steps,
      'theme',
      defaultThemeTarget,
      options.verifyOnly ? 'verified' : 'skipped',
      `默认主题已激活为「${WORKBENCH_LIGHT_THEME.name}」（options.themeId=${numericLightThemeId}），跳过`,
    );
    return;
  }

  if (options.verifyOnly) {
    recordStep(
      steps,
      'theme',
      defaultThemeTarget,
      'missing',
      `系统默认主题尚未激活为「${WORKBENCH_LIGHT_THEME.name}」（当前 options.themeId=${currentThemeId ?? '未设置'}）`,
    );
    return;
  }

  if (options.dryRun) {
    recordStep(
      steps,
      'theme',
      defaultThemeTarget,
      'planned_create',
      dryRunReset
        ? `[演练] --reset 重建后将通过 systemSettings:update 激活默认主题「${WORKBENCH_LIGHT_THEME.name}」`
        : `[演练] 将通过 systemSettings:update 激活默认主题「${WORKBENCH_LIGHT_THEME.name}」（options.themeId=${numericLightThemeId ?? '待创建分配'}，合并保留其余系统配置）`,
    );
    return;
  }

  if (numericLightThemeId === undefined) {
    recordStep(
      steps,
      'theme',
      defaultThemeTarget,
      'warning',
      `未获取到「${WORKBENCH_LIGHT_THEME.name}」主题 ID，跳过默认主题激活`,
    );
    return;
  }

  const mergedOptions = {
    ...(settings.options ?? {}),
    themeId: numericLightThemeId,
  };
  await client.updateSystemSettings(settings.id, { options: mergedOptions });
  recordStep(
    steps,
    'theme',
    defaultThemeTarget,
    options.reset ? 'reset_recreated' : 'created',
    `已激活「${WORKBENCH_LIGHT_THEME.name}」为系统默认主题（options.themeId=${numericLightThemeId}，已保留其余系统配置）`,
  );
}

interface EnsureGridRowsFlags {
  alreadyReset: boolean;
  dryRunReset: boolean;
  gridAlreadyInserted: boolean;
}

async function ensureGridRows(
  client: NocoBaseRestClient,
  options: BootstrapCliOptions,
  steps: BootstrapStepLog[],
  targetLabel: string,
  gridUid: string,
  rows: readonly NocoBaseUiSchemaNode[],
  flags: EnsureGridRowsFlags,
): Promise<void> {
  // Single-view pages (`enableTabs=false`) already created the empty Grid node (`gridUid`)
  // as part of `buildRootPageSchema` via `uiSchemas:insert`. Only insert child rows via
  // `insertAdjacent` so `gridUid` is NEVER inserted twice (avoiding Postgres PK collision).
  if (flags.gridAlreadyInserted) {
    for (const row of rows) {
      await client.insertAdjacentUiSchema(gridUid, row, 'beforeEnd');
    }
    recordStep(
      steps,
      'routes',
      gridUid,
      flags.alreadyReset ? 'reset_recreated' : 'created',
      `已写入「${targetLabel}」网格 Schema（${rows.length} 个区块行）`,
    );
    return;
  }

  if (flags.dryRunReset) {
    const existingGrid = await client.getUiSchema(gridUid);
    recordStep(
      steps,
      'routes',
      gridUid,
      'planned_create',
      existingGrid
        ? `[演练] --reset 将重建「${targetLabel}」网格 Schema（${gridUid}，${rows.length} 个区块行）`
        : `[演练] 将创建网格容器 ${gridUid} 并插入 ${rows.length} 个区块行（${targetLabel}）`,
    );
    return;
  }

  const existingGrid = flags.alreadyReset ? null : await client.getUiSchema(gridUid);

  if (!existingGrid) {
    if (options.verifyOnly) {
      recordStep(steps, 'routes', gridUid, 'missing', `页面网格 Schema「${targetLabel}」(${gridUid}) 缺失`);
      return;
    }
    if (options.dryRun) {
      recordStep(
        steps,
        'routes',
        gridUid,
        'planned_create',
        `[演练] 将创建网格容器 ${gridUid} 并插入 ${rows.length} 个区块行（${targetLabel}）`,
      );
      return;
    }

    await client.insertUiSchema(buildRootGridSchema(gridUid));
    for (const row of rows) {
      await client.insertAdjacentUiSchema(gridUid, row, 'beforeEnd');
    }
    recordStep(
      steps,
      'routes',
      gridUid,
      flags.alreadyReset ? 'reset_recreated' : 'created',
      `已写入「${targetLabel}」网格 Schema（${rows.length} 个区块行）`,
    );
    return;
  }

  // Non-reset idempotent mode: when a page/tab Grid already exists, preserve all online
  // NocoBase WYSIWYG customizations (including blocks intentionally removed or reordered by users).
  recordStep(
    steps,
    'routes',
    gridUid,
    options.verifyOnly ? 'verified' : 'skipped',
    `「${targetLabel}」网格 Schema（${gridUid}）已存在，跳过以保留线上可视化编辑`,
  );
}

async function syncRoutesAndSchemasPhase(
  client: NocoBaseRestClient,
  options: BootstrapCliOptions,
  steps: BootstrapStepLog[],
): Promise<void> {
  let existingRoutes = await client.listDesktopRoutes();
  const liveReset = options.reset && !options.dryRun && !options.verifyOnly;
  const dryRunReset = options.reset && options.dryRun && !options.verifyOnly;

  // Only when --reset is explicitly passed in apply mode, remove Workbench 2.0's own routes & UI schemas
  // (strictly limited to `swb-rd-v2-*` namespace; legacy `/rd-workbench` is untouched).
  if (liveReset) {
    const ownedRoutes = existingRoutes.filter(isOwnedWorkbenchRoute);
    if (ownedRoutes.length > 0) {
      // Delete children (tabs -> pages -> group) in reverse depth order
      const depthOrder: Record<string, number> = { tabs: 0, page: 1, group: 2 };
      const sorted = [...ownedRoutes].sort(
        (a, b) => (depthOrder[a.type ?? 'page'] ?? 1) - (depthOrder[b.type ?? 'page'] ?? 1),
      );
      for (const route of sorted) {
        if (route.schemaUid && route.schemaUid.startsWith(WORKBENCH_V2_UID_PREFIX)) {
          await client.removeUiSchema(route.schemaUid);
        }
        await client.destroyDesktopRoute(route.id);
      }
      // Also clean up standalone single-view grid UIDs in case the page shell didn't cascade
      for (const page of WORKBENCH_V2_MENU_GROUP.pages) {
        if (page.gridUid) {
          await client.removeUiSchema(page.gridUid);
        }
      }
      existingRoutes = existingRoutes.filter((r) => !isOwnedWorkbenchRoute(r));
    }
  }

  const routeBySchemaUid = new Map<string, DesktopRouteRecord>();
  for (const route of existingRoutes) {
    if (route.schemaUid) {
      routeBySchemaUid.set(route.schemaUid, route);
    }
  }

  const ownedRouteIds: Array<number | string> = [];
  const totalWorkbenchRouteCount =
    1 +
    WORKBENCH_V2_MENU_GROUP.pages.length +
    WORKBENCH_V2_MENU_GROUP.pages.reduce((sum, p) => sum + (p.tabs?.length ?? 0), 0);

  // 1. Ensure top-level menu group: 研发工作台 2.0（原生混合）
  let groupRoute =
    routeBySchemaUid.get(WORKBENCH_V2_GROUP_UID) ??
    existingRoutes.find((r) => r.type === 'group' && r.title === WORKBENCH_V2_GROUP_TITLE);

  if (!groupRoute) {
    if (options.verifyOnly) {
      recordStep(
        steps,
        'routes',
        WORKBENCH_V2_GROUP_UID,
        'missing',
        `顶层菜单分组「${WORKBENCH_V2_GROUP_TITLE}」尚未创建`,
      );
    } else if (options.dryRun) {
      recordStep(
        steps,
        'routes',
        WORKBENCH_V2_GROUP_UID,
        'planned_create',
        `[演练] 将创建顶层菜单分组「${WORKBENCH_V2_GROUP_TITLE}」(${WORKBENCH_V2_GROUP_UID})`,
      );
    } else {
      groupRoute = await client.createDesktopRoute({
        type: 'group',
        title: WORKBENCH_V2_MENU_GROUP.title,
        icon: WORKBENCH_V2_MENU_GROUP.icon,
        schemaUid: WORKBENCH_V2_MENU_GROUP.schemaUid,
        hidden: false,
        options: {
          workbenchVersion: '2.0',
          managedBy: 'nocobase-scripts',
        },
      });
      ownedRouteIds.push(groupRoute.id);
      recordStep(
        steps,
        'routes',
        WORKBENCH_V2_GROUP_UID,
        liveReset ? 'reset_recreated' : 'created',
        `已创建顶层菜单分组「${WORKBENCH_V2_GROUP_TITLE}」（id=${groupRoute.id}）`,
      );
    }
  } else if (dryRunReset) {
    ownedRouteIds.push(groupRoute.id);
    recordStep(
      steps,
      'routes',
      WORKBENCH_V2_GROUP_UID,
      'planned_create',
      `[演练] --reset 将重建顶层菜单分组「${WORKBENCH_V2_GROUP_TITLE}」（原 id=${groupRoute.id}）`,
    );
  } else {
    ownedRouteIds.push(groupRoute.id);
    recordStep(
      steps,
      'routes',
      WORKBENCH_V2_GROUP_UID,
      options.verifyOnly ? 'verified' : 'skipped',
      `顶层菜单分组「${WORKBENCH_V2_GROUP_TITLE}」已存在（id=${groupRoute.id}），跳过`,
    );
  }

  // 2. Ensure all 7 pages + tabs + UI Schemas
  for (const page of WORKBENCH_V2_MENU_GROUP.pages) {
    let pageRoute =
      routeBySchemaUid.get(page.schemaUid) ??
      existingRoutes.find(
        (r) =>
          r.type === 'page' &&
          r.title === page.title &&
          groupRoute !== undefined &&
          String(r.parentId) === String(groupRoute.id),
      );
    let pageGridJustInserted = false;

    if (!pageRoute) {
      if (options.verifyOnly) {
        recordStep(steps, 'routes', page.key, 'missing', `页面「${page.title}」(${page.schemaUid}) 尚未创建`);
      } else if (options.dryRun) {
        recordStep(
          steps,
          'routes',
          page.key,
          'planned_create',
          `[演练] 将创建页面路由「${page.title}」(${page.schemaUid}，enableTabs=${page.enableTabs})`,
        );
      } else {
        pageRoute = await client.createDesktopRoute({
          type: 'page',
          title: page.title,
          icon: page.icon,
          parentId: groupRoute?.id ?? null,
          schemaUid: page.schemaUid,
          menuSchemaUid: page.menuSchemaUid,
          enableTabs: page.enableTabs,
          enableHeader: true,
          hidden: false,
          options: {
            key: page.key,
            description: page.description,
          },
        });
        ownedRouteIds.push(pageRoute.id);
        // Ensure outer Page shell UI schema exists (for single-view pages, this also creates `page.gridUid`)
        const existingPageSchema = liveReset ? null : await client.getUiSchema(page.schemaUid);
        if (!existingPageSchema) {
          await client.insertUiSchema(
            buildRootPageSchema(page.schemaUid, page.title, page.enableTabs, page.gridUid),
          );
          pageGridJustInserted = !page.enableTabs && Boolean(page.gridUid);
        }
        recordStep(
          steps,
          'routes',
          page.key,
          liveReset ? 'reset_recreated' : 'created',
          `已创建页面路由「${page.title}」（id=${pageRoute.id}，schemaUid=${page.schemaUid}）`,
        );
      }
    } else if (dryRunReset) {
      ownedRouteIds.push(pageRoute.id);
      recordStep(
        steps,
        'routes',
        page.key,
        'planned_create',
        `[演练] --reset 将重建页面路由「${page.title}」（原 id=${pageRoute.id}，schemaUid=${page.schemaUid}）`,
      );
    } else {
      ownedRouteIds.push(pageRoute.id);
      recordStep(
        steps,
        'routes',
        page.key,
        options.verifyOnly ? 'verified' : 'skipped',
        `页面路由「${page.title}」已存在（id=${pageRoute.id}），跳过`,
      );
    }

    if (page.enableTabs && page.tabs) {
      for (const tab of page.tabs) {
        let tabRoute =
          routeBySchemaUid.get(tab.schemaUid) ??
          existingRoutes.find(
            (r) =>
              r.type === 'tabs' &&
              r.title === tab.title &&
              pageRoute !== undefined &&
              String(r.parentId) === String(pageRoute.id),
          );

        if (!tabRoute) {
          if (options.verifyOnly) {
            recordStep(
              steps,
              'routes',
              tab.key,
              'missing',
              `页签「${page.title} / ${tab.title}」(${tab.schemaUid}) 尚未创建`,
            );
          } else if (options.dryRun) {
            recordStep(
              steps,
              'routes',
              tab.key,
              'planned_create',
              `[演练] 将创建页签「${page.title} / ${tab.title}」(${tab.schemaUid})`,
            );
          } else {
            tabRoute = await client.createDesktopRoute({
              type: 'tabs',
              title: tab.title,
              icon: tab.icon,
              parentId: pageRoute?.id ?? null,
              schemaUid: tab.schemaUid,
              hidden: false,
            });
            ownedRouteIds.push(tabRoute.id);
            recordStep(
              steps,
              'routes',
              tab.key,
              liveReset ? 'reset_recreated' : 'created',
              `已创建页签路由「${page.title} / ${tab.title}」（id=${tabRoute.id}）`,
            );
          }
        } else if (dryRunReset) {
          ownedRouteIds.push(tabRoute.id);
          recordStep(
            steps,
            'routes',
            tab.key,
            'planned_create',
            `[演练] --reset 将重建页签路由「${page.title} / ${tab.title}」（原 id=${tabRoute.id}）`,
          );
        } else {
          ownedRouteIds.push(tabRoute.id);
          recordStep(
            steps,
            'routes',
            tab.key,
            options.verifyOnly ? 'verified' : 'skipped',
            `页签路由「${page.title} / ${tab.title}」已存在（id=${tabRoute.id}），跳过`,
          );
        }

        await ensureGridRows(
          client,
          options,
          steps,
          `${page.title} / ${tab.title}`,
          tab.schemaUid,
          tab.rows,
          {
            alreadyReset: liveReset,
            dryRunReset,
            gridAlreadyInserted: false,
          },
        );
      }
    } else if (page.gridUid && page.rows) {
      await ensureGridRows(
        client,
        options,
        steps,
        page.title,
        page.gridUid,
        page.rows,
        {
          alreadyReset: liveReset,
          dryRunReset,
          gridAlreadyInserted: pageGridJustInserted,
        },
      );
    }
  }

  // 3. Grant desktop routes to target roles (idempotent: skips `root` and only adds missing route IDs)
  for (const roleName of options.roles) {
    if (roleName.trim().toLowerCase() === 'root') {
      recordStep(
        steps,
        'roles',
        roleName,
        options.verifyOnly ? 'verified' : 'skipped',
        '角色「root」在 NocoBase 中默认拥有全量桌面路由权限，跳过显式 desktopRoutes:add 授权',
      );
      continue;
    }

    let existingRoleRouteIds: Set<string>;
    try {
      existingRoleRouteIds = await client.listRoleDesktopRouteIds(roleName);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      recordStep(
        steps,
        'roles',
        roleName,
        'warning',
        `读取角色「${roleName}」现有路由权限失败，跳过授权：${msg}`,
      );
      continue;
    }

    const missingIds = ownedRouteIds.filter((id) => !existingRoleRouteIds.has(String(id)));

    if (options.dryRun) {
      if (dryRunReset) {
        recordStep(
          steps,
          'roles',
          roleName,
          'planned_create',
          `[演练] --reset 重建后将向角色「${roleName}」重新授予 ${totalWorkbenchRouteCount} 条工作台 2.0 路由权限`,
        );
        continue;
      }
      const pendingCount =
        missingIds.length > 0
          ? missingIds.length
          : ownedRouteIds.length === 0
            ? totalWorkbenchRouteCount
            : 0;
      recordStep(
        steps,
        'roles',
        roleName,
        pendingCount > 0 ? 'planned_create' : 'skipped',
        pendingCount > 0
          ? `[演练] 将向角色「${roleName}」授予 ${pendingCount} 条工作台 2.0 菜单路由权限`
          : `角色「${roleName}」已具备全部工作台 2.0 菜单路由权限，跳过`,
      );
      continue;
    }

    if (options.verifyOnly) {
      if (ownedRouteIds.length === 0) {
        recordStep(steps, 'roles', roleName, 'missing', `工作台 2.0 路由尚未创建，无法核验角色「${roleName}」授权`);
      } else if (missingIds.length > 0) {
        recordStep(
          steps,
          'roles',
          roleName,
          'missing',
          `角色「${roleName}」缺少 ${missingIds.length} 条工作台 2.0 路由授权`,
        );
      } else {
        recordStep(
          steps,
          'roles',
          roleName,
          'verified',
          `角色「${roleName}」已授权全部 ${ownedRouteIds.length} 条工作台 2.0 路由`,
        );
      }
      continue;
    }

    if (missingIds.length === 0) {
      recordStep(
        steps,
        'roles',
        roleName,
        'skipped',
        `角色「${roleName}」已具备全部 ${ownedRouteIds.length} 条工作台 2.0 路由权限，跳过`,
      );
      continue;
    }

    await client.grantDesktopRoutesToRole(roleName, missingIds);
    recordStep(
      steps,
      'roles',
      roleName,
      'created',
      `已向角色「${roleName}」授予 ${missingIds.length} 条工作台 2.0 路由权限`,
    );
  }
}

export async function runBootstrap(
  options: BootstrapCliOptions,
  clientOverride?: NocoBaseRestClient,
): Promise<BootstrapSummary> {
  if (!options.baseUrl) {
    throw new Error('NOCOBASE_BASE_URL is required.');
  }
  if (!options.token && !clientOverride) {
    throw new Error(
      'NOCOBASE_TOKEN 环境变量未设置。请从 1Password 或宿主机 0600 环境文件注入管理员 Bearer Token（严禁硬编码）。',
    );
  }

  const client =
    clientOverride ??
    new NocoBaseRestClient({
      baseUrl: options.baseUrl,
      token: options.token,
      readOnly: options.dryRun || options.verifyOnly,
    });

  const steps: BootstrapStepLog[] = [];

  if (options.only.includes('metadata')) {
    await syncCollectionMetadataPhase(client, options, steps);
  }
  if (options.only.includes('theme')) {
    await syncThemesPhase(client, options, steps);
  }
  if (options.only.includes('routes')) {
    await syncRoutesAndSchemasPhase(client, options, steps);
  }

  return summarizeSteps(options, steps);
}

const PHASE_LABELS: Record<BootstrapStepLog['phase'], string> = {
  metadata: '数据表元数据',
  theme: '主题配置',
  routes: '菜单与页面 Schema',
  roles: '角色路由授权',
};

const OUTCOME_BADGES: Record<StepOutcome, string> = {
  created: '新建',
  skipped: '跳过',
  reset_recreated: '重建',
  planned_create: '计划新建',
  verified: '已就绪',
  missing: '缺失',
  warning: '警告',
};

export function formatHumanSummary(summary: BootstrapSummary): string {
  const lines: string[] = [
    `=== SoundWorkbench 研发工作台 2.0 初始化报告 (${summary.mode}) ===`,
    `目标实例: ${summary.baseUrl}`,
    `执行范围: ${summary.only.join(', ')} | 目标角色: ${summary.roles.join(', ')} | Reset: ${summary.reset ? '是（仅限工作台 2.0 主题与路由）' : '否（幂等保留线上编辑）'}`,
    '',
  ];

  for (const step of summary.steps) {
    lines.push(
      `[${PHASE_LABELS[step.phase]}][${OUTCOME_BADGES[step.outcome]}] ${step.target}: ${step.detail}`,
    );
  }

  lines.push('');
  lines.push(
    `汇总: 新建=${summary.counts.created}, 重建=${summary.counts.resetRecreated}, 跳过=${summary.counts.skipped}, 计划新建=${summary.counts.plannedCreate}, 已就绪=${summary.counts.verified}, 缺失=${summary.counts.missing}, 警告=${summary.counts.warnings}`,
  );
  return lines.join('\n');
}

async function main(): Promise<void> {
  const { help, options } = parseCliArgs(process.argv.slice(2), process.env);
  if (help) {
    console.log(formatCliHelp());
    return;
  }

  const summary = await runBootstrap(options);
  if (options.json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(formatHumanSummary(summary));
  }

  if (!summary.ok) {
    process.exitCode = 2;
  }
}

const isDirectEntry =
  process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];

if (isDirectEntry) {
  main().catch((err) => {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[ERROR] ${msg}`);
    process.exitCode = 1;
  });
}
