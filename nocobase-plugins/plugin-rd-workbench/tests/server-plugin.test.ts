import Module from 'node:module';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const PLUGIN_ROOT = path.resolve(__dirname, '..');
const SERVER_ENTRY = path.join(PLUGIN_ROOT, 'server.js');

// ==================== Realistic In-Memory NocoBase DB & App Mock ====================

function matchesWhere(row: Record<string, any>, where?: Record<string, any>): boolean {
  if (!where) return true;
  for (const [k, v] of Object.entries(where)) {
    if (row[k] !== v) return false;
  }
  return true;
}

function createMockNocoBaseDatabase() {
  const collections = new Map<string, any>();
  const tables = new Map<string, Array<Record<string, any>>>();
  let autoId = 1;
  let txCount = 0;
  const lockCalls: Array<{ collection: string; lock: unknown }> = [];

  function makeModel(name: string) {
    const getRows = () => {
      if (!tables.has(name)) tables.set(name, []);
      return tables.get(name)!;
    };

    const wrap = (row: Record<string, any>) => ({
      ...row,
      toJSON: () => structuredClone(row),
    });

    return {
      async findAll(options: Record<string, any> = {}) {
        if (options.lock) lockCalls.push({ collection: name, lock: options.lock });
        let rows = getRows().filter((r) => matchesWhere(r, options.where));
        if (Array.isArray(options.order)) {
          rows = [...rows].sort((a, b) => {
            for (const [field, dir] of options.order) {
              const av = a[field];
              const bv = b[field];
              const mult = String(dir).toUpperCase() === 'DESC' ? -1 : 1;
              if (av === bv) continue;
              if (av instanceof Date && bv instanceof Date) {
                return (av.getTime() - bv.getTime()) * mult;
              }
              return (av > bv ? 1 : -1) * mult;
            }
            return 0;
          });
        }
        if (typeof options.limit === 'number') {
          rows = rows.slice(0, options.limit);
        }
        return rows.map(wrap);
      },
      async findOne(options: Record<string, any> = {}) {
        if (options.lock) lockCalls.push({ collection: name, lock: options.lock });
        const found = getRows().find((r) => matchesWhere(r, options.where));
        return found ? wrap(found) : null;
      },
      async count(options: Record<string, any> = {}) {
        return getRows().filter((r) => matchesWhere(r, options.where)).length;
      },
      async create(values: Record<string, any>) {
        const now = new Date();
        const row = {
          id: autoId++,
          createdAt: now,
          updatedAt: now,
          ...structuredClone(values),
        };
        getRows().push(row);
        return wrap(row);
      },
      async bulkCreate(items: Array<Record<string, any>>) {
        const created: any[] = [];
        for (const item of items) {
          created.push(await this.create(item));
        }
        return created;
      },
      async update(values: Record<string, any>, options: Record<string, any> = {}) {
        let count = 0;
        const rows = getRows();
        for (let i = 0; i < rows.length; i++) {
          if (matchesWhere(rows[i]!, options.where)) {
            rows[i] = { ...rows[i]!, ...structuredClone(values), updatedAt: new Date() };
            count++;
          }
        }
        return [count];
      },
      async destroy(options: Record<string, any> = {}) {
        const rows = getRows();
        const kept = rows.filter((r) => !matchesWhere(r, options.where));
        const removed = rows.length - kept.length;
        tables.set(name, kept);
        return removed;
      },
    };
  }

  const rolesUsersRows: Array<{ userId: string | number; roleName: string }> = [];
  const executedSqls: string[] = [];

  const db = {
    sequelize: {
      async query(sql: string) {
        executedSqls.push(sql);
        return [[], {}];
      },
      async transaction<T>(fn: (t: any) => Promise<T>): Promise<T> {
        txCount++;
        const snapshot = new Map<string, Array<Record<string, any>>>();
        for (const [k, v] of tables.entries()) {
          snapshot.set(k, structuredClone(v));
        }
        const tx = { LOCK: { UPDATE: 'UPDATE' }, id: txCount };
        try {
          return await fn(tx);
        } catch (err) {
          // Atomic rollback on error!
          tables.clear();
          for (const [k, v] of snapshot.entries()) {
            tables.set(k, v);
          }
          throw err;
        }
      },
    },
    collection(def: any) {
      const col = { name: def.name, def, model: makeModel(def.name) };
      collections.set(def.name, col);
      if (!tables.has(def.name)) tables.set(def.name, []);
      return col;
    },
    getCollection(name: string) {
      return collections.get(name);
    },
    getRepository(name: string) {
      if (name === 'rolesUsers') {
        return {
          async find(options: { filter?: { userId?: string | number } } = {}) {
            const uid = options.filter?.userId;
            return rolesUsersRows
              .filter((r) => uid === undefined || String(r.userId) === String(uid))
              .map((r) => ({ ...r, toJSON: () => ({ ...r }) }));
          },
        };
      }
      return collections.get(name)?.repository;
    },
    async sync() {},
    _collections: collections,
    _tables: tables,
    _rolesUsers: rolesUsersRows,
    _executedSqls: executedSqls,
    _getTxCount: () => txCount,
    _lockCalls: lockCalls,
  };

  return db;
}

function createMockNocoBaseApp(db: any) {
  const resources = new Map<string, Record<string, any>>();
  const aclRules: Array<{ resource: string; actions: string[]; condition: unknown }> = [];

  const app = {
    db,
    resourcer: {
      define(def: { name: string; actions: Record<string, any> }) {
        resources.set(def.name, def.actions);
      },
    },
    acl: {
      allow(resource: string, actions: string | string[], condition?: unknown) {
        aclRules.push({
          resource,
          actions: Array.isArray(actions) ? actions : [actions],
          condition,
        });
      },
    },
    log: {
      info() {},
      warn() {},
      error() {},
    },
    async invokeAction(
      actionName: string,
      opts: {
        method?: string;
        query?: Record<string, string>;
        body?: Record<string, unknown>;
        headers?: Record<string, string>;
        user?: { id: string | number; nickname?: string; username?: string; isGuest?: boolean; roles?: string[] };
        role?: string;
        authCheck?: () => Promise<any>;
      } = {},
    ) {
      const handler = resources.get('rdWorkbench')?.[actionName];
      if (!handler) throw new Error(`Action not found: rdWorkbench:${actionName}`);
      const ctx: any = {
        action: { params: { values: opts.body, ...(opts.query ?? {}) } },
        request: {
          method: opts.method ?? 'GET',
          query: opts.query ?? {},
          body: opts.body ?? {},
          headers: opts.headers ?? {},
        },
        headers: opts.headers ?? {},
        state: {
          currentUser: opts.user,
          currentRole: opts.role,
        },
        auth: opts.authCheck ? { check: opts.authCheck } : undefined,
        status: 200,
        body: undefined,
        withoutDataWrapping: false,
        db,
      };
      // Simulate NocoBase's real dataWrapping middleware: if a handler forgets withoutDataWrapping
      // and returns an object with a top-level `rows` key, NocoBase strips all sibling keys!
      await handler(ctx, async () => {
        if (!ctx.withoutDataWrapping && ctx.body && typeof ctx.body === 'object') {
          if ('rows' in ctx.body) {
            ctx.body = { data: ctx.body.rows, meta: { count: ctx.body.count } };
          } else {
            ctx.body = { data: ctx.body };
          }
        }
      });
      const unwrapped =
        ctx.body && typeof ctx.body === 'object' && 'data' in ctx.body ? ctx.body.data : ctx.body;
      return {
        status: ctx.status,
        withoutDataWrapping: ctx.withoutDataWrapping,
        rawBody: ctx.body,
        body: unwrapped,
      };
    },
    _resources: resources,
    _aclRules: aclRules,
  };

  return app;
}

// Intercept require('@nocobase/server') & require('@nocobase/database') so require('./server.js') works outside container
function loadBuiltServerPlugin() {
  const origLoad = (Module as any)._load;
  class MockPlugin {
    app: any;
    db: any;
    options: any;
    constructor(app: any, options?: any) {
      this.app = app;
      this.db = app.db;
      this.options = options ?? {};
    }
  }
  const mocks: Record<string, any> = {
    '@nocobase/server': { Plugin: MockPlugin },
    '@nocobase/database': { defineCollection: (c: any) => c },
  };
  (Module as any)._load = function (request: string, parent: any, isMain: boolean) {
    if (request in mocks) return mocks[request];
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    // Clear cache to test fresh load every time
    delete require.cache[require.resolve(SERVER_ENTRY)];
    delete require.cache[require.resolve(path.join(PLUGIN_ROOT, 'dist/server/index.js'))];
    return require(SERVER_ENTRY);
  } finally {
    (Module as any)._load = origLoad;
  }
}

describe('@soundworkbench/plugin-rd-workbench Server CJS Runtime', () => {
  let serverMod: any;
  let db: any;
  let app: any;
  let plugin: any;
  const savedEnv = { ...process.env };

  beforeEach(async () => {
    process.env = { ...savedEnv };
    delete process.env.PLANNING_MCP_TOKEN;
    process.env.RD_SYNC_TOKEN = 'test-sync-secret-12345';
    process.env.RD_HUB_SUMMARY_TOKEN = 'test-hub-secret-67890';

    serverMod = loadBuiltServerPlugin();
    serverMod.resetPlanningCacheForTests();
    db = createMockNocoBaseDatabase();
    app = createMockNocoBaseApp(db);
    const PluginClass = serverMod.default;
    plugin = new PluginClass(app);
    await plugin.load();
    await plugin.afterEnable();
  });

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it('mounts the engineering modules in the built plugin under logged-in ACL only', async () => {
    const representatives = [
      ['rd_ipd_templates', 'ipdTemplates'],
      ['rd_intel_signals', 'intelSignalsList'],
      ['rd_defect_bridge_links', 'unifiedDefectsList'],
      ['rd_gtm_launch_plans', 'gtmSummary'],
      ['rd_insight_recommendations', 'insightSyncStatus'],
      ['rd_plm_ext_part_cache', 'partSelectorSearch'],
      ['rd_tech_trl_assessments', 'bomReuseScore'],
      ['rd_plm_parts', 'engineeringCatalog'],
      ['rd_plm_compliance_certs', 'plmComplianceBulkImport'],
      ['rd_plm_part_target_costs', 'bomRollupCalculate'],
      ['rd_plm_bom_substitutes', 'bomSubstitutesList'],
      ['rd_dept_capacity_budgets', 'capacityHeatmap'],
      ['rd_comments', 'commentsList'],
      ['rd_business_cases', 'businessCasesList'],
      ['rd_plm_draft_boms', 'draftBomsList'],
      ['rd_plm_2d_markups', 'drawingDiffCandidates'],
      ['rd_plm_ecn_dispositions', 'ecnImpactAnalyze'],
      ['rd_ipd_tasks', 'ipdTasksList'],
      ['rd_saved_views', 'savedViewsList'],
      ['rd_approval_delegations', 'workboxSummary'],
      ['rd_plm_param_templates', 'parametricCategoryTree'],
      ['rd_plm_dfmea_items', 'dfmeaProjectOptions'],
      ['rd_plm_firmware_releases', 'firmwareList'],
      ['rd_doc_templates', 'docTemplateList'],
      ['rd_plm_drawing_packages', 'drawingPkgList'],
      ['rd_plm_part_audit_logs', 'plmPartMasterDetail'],
    ] as const;
    const rules = app._aclRules;
    for (const name of ['ipdFeishuCardSend','ipdFeishuCardCallback','feishuApprovalDispatch','feishuApprovalCallback']) {
      expect(rules.some((rule: any) => rule.actions.includes(name))).toBe(false);
    }
    expect(rules.some((rule: any) => rule.actions.includes('accessAllowlistUpsert'))).toBe(false);
    expect(rules.some((rule: any) => rule.actions.includes('accessMemberRolesUpdate'))).toBe(false);
    for (const [table, action] of representatives) {
      expect(db.getCollection(table), table).toBeDefined();
      expect(rules.some((r: any) => r.resource === table)).toBe(false);
      expect(rules.filter((r: any) => r.actions.includes(action)).map((r: any) => r.condition)).toEqual(['loggedIn']);
      expect((await app.invokeAction(action)).status, action).toBe(401);
      expect((await app.invokeAction(action, { user: { id: 42, isGuest: true } })).status, action).toBe(401);
    }
    const user = { id: 42, roles: ['rd_engineer'] };
    const unassigned = await app.invokeAction('labMetricTemplates', { user });
    expect(unassigned.status).toBe(403);
    db._rolesUsers.push({ userId: 42, roleName: 'rd_engineer' });
    db._rolesUsers.push({ userId: 42, roleName: 'rd_builder' });
    expect((await app.invokeAction('gtmSummary', { user })).status).toBe(200);
    expect((await app.invokeAction('ipdTemplates', { user })).status).toBe(200);
    for (const name of ['ipdProjectCreate', 'ipdNodeUpdate', 'ipdDeliverableBind', 'ipdTrDecide']) {
      const deniedWrite = await app.invokeAction(name, {
        user: { id: 93, roles: ['rd_builder'] }, method: 'POST', body: {},
      });
      expect(deniedWrite.status, name).toBe(403);
    }
    const created = await app.invokeAction('savedViewsUpsert', {
      user, method: 'POST', body: { scope: 'tasks', name: 'Sprint', filters: {} },
    });
    expect(created.status).toBe(201);
    const views = await app.invokeAction('savedViewsList', { user, query: { scope: 'tasks' } });
    expect(views.body.items).toMatchObject([{ name: 'Sprint' }]);
    const templates = await app.invokeAction('labMetricTemplates', { user });
    expect(templates.status).toBe(200);
    expect(templates.body.templates).toHaveLength(5);
    expect(templates.body.templates[0].metrics[0].passed).toBeNull();
    expect((await app.invokeAction('ipdTasksList', { user })).status).toBe(200);
    const denied = await app.invokeAction('ipdTasksCreate', { user: { id: 5, roles: ['readonly'] } });
    expect(denied.status).toBe(403);
  });

  it('registers all 18 NocoBase collections with UI metadata, creates scale indexes, and seeds idempotently', async () => {
    const expectedCollections = [
      'rd_projects',
      'rd_workflow_nodes',
      'rd_refresh_requests',
      'rd_plm_parts',
      'rd_plm_bom_headers',
      'rd_plm_bom_rows',
      'rd_plm_ecns',
      'rd_plm_cad_files',
      'rd_plm_sap_jobs',
      'rd_plm_bom_baselines',
      'rd_plm_part_requests',
      'rd_plm_ecrs',
      'rd_plm_files',
      'rd_plm_release_packages',
      'rd_plm_quality_issues',
      'rd_plm_compliance_certs',
      'rd_plm_requirements',
      'rd_plm_file_markups',
    ];
    expect(Array.from(db._collections.keys()).slice(0, 18)).toEqual(expectedCollections);
    expect(db._executedSqls.slice(0, 15).filter((s: string) => s.startsWith('CREATE INDEX IF NOT EXISTS')).length).toBe(15);

    for (const colName of expectedCollections) {
      const col = db.getCollection(colName);
      expect(col.def.title).toBeTruthy();
      for (const field of col.def.fields) {
        expect(field.interface).toBeTruthy();
        expect(field.uiSchema?.title).toBeTruthy();
      }
    }

    const partsBefore = await db.getCollection('rd_plm_parts').model.count();
    const projsBefore = await db.getCollection('rd_projects').model.count();
    const nodesBefore = await db.getCollection('rd_workflow_nodes').model.count();
    expect(partsBefore).toBe(16);
    expect(projsBefore).toBeGreaterThanOrEqual(6);
    expect(nodesBefore).toBeGreaterThanOrEqual(10);

    // Calling afterEnable() again must NOT duplicate or overwrite existing data
    await db.getCollection('rd_projects').model.update(
      { data_source: 'live', name: 'LIVE_PRESERVED_NAME' },
      { where: { work_item_id: 'DEMO-PROJ-001' } },
    );
    await plugin.afterEnable();

    expect(await db.getCollection('rd_plm_parts').model.count()).toBe(partsBefore);
    expect(await db.getCollection('rd_projects').model.count()).toBe(projsBefore);
    const preserved = await db.getCollection('rd_projects').model.findOne({
      where: { work_item_id: 'DEMO-PROJ-001' },
    });
    expect(preserved.toJSON().name).toBe('LIVE_PRESERVED_NAME');
    expect(preserved.toJSON().data_source).toBe('live');
  });

  it('serves snapshot from rd_projects + rd_workflow_nodes and enforces syncMeegle auth + zero-PII guard', async () => {
    const snapRes = await app.invokeAction('snapshot', {
      user: { id: 1, nickname: '开发工程师' },
    });
    expect(snapRes.status).toBe(200);
    expect(snapRes.body.projects.length).toBeGreaterThanOrEqual(6);
    expect(Object.keys(snapRes.body.workflows).length).toBeGreaterThan(0);

    // Unauthorized syncMeegle rejected with 403
    const unauth = await app.invokeAction('syncMeegle', {
      method: 'POST',
      body: { fetchedAt: '2026-12-09T00:00:00Z', roadmap: [], projects: [], workflows: {} },
    });
    expect(unauth.status).toBe(403);

    // Payload with PII (email / phone / open_id) rejected with 422 PII_DETECTED
    const piiBlocked = await app.invokeAction('syncMeegle', {
      method: 'POST',
      headers: { Authorization: 'Bearer test-sync-secret-12345' },
      body: {
        fetchedAt: '2026-12-09T00:00:00Z',
        roadmap: [],
        projects: [
          {
            id: '999001',
            n: '测试项目 bad@example.com',
            tpl: '产品开发流程',
            st: '开发',
            fin: 0,
            ln: '声像产品线',
            lv: '公司级',
            rt: 50,
            up: '2026-12-09',
            tst: 0,
            hasWf: 0,
            ws: null,
            rel: '2027-03-01',
            od: 0,
          },
        ],
        workflows: {},
      },
    });
    expect(piiBlocked.status).toBe(422);
    expect(piiBlocked.body.code).toBe('PII_DETECTED');

    // Valid syncMeegle via rd_meegle_sync role succeeds atomically and marks data_source = 'live'
    const validSync = await app.invokeAction('syncMeegle', {
      method: 'POST',
      user: { id: 77, roles: ['rd_meegle_sync'] },
      role: 'rd_meegle_sync',
      body: {
        mode: 'workflow_patch',
        fetchedAt: '2026-12-09T02:00:00Z',
        workItemId: 'DEMO-PROJ-001',
        workflow: {
          stages: ['立项', '开发'],
          hidden_dummy: 0,
          nodes: [
            {
              k: 'n_live_1',
              n: '硬件原理图评审',
              pk: '硬件设计',
              st: '开发',
              bd: 'eng',
              s: 'doing',
              g: 0,
              t: '',
              rl: '硬件工程师',
              ow: ['硬件工程师'],
              es: '2026-12-01',
              ef: '2026-12-20',
              as: '2026-12-02',
              af: null,
              du: 19,
              dl: 0,
              sp: 0,
              rc: 2,
              rf: 1,
              dv: [],
              pr: [],
              nx: [],
            },
          ],
        },
      },
    });
    expect(validSync.status).toBe(200);
    expect(validSync.body.ok).toBe(true);
    const updatedSnap = await app.invokeAction('snapshot', { user: { id: 1 } });
    expect(updatedSnap.body.sourceStatus).toBe('live');
    expect(updatedSnap.body.workflows['DEMO-PROJ-001'].nodes[0].k).toBe('n_live_1');
  });

  it('handles 60s-debounced refresh queue & poller claim/complete', async () => {
    const first = await app.invokeAction('requestRefresh', {
      method: 'POST',
      body: { workItemId: 'DEMO-PROJ-001' },
      user: { id: 7, nickname: '开发工程师' },
    });
    expect(first.status).toBe(200);
    expect(first.body.request.debounced).toBe(false);
    expect(first.body.request.status).toBe('pending');

    const second = await app.invokeAction('requestRefresh', {
      method: 'POST',
      body: { workItemId: 'DEMO-PROJ-001' },
      user: { id: 7, nickname: '开发工程师' },
    });
    expect(second.body.request.debounced).toBe(true);
    expect(second.body.request.id).toBe(first.body.request.id);

    const claimed = await app.invokeAction('syncRefreshQueue', {
      headers: { Authorization: 'Bearer test-sync-secret-12345' },
    });
    expect(claimed.status).toBe(200);
    expect(claimed.body.jobs.length).toBe(1);
    expect(claimed.body.jobs[0].status).toBe('running');

    const completed = await app.invokeAction('syncRefreshComplete', {
      method: 'POST',
      headers: { Authorization: 'Bearer test-sync-secret-12345' },
      body: { requestId: first.body.request.id, status: 'done' },
    });
    expect(completed.status).toBe(200);
    expect(completed.body.request.status).toBe('done');
  });

  it('parses Planning MCP SSE & deduplicates concurrent single-flight requests', async () => {
    // 1. SSE parser test
    const sseBody =
      'event: message\ndata: {"jsonrpc":"2.0","id":"1","result":{"structuredContent":{"revision":42,"platforms":[{"id":"P1","name":"声学平台"}]}}}\n\n';
    const parsed = serverMod.parseMcpResponseBody('text/event-stream; charset=utf-8', sseBody);
    expect(parsed.result.structuredContent.revision).toBe(42);

    // 2. Single-flight deduplication across 3 concurrent calls
    let fetchCalls = 0;
    const mockFetch = async (_url: string, init?: RequestInit) => {
      fetchCalls++;
      await new Promise((r) => setTimeout(r, 15));
      const reqBody = JSON.parse(String(init?.body ?? '{}'));
      const toolName = reqBody?.params?.name;
      const payload =
        toolName === 'planning_get_catalog'
          ? { revision: 3, lineName: '声像产品线', families: [], series: [], products: [{ id: 'P-1', code: 'DemoDevice-X1', name: '声暴露计', fc: 'F1', sr: 'S1', st: '现售' }] }
          : { revision: 5, platforms: [{ id: 'VP1', name: '工业声像平台', st: '现役 V' }], techPlatforms: [], coreTechs: [], links: {} };
      return new Response(
        `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: reqBody.id, result: { structuredContent: payload } })}\n\n`,
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      );
    };

    const env = {
      PLANNING_MCP_BASE_URL: 'https://plan.example.com',
      PLANNING_MCP_TOKEN: 'live-planning-token',
    };
    const [r1, r2, r3] = await Promise.all([
      serverMod.getPlanningBundle({ env, fetchImpl: mockFetch as any }),
      serverMod.getPlanningBundle({ env, fetchImpl: mockFetch as any }),
      serverMod.getPlanningBundle({ env, fetchImpl: mockFetch as any }),
    ]);

    // 5 arch views + 5 catalog lines = 10 calls total (NOT 30!)
    expect(fetchCalls).toBe(10);
    expect(r1.sourceStatus).toBe('live');
    expect(r2.sourceStatus).toBe('live');
    expect(r3.revisions.L1).toBe(3);

    // Subsequent call within 10 min hits cache (0 extra fetch calls)
    const r4 = await serverMod.getPlanningBundle({ env, fetchImpl: mockFetch as any });
    expect(fetchCalls).toBe(10);
    expect(r4.sourceStatus).toBe('cached');
  });

  it('enforces atomic FOR UPDATE CAD lock with 409 conflict on same-name different-userId', async () => {
    const sap = 'DEMO-X1-001';
    const fileName = 'DEMO_X1_TOP.SLDASM';

    // User A ("结构工程师", id = "u_101") checks out file
    const co = await app.invokeAction('plmCadLock', {
      method: 'POST',
      body: { sap, fileName, action: 'checkout', note: '调整卡扣间隙' },
      user: { id: 'u_101', nickname: '结构工程师', roles: ['rd_engineer'] },
      role: 'rd_engineer',
    });
    expect(co.status).toBe(200);
    expect(co.body.file.lockState).toBe('checked_out');
    expect(co.body.file.lockedByUnionId).toBe('u_101');
    // Confirm FOR UPDATE lock was requested on rd_plm_cad_files
    expect(
      db._lockCalls.some((c: any) => c.collection === 'rd_plm_cad_files' && c.lock === 'UPDATE'),
    ).toBe(true);

    // User B (EXACT SAME NAME "结构工程师", DIFFERENT userId "u_202") attempts checkout -> 409!
    const conflictCo = await app.invokeAction('plmCadLock', {
      method: 'POST',
      body: { sap, fileName, action: 'checkout' },
      user: { id: 'u_202', nickname: '结构工程师', roles: ['rd_engineer'] },
      role: 'rd_engineer',
    });
    expect(conflictCo.status).toBe(409);
    expect(conflictCo.body.code).toBe('CAD_LOCK_CONFLICT');

    // User B attempts checkin -> 409!
    const conflictCi = await app.invokeAction('plmCadLock', {
      method: 'POST',
      body: { sap, fileName, action: 'checkin' },
      user: { id: 'u_202', nickname: '结构工程师', roles: ['rd_engineer'] },
      role: 'rd_engineer',
    });
    expect(conflictCi.status).toBe(409);
    expect(conflictCi.body.code).toBe('CAD_LOCK_CONFLICT');

    // User A checks in -> 200 and rev bumped B.1 -> B.2!
    const ci = await app.invokeAction('plmCadLock', {
      method: 'POST',
      body: { sap, fileName, action: 'checkin', note: '完成优化检入' },
      user: { id: 'u_101', nickname: '结构工程师', roles: ['rd_engineer'] },
      role: 'rd_engineer',
    });
    expect(ci.status).toBe(200);
    expect(ci.body.file.lockState).toBe('controlled');
    expect(ci.body.file.rev).toBe('B.2');
    expect(ci.body.part.rev).toBe('B.2');
  });

  it('transitions ECN lifecycle & executes SAP dry-run / queue validations', async () => {
    // Create a clean ECN targeting a controlled released part
    const created = await app.invokeAction('plmCreateEcn', {
      method: 'POST',
      user: { id: 'u_101', nickname: '结构工程师', roles: ['rd_engineer'] },
      role: 'rd_engineer',
      body: {
        title: 'DemoDevice-X1 整机标签升级',
        tool: 'SolidWorks',
        switchMode: '自然切换',
        changes: [{ op: '升版', sap: 'DEMO-X1-001', desc: '外壳防爆标牌丝印升版', toRev: 'B.2' }],
        submitImmediately: true,
      },
    });
    expect(created.status).toBe(201);
    const ecnId = created.body.ecn.id;
    expect(created.body.ecn.status).toBe('评审中');

    // Approve -> 待推 SAP
    const approved = await app.invokeAction('plmTransitionEcn', {
      method: 'POST',
      user: { id: 'u_102', nickname: 'CCB 审核人', roles: ['rd_engineer'] },
      role: 'rd_engineer',
      body: { id: ecnId, action: 'approve', comment: '同意变更' },
    });
    expect(approved.status).toBe(200);
    expect(approved.body.ecn.status).toBe('待推 SAP');

    // Dry-run SAP validation on approved ECN
    const dryRun = await app.invokeAction('plmSapSync', {
      method: 'POST',
      user: { id: 'u_102', nickname: 'CCB 审核人', roles: ['rd_engineer'] },
      role: 'rd_engineer',
      body: { targetType: 'ecn', targetId: ecnId, mode: 'dry_run' },
    });
    expect(dryRun.status).toBe(200);
    expect(dryRun.body.validationPassed).toBe(true);
    expect(dryRun.body.job.status).toBe('dry_run_ok');

    // Push ECN to SAP -> 已生效 + creates queued SAP job + releases part
    const pushed = await app.invokeAction('plmTransitionEcn', {
      method: 'POST',
      user: { id: 'u_102', nickname: 'CCB 审核人', roles: ['rd_engineer'] },
      role: 'rd_engineer',
      body: { id: ecnId, action: 'push_sap' },
    });
    expect(pushed.status).toBe(200);
    expect(pushed.body.ecn.status).toBe('已生效');
    expect(pushed.body.sapJob.status).toBe('queued');
    expect(pushed.body.updatedParts[0].lifecycle).toBe('已发布');

    // Verify SAP queue GET lists the created jobs
    const queue = await app.invokeAction('plmSapSync', {
      method: 'GET',
      user: { id: 'u_102', nickname: 'CCB 审核人', roles: ['rd_engineer'] },
      role: 'rd_engineer',
    });
    expect(queue.status).toBe(200);
    expect(queue.body.jobs.some((j: any) => j.targetId === ecnId)).toBe(true);
  });

  it('serves strictly zero-PII hubSummary with Bearer token or logged-in user', async () => {
    const unauth = await app.invokeAction('hubSummary');
    expect(unauth.status).toBe(401);

    const res = await app.invokeAction('hubSummary', {
      headers: { Authorization: 'Bearer test-hub-secret-67890' },
    });
    expect(res.status).toBe(200);
    expect(res.body.totalProjects).toBeGreaterThan(0);
    expect(res.body.plm.totalParts).toBe(16);
    expect(serverMod.scanZeroPiiStrict(res.body)).toEqual([]);

    // P2-7: public ACL action hydrates currentUser via ctx.auth.check() for NocoBase JWT callers
    const jwtRes = await app.invokeAction('hubSummary', {
      headers: { Authorization: 'Bearer nb-user-jwt-token' },
      authCheck: async () => ({ id: 42, nickname: '开发工程师', roles: ['rd_builder'] }),
    });
    expect(jwtRes.status).toBe(200);
    expect(jwtRes.body.totalProjects).toBeGreaterThan(0);
  });

  it('enforces P1-2 (rejects rd_builder & empty full sync), P2-7 (API key auth.check), P2-8 (ECN FOR UPDATE), P2-9 (refresh order/state), P2-10 (seeded CAD lock)', async () => {
    // P1-2a: rd_builder role must be rejected with 403 on syncMeegle
    const builderDenied = await app.invokeAction('syncMeegle', {
      method: 'POST',
      user: { id: 10, nickname: 'Normal Builder', roles: ['rd_builder'] },
      role: 'rd_builder',
      body: { fetchedAt: '2026-12-09T00:00:00Z', roadmap: [], projects: [], workflows: {} },
    });
    expect(builderDenied.status).toBe(403);

    // P1-2b: full sync with empty projects: [] must be rejected with 400 and NEVER wipe rd_projects
    const beforeCount = await db.getCollection('rd_projects').model.count();
    const emptyFullDenied = await app.invokeAction('syncMeegle', {
      method: 'POST',
      headers: { Authorization: 'Bearer test-sync-secret-12345' },
      body: {
        mode: 'full',
        fetchedAt: '2026-12-09T00:00:00Z',
        roadmap: [],
        projects: [],
        workflows: {},
      },
    });
    expect(emptyFullDenied.status).toBe(400);
    expect(emptyFullDenied.body.code).toBe('INVALID_SYNC_PAYLOAD');
    expect(await db.getCollection('rd_projects').model.count()).toBe(beforeCount);

    // P2-7 + P0 X-Role anti-spoofing:
    // 1) Attacker with DB role ['member'] and authCheck returning user WITHOUT .roles + spoofed X-Role: root -> 403!
    db._rolesUsers.push({ userId: 55, roleName: 'member' });
    const spoofedRootDenied = await app.invokeAction('syncMeegle', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer attacker-jwt',
        'X-Role': 'root',
      },
      authCheck: async () => ({ id: 55, username: 'attacker' }),
      body: {
        mode: 'full',
        fetchedAt: '2026-12-09T00:00:00Z',
        roadmap: [],
        projects: [
          {
            id: 'wipe-1',
            n: 'Attacker Project',
            tpl: '产品开发流程',
            st: '开发',
            fin: 0,
            ln: '声像产品线',
            lv: '公司级',
            rt: 10,
            up: '2026-12-09',
            tst: 0,
            hasWf: 0,
            ws: null,
            rel: null,
            od: 0,
          },
        ],
        workflows: {},
      },
    });
    expect(spoofedRootDenied.status).toBe(403);
    expect(await db.getCollection('rd_projects').model.count()).toBe(beforeCount);

    // 2) User with EMPTY DB rolesUsers ([]) and authCheck returning user WITHOUT .roles + spoofed X-Role: rd_meegle_sync -> 403!
    const spoofedEmptyRolesDenied = await app.invokeAction('syncMeegle', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer empty-roles-jwt',
        'X-Role': 'rd_meegle_sync',
      },
      authCheck: async () => ({ id: 56, username: 'no_roles_user' }),
      body: { fetchedAt: '2026-12-09T00:00:00Z', roadmap: [], projects: [], workflows: {} },
    });
    expect(spoofedEmptyRolesDenied.status).toBe(403);

    // 3) Legitimate NocoBase API key whose DB rolesUsers has 'rd_meegle_sync' succeeds!
    db._rolesUsers.push({ userId: 99, roleName: 'rd_meegle_sync' });
    const apiKeySync = await app.invokeAction('syncRefreshQueue', {
      headers: {
        Authorization: 'Bearer nb-api-key-sync',
        'X-Role': 'rd_meegle_sync',
      },
      authCheck: async () => ({ id: 99, username: 'sync_bot' }),
    });
    expect(apiKeySync.status).toBe(200);
    expect(apiKeySync.body.ok).toBe(true);

    // P2-8: transitionEcn acquires FOR UPDATE lock on rd_plm_ecns
    db._lockCalls.length = 0;
    const ecnCreate = await app.invokeAction('plmCreateEcn', {
      method: 'POST',
      user: { id: 'u_101', nickname: '结构工程师', roles: ['rd_engineer'] },
      role: 'rd_engineer',
      body: {
        title: '测试并发锁 ECN',
        tool: 'SolidWorks',
        switchMode: '自然切换',
        changes: [{ op: '升版', sap: 'DEMO-X1-001', desc: '测试升版' }],
        submitImmediately: true,
      },
    });
    const ecnApprove = await app.invokeAction('plmTransitionEcn', {
      method: 'POST',
      user: { id: 'u_102', nickname: '审批人', roles: ['rd_engineer'] },
      role: 'rd_engineer',
      body: { id: ecnCreate.body.ecn.id, action: 'approve' },
    });
    expect(ecnApprove.status).toBe(200);
    expect(
      db._lockCalls.some((c: any) => c.collection === 'rd_plm_ecns' && c.lock === 'UPDATE'),
    ).toBe(true);

    // P2-9: completeRefreshJob rejects already-done job with 409
    const enq = await app.invokeAction('requestRefresh', {
      method: 'POST',
      body: { workItemId: 'DEMO-PROJ-001' },
      user: { id: 1, nickname: '开发工程师' },
    });
    const reqId = enq.body.request.id;
    const done1 = await app.invokeAction('syncRefreshComplete', {
      method: 'POST',
      headers: { Authorization: 'Bearer test-sync-secret-12345' },
      body: { requestId: reqId, status: 'done' },
    });
    expect(done1.status).toBe(200);
    const done2 = await app.invokeAction('syncRefreshComplete', {
      method: 'POST',
      headers: { Authorization: 'Bearer test-sync-secret-12345' },
      body: { requestId: reqId, status: 'done' },
    });
    expect(done2.status).toBe(409);
    expect(done2.body.code).toBe('INVALID_REFRESH_STATE');

    // P2-10: Seeded checked-out CAD lock has locked_by_user_id: null and can be checked in cleanly by pilot user
    const seededFile = await db.getCollection('rd_plm_cad_files').model.findOne({
      where: { sap_code: 'DEMO-X1-010', file_name: 'DEMO_X1_HSG_ASM.prt' },
    });
    expect(seededFile.toJSON().locked_by_user_id).toBeNull();
    const seededCheckin = await app.invokeAction('plmCadLock', {
      method: 'POST',
      user: { id: '1', nickname: '开发工程师', roles: ['rd_engineer'] },
      role: 'rd_engineer',
      body: {
        sap: 'DEMO-X1-010',
        fileName: 'DEMO_X1_HSG_ASM.prt',
        action: 'checkin',
        note: '试点验收检入',
      },
    });
    expect(seededCheckin.status).toBe(200);
    expect(seededCheckin.body.file.lockState).toBe('controlled');
  });

  it('prevents NocoBase dataWrapping from stripping bom/diffSummary on plmBom & plmBomDiff', async () => {
    const bomRes = await app.invokeAction('plmBom', {
      query: { productId: 'DemoDevice-X1' },
      user: { id: 1, nickname: '开发工程师' },
    });
    expect(bomRes.status).toBe(200);
    expect(bomRes.withoutDataWrapping).toBe(true);
    expect(bomRes.rawBody).toHaveProperty('data');
    expect(bomRes.body.bom.id).toBe('DemoDevice-X1');
    expect(Array.isArray(bomRes.body.rows)).toBe(true);
    expect(bomRes.body.rows.length).toBeGreaterThan(0);
    expect(bomRes.body.diffSummary.productId).toBe('DemoDevice-X1');
    expect(bomRes.body.diffSummary.counts.total).toBe(bomRes.body.rows.length);

    const diffRes = await app.invokeAction('plmBomDiff', {
      query: { productId: 'DemoDevice-X1' },
      user: { id: 1, nickname: '开发工程师' },
    });
    expect(diffRes.status).toBe(200);
    expect(diffRes.withoutDataWrapping).toBe(true);
    expect(diffRes.body.productId).toBe('DemoDevice-X1');
    expect(diffRes.body.counts.total).toBeGreaterThan(0);
    expect(Array.isArray(diffRes.body.rows)).toBe(true);
  });
});
