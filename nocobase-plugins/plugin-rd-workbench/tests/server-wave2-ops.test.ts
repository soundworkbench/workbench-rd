import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@nocobase/database', () => ({
  defineCollection: (c: any) => c,
}));

import { RD_WORKBENCH_COLLECTIONS } from '../src/server/collections';
import {
  bulkImportAvlSuppliers,
  bulkImportComplianceCerts,
  createWave2OpsActions,
  MAX_AVL_IMPORT_ROWS,
  MAX_CERT_IMPORT_ROWS,
  WAVE2_OPS_ACTION_NAMES,
  Wave2OpsError,
} from '../src/server/wave2-ops/index';

const CERT_ACTOR = { userId: 'u-qa-1', name: '质量合规负责人', roles: ['quality_admin'] };
const AVL_ACTOR = { userId: 'u-proc-1', name: '采购主数据负责人', roles: ['procurement_admin'] };

function matchesWhere(row: Record<string, any>, where?: Record<string, any>): boolean {
  if (!where) return true;
  for (const [k, v] of Object.entries(where)) {
    if (row[k] !== v) return false;
  }
  return true;
}

function createInMemoryDb(options: { withRolesUsers?: boolean } = {}) {
  const collections = new Map<string, any>();
  const tables = new Map<string, Array<Record<string, any>>>();
  let autoId = 1;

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
      async findAll(opts: Record<string, any> = {}) {
        const rows = getRows().filter((r) => matchesWhere(r, opts.where));
        return rows.map(wrap);
      },
      async findOne(opts: Record<string, any> = {}) {
        const found = getRows().find((r) => matchesWhere(r, opts.where));
        return found ? wrap(found) : null;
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
      async update(values: Record<string, any>, opts: Record<string, any> = {}) {
        let count = 0;
        const rows = getRows();
        for (let i = 0; i < rows.length; i++) {
          if (matchesWhere(rows[i]!, opts.where)) {
            rows[i] = { ...rows[i]!, ...structuredClone(values), updatedAt: new Date() };
            count++;
          }
        }
        return [count];
      },
    };
  }

  const db: any = {
    sequelize: {
      getDialect: () => 'memory',
      async transaction(fn: (tx: any) => Promise<any>) {
        return fn({ LOCK: { UPDATE: 'UPDATE' } });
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
    _rows(name: string) {
      if (!tables.has(name)) tables.set(name, []);
      return tables.get(name)!;
    },
  };

  for (const def of RD_WORKBENCH_COLLECTIONS) {
    db.collection(def);
  }
  if (options.withRolesUsers) {
    db.collection({ name: 'rolesUsers', fields: [] });
  }
  return db;
}

describe('Wave 2 Track C: Compliance Certs & Procurement AVL Bulk Import Security & Integrity', () => {
  let db: any;
  const fixedNowMs = Date.parse('2026-12-10T00:00:00.000Z');

  beforeEach(() => {
    db = createInMemoryDb();
  });

  it('[P1-3] preserves existing file_id and note when CSV update omits those columns, and computes 90-day alert accurately', async () => {
    const certCol = db.getCollection('rd_plm_compliance_certs').model;
    await certCol.create({
      cert_no: 'EX-2025-001',
      cert_type: '防爆Ex',
      material: '7019998265',
      product_name: 'LAB7379 旧版本',
      authority: '国家防爆中心',
      issued_at: new Date('2025-01-01T00:00:00.000Z'),
      expires_at: new Date('2027-01-01T00:00:00.000Z'),
      safety_critical: true,
      status: 'valid',
      file_id: 'VAULT-CERT-9988',
      note: '既有重要防爆认证附件说明',
    });

    // Template CSV intentionally omits fileId and note columns
    const csvWithoutFileOrNote = [
      'certNo,certType,material,productName,authority,issuedAt,expiresAt,safetyCritical',
      'EX-2025-001,防爆Ex,7019998265,LAB7379 测量设备,示例实验室,2025-01-01,2027-02-01,true',
      'MET-2026-009,计量型式批准,7019999046,LAB7150 示例仪表,示例机构,2025-06-01,2030-05-31,false',
    ].join('\n');

    const commit = await bulkImportComplianceCerts(
      db,
      { csvText: csvWithoutFileOrNote, dryRun: false },
      CERT_ACTOR,
      fixedNowMs,
    );
    expect(commit.committedCount).toBe(2);
    expect(commit.expiringSoonCount).toBe(1);

    const updatedEx = db._rows('rd_plm_compliance_certs').find((r: any) => r.cert_no === 'EX-2025-001');
    expect(updatedEx.status).toBe('expiring_soon');
    expect(updatedEx.file_id).toBe('VAULT-CERT-9988'); // PRESERVED!
    expect(updatedEx.note).toBe('既有重要防爆认证附件说明'); // PRESERVED!
  });

  it('[P0-2] blocks CSV formula/DDE injection (=, +, -, @, \\t, \\r, leading-space =) in both CSV and JSON payloads', async () => {
    const partCol = db.getCollection('rd_plm_parts').model;
    await partCol.create({
      sap_code: '7039999763',
      name: 'BOARD 底板',
      avl_json: [],
      history_json: [],
    });

    const payloads = [
      "sapCode,vendor,role,mpn,status,note\n7039999763,=DEMO(1),主,MPN-1,approved,ok",
      'sapCode,vendor,role,mpn,status,note\n7039999763,供应商A,主,MPN-1,approved," =HYPERLINK(\\"https://example.invalid\\")"',
      'sapCode,vendor,role,mpn,status,note\n7039999763,\t=1+1,主,MPN-1,approved,ok',
      'sapCode,vendor,role,mpn,status,note\n7039999763,+1+1,主,MPN-1,approved,ok',
      'sapCode,vendor,role,mpn,status,note\n7039999763,-2+3,主,MPN-1,approved,ok',
      'sapCode,vendor,role,mpn,status,note\n7039999763,@SUM(1+1),主,MPN-1,approved,ok',
    ];

    for (const csvText of payloads) {
      await expect(
        bulkImportAvlSuppliers(db, { csvText, dryRun: true }, AVL_ACTOR, fixedNowMs),
      ).rejects.toMatchObject({
        code: 'CSV_FORMULA_INJECTION_DETECTED',
        status: 400,
      });
    }

    // Also block in compliance certs JSON rows
    await expect(
      bulkImportComplianceCerts(
        db,
        {
          dryRun: true,
          rows: [
            {
              certNo: 'EX-2026-001',
              certType: '防爆Ex',
              material: '7019998265',
              productName: 'LAB7379',
              authority: '国家防爆中心',
              issuedAt: '2025-01-01',
              expiresAt: '2028-01-01',
              note: ' =IMPORTXML("https://example.invalid","/")',
            },
          ],
        },
        CERT_ACTOR,
        fixedNowMs,
      ),
    ).rejects.toMatchObject({
      code: 'CSV_FORMULA_INJECTION_DETECTED',
      status: 400,
    });
  });

  it('[P0-3 & P2-2] blocks floor/unit/tax prices, EN compound keys, cell prices/landlines/contacts, empty/extra CSV columns, and dual rows+csvText', async () => {
    const partCol = db.getCollection('rd_plm_parts').model;
    await partCol.create({
      sap_code: '7039999763',
      name: 'BOARD 底板',
      avl_json: [],
      history_json: [],
    });

    // 1. Forbidden CN headers including 底价 / 目标价 / 含税 / 未税 / 折扣
    for (const cnCol of ['底价', '目标价', '协议价', '含税', '未税', '折扣', '总价']) {
      const csv = `sapCode,vendor,role,mpn,status,${cnCol}\n7039999763,供应商A,主,MPN-1,approved,100`;
      await expect(
        bulkImportAvlSuppliers(db, { csvText: csv, dryRun: true }, AVL_ACTOR, fixedNowMs),
      ).rejects.toMatchObject({ code: 'FORBIDDEN_PII_OR_PRICE_FIELD', status: 400 });
    }

    // 2. Forbidden EN compound headers
    for (const enCol of [
      'floor_price',
      'unitPrice',
      'price_usd',
      'cost_usd',
      'vendor_phone',
      'supplier_email',
      'sales_contact',
    ]) {
      const csv = `sapCode,vendor,role,mpn,status,${enCol}\n7039999763,供应商A,主,MPN-1,approved,val`;
      await expect(
        bulkImportAvlSuppliers(db, { csvText: csv, dryRun: true }, AVL_ACTOR, fixedNowMs),
      ).rejects.toMatchObject({ code: 'FORBIDDEN_PII_OR_PRICE_FIELD', status: 400 });
    }

    // 3. Price/currency/landline/contact embedded in cell text (note)
    const badNotes = [
      '含税单价 ¥128.50',
      '底价 115 元',
      '参考 USD 18.5 供货',
      ['座机 ', '0571', '-', '88889999'].join(''),
      '联系人：采购接口',
      `对接 ${['139', '0013', '9000'].join('')}`,
      `联系 ${['demo', '@example.com'].join('')}`,
    ];
    for (const note of badNotes) {
      await expect(
        bulkImportAvlSuppliers(
          db,
          {
            dryRun: true,
            rows: [
              {
                sapCode: '7039999763',
                vendor: '供应商A',
                role: '主',
                status: 'approved',
                note,
              },
            ],
          },
          AVL_ACTOR,
          fixedNowMs,
        ),
      ).rejects.toMatchObject({ code: 'FORBIDDEN_PII_OR_PRICE_FIELD', status: 400 });
    }

    // 4. Empty CSV header & extra unnamed trailing column
    await expect(
      bulkImportAvlSuppliers(
        db,
        { csvText: 'sapCode,vendor,,status\n7039999763,供应商A,100,approved', dryRun: true },
        AVL_ACTOR,
        fixedNowMs,
      ),
    ).rejects.toMatchObject({ code: 'INVALID_CSV_STRUCTURE', status: 400 });

    await expect(
      bulkImportAvlSuppliers(
        db,
        {
          csvText: 'sapCode,vendor,role,status\n7039999763,供应商A,主,approved,hidden_extra_col',
          dryRun: true,
        },
        AVL_ACTOR,
        fixedNowMs,
      ),
    ).rejects.toMatchObject({ code: 'INVALID_CSV_STRUCTURE', status: 400 });

    // 5. P2-2: Dual-source rows + csvText rejected
    await expect(
      bulkImportAvlSuppliers(
        db,
        {
          dryRun: true,
          rows: [{ sapCode: '7039999763', vendor: '供应商A', role: '主', status: 'approved' }],
          csvText: 'sapCode,vendor,role,status\n7039999763,供应商A,主,approved',
        },
        AVL_ACTOR,
        fixedNowMs,
      ),
    ).rejects.toMatchObject({ code: 'INVALID_BULK_IMPORT_INPUT', status: 400 });
  });

  it('[P1-3] locks target part inside transaction and merges against latest concurrent avl_json without touching unrelated parts', async () => {
    const partCol = db.getCollection('rd_plm_parts');
    await partCol.model.create({
      sap_code: '7039999763',
      name: 'BOARD 主控底板 PCBA',
      rev: 'B.1',
      avl_json: [{ vendor: '既有主力厂A', role: '主', mpn: 'OLD-1', status: 'approved' }],
      history_json: [],
    });
    await partCol.model.create({
      sap_code: '7039999001',
      name: '未参与本次导入的无关物料',
      rev: 'A.1',
      avl_json: [{ vendor: '原厂独供', role: '主', mpn: 'KEEP-ME', status: 'approved' }],
      history_json: [],
    });

    // Simulate concurrent approval injecting another supplier right before transaction lock reads the row
    const origFindOne = partCol.model.findOne.bind(partCol.model);
    const lockOptionsSeen: any[] = [];
    partCol.model.findOne = async (opts: any) => {
      if (opts?.lock) {
        lockOptionsSeen.push(opts.lock);
        const target = db._rows('rd_plm_parts').find((p: any) => p.sap_code === '7039999763');
        if (target && !target.avl_json.some((e: any) => e.vendor === '并发准入三供厂')) {
          target.avl_json.push({
            vendor: '并发准入三供厂',
            role: '备',
            mpn: 'CONCURRENT-3',
            status: 'approved',
          });
        }
      }
      return origFindOne(opts);
    };

    const res = await bulkImportAvlSuppliers(
      db,
      {
        dryRun: false,
        rows: [
          {
            sapCode: '7039999763',
            vendor: '示例供应商B',
            role: '备',
            mpn: 'HN-2',
            status: 'approved',
          },
        ],
      },
      AVL_ACTOR,
      fixedNowMs,
    );

    expect(res.committedPartsCount).toBe(1);
    expect(lockOptionsSeen).toEqual(['UPDATE']);

    const updated = db._rows('rd_plm_parts').find((p: any) => p.sap_code === '7039999763');
    // ALL THREE vendors survive: original + concurrently approved + newly bulk-imported!
    expect(updated.avl_json.map((e: any) => e.vendor)).toEqual([
      '既有主力厂A',
      '并发准入三供厂',
      '示例供应商B',
    ]);
    // Audit trail captures actor userId + roles
    expect(updated.history_json[0].summary).toContain('u-proc-1');
    expect(updated.history_json[0].summary).toContain('procurement_admin');

    // Unrelated part untouched
    const untouched = db._rows('rd_plm_parts').find((p: any) => p.sap_code === '7039999001');
    expect(untouched.avl_json).toEqual([
      { vendor: '原厂独供', role: '主', mpn: 'KEEP-ME', status: 'approved' },
    ]);
  });

  it('enforces 500-row cert limit and 1,000-row AVL limit', async () => {
    const oversizedCerts = Array.from({ length: MAX_CERT_IMPORT_ROWS + 1 }, (_, i) => ({
      certNo: `CERT-${i + 1}`,
      certType: 'CE',
      material: '7019998265',
      productName: 'LAB7379',
      authority: 'TUV',
      issuedAt: '2025-01-01',
      expiresAt: '2028-01-01',
    }));
    await expect(
      bulkImportComplianceCerts(db, { rows: oversizedCerts, dryRun: true }, CERT_ACTOR, fixedNowMs),
    ).rejects.toMatchObject({ code: 'BATCH_LIMIT_EXCEEDED', status: 400 });

    const oversizedAvl = Array.from({ length: MAX_AVL_IMPORT_ROWS + 1 }, (_, i) => ({
      sapCode: '7039999763',
      vendor: `供应商-${i + 1}`,
      role: '备',
      status: 'approved',
    }));
    await expect(
      bulkImportAvlSuppliers(db, { rows: oversizedAvl, dryRun: true }, AVL_ACTOR, fixedNowMs),
    ).rejects.toMatchObject({ code: 'BATCH_LIMIT_EXCEEDED', status: 400 });
  });
});

describe('[P0-1 & P2-1] Wave 2 Ops Actions Auth, DB-Backed RBAC & Spoofed X-Role Rejection', () => {
  let db: any;

  beforeEach(async () => {
    db = createInMemoryDb({ withRolesUsers: true });
    const rolesUsers = db.getCollection('rolesUsers').model;
    await rolesUsers.create({ userId: 10, roleName: 'member' });
    await rolesUsers.create({ userId: 20, roleName: 'procurement_admin' });
    await rolesUsers.create({ userId: 30, roleName: 'quality_admin' });
    await rolesUsers.create({ userId: 40, roleName: 'planning_lead' });
  });

  it('exports WAVE2_OPS_ACTION_NAMES matching createWave2OpsActions keys', () => {
    const actions = createWave2OpsActions(db);
    expect([...WAVE2_OPS_ACTION_NAMES].sort()).toEqual(Object.keys(actions).sort());
  });

  it('rejects anonymous & guest sessions with 401 UNAUTHORIZED across both actions', async () => {
    const actions = createWave2OpsActions(db);

    for (const actionName of WAVE2_OPS_ACTION_NAMES) {
      // 1. Completely anonymous (no currentUser)
      const anonCtx: any = {
        db,
        state: {},
        headers: { 'x-role': 'root' }, // spoofed header must NOT bypass 401
        action: { params: {} },
        request: { body: {} },
        query: {},
      };
      await actions[actionName](anonCtx, vi.fn().mockResolvedValue(undefined));
      expect(anonCtx.status, `${actionName} anon status`).toBe(401);
      expect(anonCtx.body.code).toBe('UNAUTHORIZED');

      // 2. Guest user session
      const guestCtx: any = {
        db,
        state: { currentUser: { id: 'guest', username: 'anonymous', roles: ['anonymous'] } },
        headers: {},
        action: { params: {} },
        request: { body: {} },
        query: {},
      };
      await actions[actionName](guestCtx, vi.fn().mockResolvedValue(undefined));
      expect(guestCtx.status, `${actionName} guest status`).toBe(401);
      expect(guestCtx.body.code).toBe('UNAUTHORIZED');
    }
  });

  it('rejects low-privilege DB member with 403 FORBIDDEN even when spoofing X-Role: root or ctx.state.currentRole', async () => {
    const actions = createWave2OpsActions(db);

    for (const writeAction of [
      'plmComplianceBulkImport',
      'plmAvlBulkImport',
    ] as const) {
      const ctx: any = {
        db,
        state: {
          currentUser: { id: 10, nickname: '普通研发成员', roles: ['root'] }, // spoofed in-memory role ignored because rolesUsers DB says 'member'!
          currentRole: 'root', // spoofed currentRole ignored!
        },
        headers: { 'x-role': 'root' }, // spoofed X-Role ignored!
        action: { params: {} },
        request: { body: {} },
        query: {},
      };
      await actions[writeAction](ctx, vi.fn().mockResolvedValue(undefined));
      expect(ctx.status, `${writeAction} low-priv status`).toBe(403);
      expect(ctx.body.code).toBe('FORBIDDEN');
    }

  });

  it('allows DB-verified procurement_admin to run plmAvlBulkImport and rejects service-layer calls from unauthorized actors', async () => {
    const partCol = db.getCollection('rd_plm_parts').model;
    await partCol.create({
      sap_code: '7039999763',
      name: 'BOARD 底板',
      lifecycle: '已发布',
      avl_json: [],
      history_json: [],
    });

    // Direct service-layer call by member -> 403
    await expect(
      bulkImportAvlSuppliers(
        db,
        {
          dryRun: true,
          rows: [{ sapCode: '7039999763', vendor: '供应商A', role: '备', status: 'approved' }],
        },
        { userId: '10', name: '普通研发成员', roles: ['member'] },
      ),
    ).rejects.toBeInstanceOf(Wave2OpsError);

    // Action call by DB-verified procurement_admin (userId 20) -> 200
    const actions = createWave2OpsActions(db);
    const ctx: any = {
      db,
      state: { currentUser: { id: 20, nickname: '采购主数据负责人' } },
      headers: {},
      action: { params: {} },
      request: {
        body: {
          dryRun: true,
          rows: [{ sapCode: '7039999763', vendor: '供应商A', role: '备', status: 'approved' }],
        },
      },
      query: {},
    };
    await actions.plmAvlBulkImport(ctx, vi.fn().mockResolvedValue(undefined));
    expect(ctx.withoutDataWrapping).toBe(true);
    expect(ctx.body.data).toMatchObject({
      kind: 'avl_suppliers',
      dryRun: true,
      insertCount: 1,
      errorCount: 0,
    });
  });
});
