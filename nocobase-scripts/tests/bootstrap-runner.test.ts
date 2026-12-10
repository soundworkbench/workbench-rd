import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseCliArgs, runBootstrap } from '../src/bootstrap.js';
import { WORKBENCH_COLLECTION_METADATA } from '../src/collection-metadata.js';
import {
  DestructiveMutationBlockedError,
  NocoBaseRestClient,
  ReadOnlyViolationError,
} from '../src/nocobase-client.js';
import { collectSchemaUids, WORKBENCH_V2_PAGES } from '../src/page-schemas.js';
import type {
  DesktopRouteRecord,
  ExistingCollectionRecord,
  ExistingThemeRecord,
  NocoBaseUiSchemaNode,
  SystemSettingsRecord,
} from '../src/types.js';

interface RecordedRequest {
  method: string;
  path: string;
  body: unknown;
}

class MockNocoBaseServer {
  server: http.Server;
  baseUrl = '';
  requests: RecordedRequest[] = [];

  collections = new Map<string, ExistingCollectionRecord>();
  themes = new Map<number, ExistingThemeRecord>();
  systemSettings: SystemSettingsRecord = {
    id: 1,
    title: 'SoundWorkbench NocoBase',
    options: {
      themeId: 99,
      customBrandFlag: true,
      enabledLanguages: ['zh-CN', 'en-US'],
    },
  };
  routes = new Map<number, DesktopRouteRecord>();
  uiSchemas = new Map<string, NocoBaseUiSchemaNode>();
  roleRoutes = new Map<string, Set<number>>();

  private nextThemeId = 1;
  private nextRouteId = 100;

  constructor() {
    // Seed a pre-existing legacy user route and a partially registered collection to test non-interference
    this.routes.set(1, {
      id: 1,
      type: 'page',
      title: '遗留自定义页面',
      schemaUid: 'legacy-user-custom-page',
    });
    this.roleRoutes.set('rd_builder', new Set([1]));
    this.roleRoutes.set('root', new Set([1]));

    // Simulate `rd_projects` already partially present (missing 1 field) to test non-destructive field append
    const projectsDef = WORKBENCH_COLLECTION_METADATA.find((c) => c.name === 'rd_projects')!;
    this.collections.set('rd_projects', {
      name: 'rd_projects',
      title: projectsDef.title,
      fields: projectsDef.fields.slice(0, -1).map((f) => ({
        name: f.name,
        type: f.type,
        interface: f.interface,
      })),
    });

    this.server = http.createServer((req, res) => {
      void this.handle(req, res);
    });
  }

  async start(): Promise<void> {
    await new Promise<void>((resolve) => {
      this.server.listen(0, '127.0.0.1', () => {
        const addr = this.server.address() as AddressInfo;
        this.baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.server.close((err) => (err ? reject(err) : resolve()));
    });
  }

  resetRequestLog(): void {
    this.requests = [];
  }

  get writeRequests(): RecordedRequest[] {
    return this.requests.filter((r) => r.method !== 'GET' && r.method !== 'HEAD');
  }

  private async readBody(req: http.IncomingMessage): Promise<unknown> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    if (chunks.length === 0) return undefined;
    const text = Buffer.concat(chunks).toString('utf8');
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  private sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(payload));
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const method = (req.method ?? 'GET').toUpperCase();
    const fullUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = fullUrl.pathname;
    const body = await this.readBody(req);

    this.requests.push({ method, path: `${pathname}${fullUrl.search}`, body });

    // Auth check
    if (req.headers.authorization !== 'Bearer test-admin-token') {
      this.sendJson(res, 401, { errors: [{ message: 'Unauthorized' }] });
      return;
    }

    // ---- Main Data-Source Collections (`/api/collections:*` ONLY, never `/api/dataSources/main/collections:create`) ----
    if (pathname.startsWith('/api/dataSources/main/collections')) {
      this.sendJson(res, 400, {
        errors: [
          {
            message:
              'Wrong endpoint: must use /api/collections:* (not /api/dataSources/main/collections:*) for main data source!',
          },
        ],
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/collections:list') {
      this.sendJson(res, 200, { data: Array.from(this.collections.values()) });
      return;
    }

    if (method === 'POST' && pathname === '/api/collections:create') {
      const payload = body as Record<string, unknown>;
      if (payload.from !== 'db2cm') {
        this.sendJson(res, 400, {
          errors: [{ message: 'Expected from: "db2cm" on /api/collections:create' }],
        });
        return;
      }
      const name = String(payload.name);
      const record: ExistingCollectionRecord = {
        name,
        title: String(payload.title ?? name),
        fields: Array.isArray(payload.fields)
          ? (payload.fields as ExistingCollectionRecord['fields'])
          : [],
      };
      this.collections.set(name, record);
      this.sendJson(res, 200, { data: record });
      return;
    }

    const fieldListMatch = pathname.match(/^\/api\/collections\/([^/]+)\/fields:list$/);
    if (method === 'GET' && fieldListMatch) {
      const colName = decodeURIComponent(fieldListMatch[1]);
      const col = this.collections.get(colName);
      if (!col) {
        this.sendJson(res, 404, { errors: [{ message: `Collection not found: ${colName}` }] });
        return;
      }
      this.sendJson(res, 200, { data: col.fields ?? [] });
      return;
    }

    const fieldCreateMatch = pathname.match(/^\/api\/collections\/([^/]+)\/fields:create$/);
    if (method === 'POST' && fieldCreateMatch) {
      const colName = decodeURIComponent(fieldCreateMatch[1]);
      const col = this.collections.get(colName);
      if (!col) {
        this.sendJson(res, 404, { errors: [{ message: `Collection not found: ${colName}` }] });
        return;
      }
      const field = body as { name: string; type?: string; interface?: string };
      col.fields = [...(col.fields ?? []), field];
      this.sendJson(res, 200, { data: field });
      return;
    }

    // ---- Themes & System Settings ----
    if (method === 'GET' && pathname === '/api/themeConfig:list') {
      this.sendJson(res, 200, { data: Array.from(this.themes.values()) });
      return;
    }

    if (method === 'POST' && pathname === '/api/themeConfig:create') {
      const id = this.nextThemeId++;
      const payload = body as Record<string, unknown>;
      const record: ExistingThemeRecord = {
        id,
        optional: Boolean(payload.optional ?? true),
        isBuiltIn: Boolean(payload.isBuiltIn ?? false),
        config: (payload.config ?? {}) as ExistingThemeRecord['config'],
      };
      this.themes.set(id, record);
      this.sendJson(res, 200, { data: record });
      return;
    }

    if (method === 'POST' && pathname === '/api/themeConfig:destroy') {
      const id = Number(fullUrl.searchParams.get('filterByTk'));
      this.themes.delete(id);
      this.sendJson(res, 200, { data: { deleted: id } });
      return;
    }

    if (method === 'GET' && pathname === '/api/systemSettings:get') {
      this.sendJson(res, 200, { data: structuredClone(this.systemSettings) });
      return;
    }

    if (method === 'POST' && pathname === '/api/systemSettings:update') {
      const payload = body as Record<string, unknown>;
      this.systemSettings = {
        ...this.systemSettings,
        ...payload,
        options:
          payload.options && typeof payload.options === 'object'
            ? (payload.options as SystemSettingsRecord['options'])
            : this.systemSettings.options,
      };
      this.sendJson(res, 200, { data: structuredClone(this.systemSettings) });
      return;
    }

    // ---- Desktop Routes ----
    if (method === 'GET' && pathname === '/api/desktopRoutes:list') {
      this.sendJson(res, 200, { data: Array.from(this.routes.values()) });
      return;
    }

    if (method === 'POST' && pathname === '/api/desktopRoutes:create') {
      const id = this.nextRouteId++;
      const payload = body as Record<string, unknown>;
      const record: DesktopRouteRecord = {
        id,
        parentId: (payload.parentId as number | null | undefined) ?? null,
        title: String(payload.title ?? ''),
        type: payload.type as DesktopRouteRecord['type'],
        icon: payload.icon as string | undefined,
        schemaUid: payload.schemaUid as string | undefined,
        menuSchemaUid: payload.menuSchemaUid as string | undefined,
        enableTabs: Boolean(payload.enableTabs),
        enableHeader: Boolean(payload.enableHeader),
        hidden: Boolean(payload.hidden),
        options: payload.options as Record<string, unknown> | undefined,
      };
      this.routes.set(id, record);
      this.sendJson(res, 200, { data: record });
      return;
    }

    if (method === 'POST' && pathname === '/api/desktopRoutes:destroy') {
      const id = Number(fullUrl.searchParams.get('filterByTk'));
      this.routes.delete(id);
      for (const routeSet of this.roleRoutes.values()) {
        routeSet.delete(id);
      }
      this.sendJson(res, 200, { data: { deleted: id } });
      return;
    }

    // ---- UI Schemas ----
    const getSchemaMatch = pathname.match(/^\/api\/uiSchemas:getJsonSchema\/([^/]+)$/);
    if (method === 'GET' && getSchemaMatch) {
      const uid = decodeURIComponent(getSchemaMatch[1]);
      const found = this.uiSchemas.get(uid);
      if (!found) {
        this.sendJson(res, 200, { data: null });
        return;
      }
      this.sendJson(res, 200, { data: found });
      return;
    }

    if (method === 'POST' && pathname === '/api/uiSchemas:insert') {
      const schema = body as NocoBaseUiSchemaNode;
      const incomingUids = collectSchemaUids(schema);
      // Faithfully emulate Postgres uiSchemas PK uniqueness: reject duplicate x-uid inserts!
      for (const uid of incomingUids) {
        if (this.uiSchemas.has(uid)) {
          this.sendJson(res, 409, {
            errors: [{ message: `Duplicate x-uid primary key violation: ${uid}` }],
          });
          return;
        }
      }
      const indexSubtree = (node: NocoBaseUiSchemaNode): void => {
        if (node['x-uid']) {
          this.uiSchemas.set(node['x-uid'], node);
        }
        if (node.properties) {
          for (const child of Object.values(node.properties)) {
            indexSubtree(child);
          }
        }
      };
      indexSubtree(structuredClone(schema));
      this.sendJson(res, 200, { data: schema });
      return;
    }

    const insertAdjMatch = pathname.match(/^\/api\/uiSchemas:insertAdjacent\/([^/]+)$/);
    if (method === 'POST' && insertAdjMatch) {
      const targetUid = decodeURIComponent(insertAdjMatch[1]);
      const payload = body as { schema: NocoBaseUiSchemaNode };
      const target = this.uiSchemas.get(targetUid);
      if (!target) {
        this.sendJson(res, 404, { errors: [{ message: `Schema target not found: ${targetUid}` }] });
        return;
      }
      const incomingUids = collectSchemaUids(payload.schema);
      for (const uid of incomingUids) {
        if (this.uiSchemas.has(uid)) {
          this.sendJson(res, 409, {
            errors: [{ message: `Duplicate x-uid primary key violation on insertAdjacent: ${uid}` }],
          });
          return;
        }
      }
      const cloned = structuredClone(payload.schema);
      target.properties = target.properties ?? {};
      const key = cloned['x-uid'] ?? `child_${Object.keys(target.properties).length}`;
      target.properties[key] = cloned;
      const indexSubtree = (node: NocoBaseUiSchemaNode): void => {
        if (node['x-uid']) {
          this.uiSchemas.set(node['x-uid'], node);
        }
        if (node.properties) {
          for (const child of Object.values(node.properties)) {
            indexSubtree(child);
          }
        }
      };
      indexSubtree(cloned);
      this.sendJson(res, 200, { data: payload.schema });
      return;
    }

    const removeSchemaMatch = pathname.match(/^\/api\/uiSchemas:remove\/([^/]+)$/);
    if (method === 'POST' && removeSchemaMatch) {
      const uid = decodeURIComponent(removeSchemaMatch[1]);
      const existing = this.uiSchemas.get(uid);
      if (existing) {
        for (const childUid of collectSchemaUids(existing)) {
          this.uiSchemas.delete(childUid);
        }
      }
      this.uiSchemas.delete(uid);
      this.sendJson(res, 200, { data: { removed: uid } });
      return;
    }

    // ---- Role Desktop Routes ----
    const roleListMatch = pathname.match(/^\/api\/roles\/([^/]+)\/desktopRoutes:list$/);
    if (method === 'GET' && roleListMatch) {
      const roleName = decodeURIComponent(roleListMatch[1]);
      const ids = this.roleRoutes.get(roleName) ?? new Set<number>();
      const rows = Array.from(ids)
        .map((id) => this.routes.get(id))
        .filter((r): r is DesktopRouteRecord => Boolean(r));
      this.sendJson(res, 200, { data: rows });
      return;
    }

    const roleAddMatch = pathname.match(/^\/api\/roles\/([^/]+)\/desktopRoutes:add$/);
    if (method === 'POST' && roleAddMatch) {
      const roleName = decodeURIComponent(roleAddMatch[1]);
      if (roleName === 'root') {
        this.sendJson(res, 400, {
          errors: [{ message: 'Should not call desktopRoutes:add for implicit root role' }],
        });
        return;
      }
      const payload = body as { tk?: Array<number | string>; values?: unknown };
      // Faithfully emulate NocoBase 2.2.57 belongsToMany :add rejecting `{ values }` with HTTP 500
      if ('values' in payload || !Array.isArray(payload.tk)) {
        this.sendJson(res, 500, {
          errors: [{ message: 'invalid input syntax for type bigint: "[object Object]"' }],
        });
        return;
      }
      const set = this.roleRoutes.get(roleName) ?? new Set<number>();
      for (const id of payload.tk) {
        set.add(Number(id));
      }
      this.roleRoutes.set(roleName, set);
      this.sendJson(res, 200, { data: { ok: true } });
      return;
    }

    this.sendJson(res, 404, { errors: [{ message: `Unhandled mock endpoint: ${method} ${pathname}` }] });
  }
}

describe('CLI Argument Parser & Client Safety Guards', () => {
  it('parses CLI flags cleanly and reads NOCOBASE_BASE_URL / NOCOBASE_TOKEN from env only', () => {
    const { help, options } = parseCliArgs(
      ['--dry-run', '--only', 'theme,routes', '--role', 'rd_builder,root', '--json'],
      {
        NOCOBASE_BASE_URL: 'https://nocobase.example.test',
        NOCOBASE_TOKEN: 'env-token-123',
      },
    );

    expect(help).toBe(false);
    expect(options.baseUrl).toBe('https://nocobase.example.test');
    expect(options.token).toBe('env-token-123');
    expect(options.dryRun).toBe(true);
    expect(options.verifyOnly).toBe(false);
    expect(options.reset).toBe(false);
    expect(options.only).toEqual(['theme', 'routes']);
    expect(options.roles).toEqual(['rd_builder', 'root']);
    expect(options.json).toBe(true);
  });

  it('rejects unknown CLI flags or invalid --only scopes', () => {
    expect(() => parseCliArgs(['--only', 'invalid'], {})).toThrow(/Invalid --only scope/);
    expect(() => parseCliArgs(['--unknown-flag'], {})).toThrow(/Unknown CLI argument/);
  });

  it('hard-blocks write requests in readOnly mode and hard-blocks destructive collection destroy always', async () => {
    const readOnlyClient = new NocoBaseRestClient({
      baseUrl: 'http://127.0.0.1:1',
      token: 'x',
      readOnly: true,
    });
    await expect(readOnlyClient.createTheme({ config: {} })).rejects.toThrow(ReadOnlyViolationError);

    const writableClient = new NocoBaseRestClient({
      baseUrl: 'http://127.0.0.1:1',
      token: 'x',
      readOnly: false,
    });
    await expect(
      writableClient.request('POST', '/api/collections:destroy?filterByTk=rd_plm_parts'),
    ).rejects.toThrow(DestructiveMutationBlockedError);
    await expect(
      writableClient.request('POST', '/api/fields:destroy?filterByTk=sap_code'),
    ).rejects.toThrow(DestructiveMutationBlockedError);
    await expect(
      writableClient.request('POST', '/api/collections/rd_plm_parts/fields:destroy?filterByTk=sap_code'),
    ).rejects.toThrow(DestructiveMutationBlockedError);
    await expect(
      writableClient.request('POST', '/api/dataSources/main/collections:destroy?filterByTk=rd_plm_parts'),
    ).rejects.toThrow(DestructiveMutationBlockedError);
    // Leading-slashless, double-slash, and relative paths MUST also be normalized & blocked
    await expect(
      writableClient.request('POST', 'collections:destroy?filterByTk=rd_plm_parts'),
    ).rejects.toThrow(DestructiveMutationBlockedError);
    await expect(
      writableClient.request('POST', '//api///collections:destroy?filterByTk=rd_plm_parts'),
    ).rejects.toThrow(DestructiveMutationBlockedError);
    await expect(
      writableClient.request('POST', 'fields:destroy?filterByTk=sap_code'),
    ).rejects.toThrow(DestructiveMutationBlockedError);
  });
});

describe('Full Bootstrap Integration Against Local Mock NocoBase 2.2.57 Server', () => {
  let mockServer: MockNocoBaseServer;

  beforeEach(async () => {
    mockServer = new MockNocoBaseServer();
    await mockServer.start();
  });

  afterEach(async () => {
    await mockServer.stop();
  });

  it('--dry-run and --verify-only make ZERO write requests (POST/PUT/PATCH/DELETE)', async () => {
    const drySummary = await runBootstrap({
      baseUrl: mockServer.baseUrl,
      token: 'test-admin-token',
      dryRun: true,
      verifyOnly: false,
      reset: false,
      only: ['metadata', 'theme', 'routes'],
      roles: ['rd_builder', 'root'],
      json: false,
    });

    expect(drySummary.ok).toBe(true);
    expect(drySummary.mode).toBe('dry-run');
    expect(drySummary.counts.plannedCreate).toBeGreaterThan(0);
    expect(mockServer.writeRequests).toHaveLength(0);

    mockServer.resetRequestLog();

    const verifyBefore = await runBootstrap({
      baseUrl: mockServer.baseUrl,
      token: 'test-admin-token',
      dryRun: false,
      verifyOnly: true,
      reset: false,
      only: ['metadata', 'theme', 'routes'],
      roles: ['rd_builder', 'root'],
      json: false,
    });

    expect(verifyBefore.ok).toBe(false);
    expect(verifyBefore.mode).toBe('verify-only');
    expect(verifyBefore.counts.missing).toBeGreaterThan(0);
    expect(mockServer.writeRequests).toHaveLength(0);
  });

  it('1st run creates metadata/themes/7 routes/schemas/role grants; 2nd run is 100% idempotent with 0 writes', async () => {
    // 1st run (apply)
    const first = await runBootstrap({
      baseUrl: mockServer.baseUrl,
      token: 'test-admin-token',
      dryRun: false,
      verifyOnly: false,
      reset: false,
      only: ['metadata', 'theme', 'routes'],
      roles: ['rd_builder', 'root'],
      json: false,
    });

    expect(first.ok).toBe(true);
    expect(first.counts.created).toBeGreaterThan(0);

    // Verify ZERO destroy/remove calls on default non-reset run
    const destroyCalls = mockServer.requests.filter(
      (r) => r.path.includes(':destroy') || r.path.includes(':remove'),
    );
    expect(destroyCalls).toHaveLength(0);

    // Verify collection registration used `/api/collections:create` with `from: "db2cm"` & `autoCreate: false`
    // and NEVER called `/api/dataSources/main/collections:create`!
    const wrongDataSourceCalls = mockServer.requests.filter((r) =>
      r.path.includes('/api/dataSources/main/collections'),
    );
    expect(wrongDataSourceCalls).toHaveLength(0);

    const collectionCreates = mockServer.writeRequests.filter(
      (r) => r.path === '/api/collections:create',
    );
    expect(collectionCreates).toHaveLength(9); // 9 newly registered collections (rd_projects already existed)
    for (const req of collectionCreates) {
      const body = req.body as Record<string, unknown>;
      expect(body.from).toBe('db2cm');
      expect(body.autoCreate).toBe(false);
    }

    const fieldCreates = mockServer.writeRequests.filter((r) =>
      /^\/api\/collections\/[^/]+\/fields:create$/.test(r.path),
    );
    expect(fieldCreates).toHaveLength(1); // 1 missing field on pre-existing rd_projects
    expect((fieldCreates[0].body as Record<string, unknown>).autoCreate).toBe(false);

    // Verify all 10 collections, 2 themes, 1 group + 7 pages + 13 tabs (+ 1 legacy route = 22 routes)
    expect(mockServer.collections.size).toBe(10);
    expect(mockServer.themes.size).toBe(2);

    // Verify SoundWorkbench 2.0 Light was activated as default theme via systemSettings:update
    // while preserving all pre-existing systemSettings.options keys!
    const lightTheme = Array.from(mockServer.themes.values()).find(
      (t) => t.config?.name === 'SoundWorkbench 2.0 Light',
    )!;
    expect(lightTheme).toBeDefined();
    expect(mockServer.systemSettings.options?.themeId).toBe(lightTheme.id);
    expect(mockServer.systemSettings.options?.customBrandFlag).toBe(true);
    expect(mockServer.systemSettings.options?.enabledLanguages).toEqual(['zh-CN', 'en-US']);

    const totalTabs = WORKBENCH_V2_PAGES.reduce((sum, p) => sum + (p.tabs?.length ?? 0), 0);
    expect(totalTabs).toBe(13);
    // 1 legacy + 1 group + 7 pages + 13 tabs = 22
    expect(mockServer.routes.size).toBe(1 + 1 + 7 + totalTabs);
    // Legacy route untouched
    expect(mockServer.routes.get(1)?.title).toBe('遗留自定义页面');

    // Verify `:add` used `{ tk: [...] }` (never `{ values }`), granted `rd_builder`, and skipped `root`!
    const roleAddCalls = mockServer.writeRequests.filter((r) =>
      r.path.includes('/desktopRoutes:add'),
    );
    expect(roleAddCalls).toHaveLength(1);
    expect(roleAddCalls[0].path).toBe('/api/roles/rd_builder/desktopRoutes:add');
    expect(roleAddCalls[0].body).toEqual({ tk: expect.any(Array) });
    expect((roleAddCalls[0].body as { tk: number[] }).tk).toHaveLength(21);
    expect(mockServer.roleRoutes.get('rd_builder')?.size).toBe(22);
    // root was intentionally skipped (still only its seeded route id=1 in mock)
    expect(mockServer.roleRoutes.get('root')?.size).toBe(1);

    // 2nd run: 100% idempotent — ZERO write requests!
    mockServer.resetRequestLog();
    const second = await runBootstrap({
      baseUrl: mockServer.baseUrl,
      token: 'test-admin-token',
      dryRun: false,
      verifyOnly: false,
      reset: false,
      only: ['metadata', 'theme', 'routes'],
      roles: ['rd_builder', 'root'],
      json: false,
    });

    expect(second.ok).toBe(true);
    expect(second.counts.created).toBe(0);
    expect(second.counts.resetRecreated).toBe(0);
    expect(second.counts.skipped).toBeGreaterThan(0);
    expect(mockServer.writeRequests).toHaveLength(0);

    // --verify-only after bootstrap passes cleanly with 0 missing and 0 writes
    mockServer.resetRequestLog();
    const verifyAfter = await runBootstrap({
      baseUrl: mockServer.baseUrl,
      token: 'test-admin-token',
      dryRun: false,
      verifyOnly: true,
      reset: false,
      only: ['metadata', 'theme', 'routes'],
      roles: ['rd_builder', 'root'],
      json: false,
    });

    expect(verifyAfter.ok).toBe(true);
    expect(verifyAfter.counts.missing).toBe(0);
    expect(verifyAfter.counts.verified).toBeGreaterThan(0);
    expect(mockServer.writeRequests).toHaveLength(0);
  });

  it('--reset rebuilds ONLY Workbench 2.0 themes/routes/schemas and NEVER touches collections or legacy routes', async () => {
    await runBootstrap({
      baseUrl: mockServer.baseUrl,
      token: 'test-admin-token',
      dryRun: false,
      verifyOnly: false,
      reset: false,
      only: ['metadata', 'theme', 'routes'],
      roles: ['rd_builder', 'root'],
      json: false,
    });

    mockServer.resetRequestLog();

    const resetRun = await runBootstrap({
      baseUrl: mockServer.baseUrl,
      token: 'test-admin-token',
      dryRun: false,
      verifyOnly: false,
      reset: true,
      only: ['metadata', 'theme', 'routes'],
      roles: ['rd_builder', 'root'],
      json: false,
    });

    expect(resetRun.ok).toBe(true);
    expect(resetRun.counts.resetRecreated).toBeGreaterThan(0);

    // Collections were NEVER destroyed or touched destructively!
    const collectionDestroys = mockServer.requests.filter(
      (r) => r.path.includes('collections:destroy') || r.path.includes('fields:destroy'),
    );
    expect(collectionDestroys).toHaveLength(0);
    expect(mockServer.collections.size).toBe(10);

    // Legacy user route (id=1) is completely preserved!
    expect(mockServer.routes.get(1)?.schemaUid).toBe('legacy-user-custom-page');
    // All Workbench 2.0 themes & routes are rebuilt cleanly
    expect(mockServer.themes.size).toBe(2);
    expect(mockServer.routes.size).toBe(22);

    // Single-view page grids (rd-v2-flow, rd-v2-planning) must NEVER be double-inserted via uiSchemas:insert
    const uiInsertCalls = mockServer.writeRequests.filter((r) => r.path === '/api/uiSchemas:insert');
    const insertedUids = uiInsertCalls.flatMap((r) =>
      collectSchemaUids(r.body as NocoBaseUiSchemaNode),
    );
    expect(insertedUids.filter((u) => u === 'swb-rd-v2-flow-grid')).toHaveLength(1);
    expect(insertedUids.filter((u) => u === 'swb-rd-v2-planning-grid')).toHaveLength(1);
    // And their child block rows were attached cleanly via insertAdjacent
    expect(
      Object.keys(mockServer.uiSchemas.get('swb-rd-v2-flow-grid')?.properties ?? {}),
    ).toHaveLength(1);
    expect(
      Object.keys(mockServer.uiSchemas.get('swb-rd-v2-planning-grid')?.properties ?? {}),
    ).toHaveLength(1);
  });

  it('--only scopes execution strictly to the requested phase and --role grants custom roles', async () => {
    // Only theme: should create 2 themes and 0 collections/routes
    const themeOnly = await runBootstrap({
      baseUrl: mockServer.baseUrl,
      token: 'test-admin-token',
      dryRun: false,
      verifyOnly: false,
      reset: false,
      only: ['theme'],
      roles: ['rd_builder'],
      json: false,
    });
    expect(themeOnly.ok).toBe(true);
    expect(mockServer.themes.size).toBe(2);
    expect(mockServer.collections.size).toBe(1); // still only pre-seeded rd_projects
    expect(mockServer.routes.size).toBe(1); // still only pre-seeded legacy route

    // Only routes with custom role 'plm_viewer'
    mockServer.roleRoutes.set('plm_viewer', new Set());
    const routesOnly = await runBootstrap({
      baseUrl: mockServer.baseUrl,
      token: 'test-admin-token',
      dryRun: false,
      verifyOnly: false,
      reset: false,
      only: ['routes'],
      roles: ['plm_viewer'],
      json: false,
    });
    expect(routesOnly.ok).toBe(true);
    expect(mockServer.routes.size).toBe(22);
    expect(mockServer.roleRoutes.get('plm_viewer')?.size).toBe(21);
    expect(mockServer.collections.size).toBe(1); // metadata still untouched
  });

  it('--reset --dry-run makes ZERO writes and reports existing Workbench 2.0 routes/grids/themes as planned_create (would-recreate)', async () => {
    await runBootstrap({
      baseUrl: mockServer.baseUrl,
      token: 'test-admin-token',
      dryRun: false,
      verifyOnly: false,
      reset: false,
      only: ['metadata', 'theme', 'routes'],
      roles: ['rd_builder', 'root'],
      json: false,
    });

    mockServer.resetRequestLog();

    const dryReset = await runBootstrap({
      baseUrl: mockServer.baseUrl,
      token: 'test-admin-token',
      dryRun: true,
      verifyOnly: false,
      reset: true,
      only: ['metadata', 'theme', 'routes'],
      roles: ['rd_builder', 'root'],
      json: false,
    });

    expect(dryReset.ok).toBe(true);
    expect(dryReset.mode).toBe('dry-run');
    expect(mockServer.writeRequests).toHaveLength(0);

    // Every theme, systemSettings.options.themeId, route, grid, and non-root role step
    // should be planned_create (NOT skipped!); root role stays skipped (implicit full access).
    const nonMetaSteps = dryReset.steps.filter((s) => s.phase !== 'metadata');
    expect(nonMetaSteps.length).toBeGreaterThan(0);
    for (const step of nonMetaSteps) {
      if (step.phase === 'roles' && step.target === 'root') {
        expect(step.outcome).toBe('skipped');
        continue;
      }
      expect(step.outcome, `Step ${step.phase}:${step.target} should be planned_create under --reset --dry-run`).toBe(
        'planned_create',
      );
      expect(step.detail).toContain('--reset');
    }

    // Metadata stays skipped because --reset NEVER touches collections!
    const metaSteps = dryReset.steps.filter((s) => s.phase === 'metadata');
    expect(metaSteps.every((s) => s.outcome === 'skipped')).toBe(true);
  });

  it('non-reset idempotent mode preserves WYSIWYG user edits (does NOT re-insert rows intentionally removed by a user)', async () => {
    await runBootstrap({
      baseUrl: mockServer.baseUrl,
      token: 'test-admin-token',
      dryRun: false,
      verifyOnly: false,
      reset: false,
      only: ['metadata', 'theme', 'routes'],
      roles: ['rd_builder', 'root'],
      json: false,
    });

    // Simulate a user removing a block row from the projects table tab in NocoBase WYSIWYG UI
    const projectsTableGrid = mockServer.uiSchemas.get('swb-rd-v2-projects-tab-table')!;
    expect(projectsTableGrid).toBeDefined();
    const originalKeys = Object.keys(projectsTableGrid.properties ?? {});
    expect(originalKeys.length).toBe(2);
    const removedRowKey = originalKeys[0];
    delete projectsTableGrid.properties![removedRowKey];

    mockServer.resetRequestLog();

    const secondRun = await runBootstrap({
      baseUrl: mockServer.baseUrl,
      token: 'test-admin-token',
      dryRun: false,
      verifyOnly: false,
      reset: false,
      only: ['routes'],
      roles: ['rd_builder', 'root'],
      json: false,
    });

    expect(secondRun.ok).toBe(true);
    expect(mockServer.writeRequests).toHaveLength(0);
    expect(Object.keys(projectsTableGrid.properties ?? {})).toEqual(originalKeys.slice(1));
  });
});
