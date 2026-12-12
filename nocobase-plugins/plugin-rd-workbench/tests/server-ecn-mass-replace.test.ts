import { describe, expect, it, vi } from 'vitest';

vi.mock('@nocobase/database', () => ({
  defineCollection: (c: any) => c,
}));

import {
  collectDraftRowAncestorCodes,
  ECN_IMPACT_COLLECTIONS,
  executeMassReplace,
  resolveVerifiedDraftParentBinding,
  runMassReplacePreview,
} from '../src/server/ecn-impact/index';
import {
  evaluateApprovedEcnOverride,
  inspectSharedBindingUpstream,
  loadBatchExContext,
} from '../src/server/ecn-impact/ex-policy';
import { applyMassReplaceToLocalSubstitutes } from '../src/server/ecn-impact/mass-replace-helpers';
import { BOM_SUBSTITUTE_COLLECTIONS } from '../src/server/bom-substitute/collections';
import { DRAFT_EBOM_COLLECTIONS } from '../src/server/draft-ebom/collections';

function matchesWhere(row: Record<string, any>, where?: Record<string, any>): boolean {
  if (!where) return true;
  for (const [k, v] of Object.entries(where)) {
    if (Array.isArray(v)) {
      if (!v.includes(row[k])) return false;
    } else if (row[k] !== v) {
      return false;
    }
  }
  return true;
}

function createMassReplaceMockDb(
  options: {
    dialect?: 'postgres' | 'sqlite';
    omitCollections?: string[];
    onDraftHeaderLock?: (header: Record<string, any>) => void;
  } = {},
) {
  const collections = new Map<string, any>();
  let tables = new Map<string, Array<Record<string, any>>>();
  const executedSql: string[] = [];
  const lockCalls: Array<{ table: string; op: string; lock: unknown; where?: Record<string, any> }> = [];
  const mutationCalls: Array<{ table: string; op: 'create' | 'update' | 'destroy' }> = [];
  const omitted = new Set(options.omitCollections ?? []);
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
        if (opts.lock) {
          lockCalls.push({
            table: name,
            op: 'findAll',
            lock: opts.lock,
            where: structuredClone(opts.where),
          });
        }
        return getRows()
          .filter((r) => matchesWhere(r, opts.where))
          .map(wrap);
      },
      async findOne(opts: Record<string, any> = {}) {
        const found = getRows().find((r) => matchesWhere(r, opts.where));
        if (opts.lock) {
          lockCalls.push({
            table: name,
            op: 'findOne',
            lock: opts.lock,
            where: structuredClone(opts.where),
          });
          if (name === 'rd_plm_draft_boms' && found && options.onDraftHeaderLock) {
            options.onDraftHeaderLock(found);
          }
        }
        return found ? wrap(found) : null;
      },
      async create(values: Record<string, any>) {
        mutationCalls.push({ table: name, op: 'create' });
        const now = new Date('2026-12-10T08:00:00.000Z');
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
        mutationCalls.push({ table: name, op: 'update' });
        let count = 0;
        const rows = getRows();
        for (let i = 0; i < rows.length; i++) {
          if (matchesWhere(rows[i]!, opts.where)) {
            rows[i] = { ...rows[i]!, ...structuredClone(values), updatedAt: new Date() };
            count += 1;
          }
        }
        return [count];
      },
      async destroy(opts: Record<string, any> = {}) {
        mutationCalls.push({ table: name, op: 'destroy' });
        const rows = getRows();
        const remaining = rows.filter((r) => !matchesWhere(r, opts.where));
        const removed = rows.length - remaining.length;
        tables.set(name, remaining);
        return removed;
      },
    };
  }

  for (const col of [
    ...ECN_IMPACT_COLLECTIONS,
    ...BOM_SUBSTITUTE_COLLECTIONS,
    ...DRAFT_EBOM_COLLECTIONS,
  ]) {
    const name = String((col as any).name);
    collections.set(name, { name, model: makeModel(name) });
  }
  for (const existingName of [
    'rd_plm_parts',
    'rd_plm_bom_rows',
    'rd_plm_compliance_certs',
    'rd_plm_ecns',
    'rd_plm_ecrs',
    'rd_projects',
  ]) {
    collections.set(existingName, { name: existingName, model: makeModel(existingName) });
  }

  return {
    get tables() {
      return tables;
    },
    executedSql,
    lockCalls,
    mutationCalls,
    getCollection(name: string) {
      if (omitted.has(name)) return undefined;
      return collections.get(name);
    },
    sequelize: {
      getDialect: () => options.dialect ?? 'postgres',
      async query(sql: string) {
        executedSql.push(sql);
        return [[], {}];
      },
      async transaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
        const snapshot = new Map<string, Array<Record<string, any>>>();
        for (const [k, v] of tables.entries()) snapshot.set(k, structuredClone(v));
        const tx = { LOCK: { UPDATE: 'UPDATE' } };
        try {
          return await fn(tx);
        } catch (err) {
          tables = snapshot;
          throw err;
        }
      },
    },
    seed(tableName: string, rows: Array<Record<string, any>>) {
      const existing = tables.get(tableName) ?? [];
      for (const r of rows) {
        existing.push({ id: r.id ?? autoId++, ...structuredClone(r) });
      }
      tables.set(tableName, existing);
    },
  };
}

describe('Mass Replace P0/P1 Security, Concurrency & Shared Sub-Assembly Isolation', () => {
  it('P0-1: requires single structured op=替换 item proving old->new and exact parent (no broad ECR fallback), and writes real ECR to approval_ecr_no', async () => {
    const db = createMassReplaceMockDb();
    db.seed('rd_plm_bom_rows', [
      { id: 10, parent_material: '7001-EX-CERT', child_material: '7004-OLD', sap_code: '7004-OLD', data_source: 'sap_live' },
    ]);
    db.seed('rd_plm_parts', [
      { sap_code: '7004-OLD', name: '旧料', product_type: '7004' },
      { sap_code: '7004-NEW', name: '新料', product_type: '7004', lifecycle: '已发布' },
      { sap_code: '7001-EX-CERT', name: 'DEMO5102 防爆整机', product_type: 'FERT' },
    ]);
    db.seed('rd_plm_compliance_certs', [
      { cert_no: 'CNEx25.5555X', cert_type: '防爆Ex', material: '7001-EX-CERT', status: 'valid' },
    ]);
    db.seed('rd_plm_draft_boms', [
      { id: 301, draft_code: 'D-301', planning_model_code: '7001-EX-CERT', product_name: '防爆整机草稿', status: 'draft', lock_version: 1 },
    ]);
    db.seed('rd_plm_draft_bom_rows', [
      { id: 401, draft_bom_id: 301, sap_code: '7004-OLD', part_name: '旧料', lock_version: 1, notes: '' },
    ]);
    db.seed('rd_plm_ecns', [
      {
        ecn_no: 'ECN-OP-REV',
        status: '已生效',
        changes_json: [{ op: '升版', old_sap_code: '7004-OLD', new_sap_code: '7004-NEW' }],
        impact_json: ['7001-EX-CERT'],
      },
      {
        ecn_no: 'ECN-NO-NEW-WITH-ECR',
        status: '已生效',
        source_ecr_no: 'ECR-LINKED-01',
        changes_json: [{ op: '替换', sap: '7004-OLD', desc: '缺目标新料' }],
        impact_json: ['7001-EX-CERT'],
      },
      {
        ecn_no: 'ECN-WRONG-PARENT-WITH-ECR',
        status: '已生效',
        source_ecr_no: 'ECR-LINKED-02',
        changes_json: [{ op: '替换', old_sap_code: '7004-OLD', new_sap_code: '7004-NEW', parent_sap_code: '7001-OTHER' }],
        impact_json: ['7001-EX-CERT', '7001-OTHER'],
      },
      {
        ecn_no: 'ECN-WRONG-NEW-WITH-ECR',
        status: '已生效',
        source_ecr_no: 'ECR-LINKED-03',
        changes_json: [{ op: '替换', old_sap_code: '7004-OLD', new_sap_code: '7004-ALT' }],
        impact_json: ['7001-EX-CERT'],
      },
      {
        ecn_no: 'ECN-VALID-EX',
        status: '已生效',
        source_ecr_no: 'ECR-2026-0099',
        changes_json: [{ op: '替换', old_sap_code: '7004-OLD', new_sap_code: '7004-NEW' }],
        impact_json: ['7001-EX-CERT DEMO5102 防爆整机'],
      },
    ]);
    db.seed('rd_plm_ecrs', [
      {
        ecr_no: 'ECR-LINKED-01',
        status: 'converted',
        converted_ecn_no: 'ECN-NO-NEW-WITH-ECR',
        target_materials_json: ['7004-OLD', '7004-NEW'],
        affected_products_json: [{ material: '7001-EX-CERT' }],
      },
      {
        ecr_no: 'ECR-LINKED-02',
        status: 'converted',
        converted_ecn_no: 'ECN-WRONG-PARENT-WITH-ECR',
        target_materials_json: ['7004-OLD', '7004-NEW'],
        affected_products_json: [{ material: '7001-EX-CERT' }],
      },
      {
        ecr_no: 'ECR-LINKED-03',
        status: 'converted',
        converted_ecn_no: 'ECN-WRONG-NEW-WITH-ECR',
        target_materials_json: ['7004-OLD', '7004-NEW', '7004-ALT'],
        affected_products_json: [{ material: '7001-EX-CERT' }],
      },
      {
        ecr_no: 'ECR-2026-0099',
        status: 'converted',
        converted_ecn_no: 'ECN-VALID-EX',
        target_materials_json: ['7004-OLD', '7004-NEW'],
        affected_products_json: [{ material: '7001-EX-CERT' }],
      },
    ]);

    const actor = { userId: '1', name: 'raw' };
    for (const badEcn of [
      'ECN-OP-REV',
      'ECN-NO-NEW-WITH-ECR',
      'ECN-WRONG-PARENT-WITH-ECR',
      'ECN-WRONG-NEW-WITH-ECR',
    ]) {
      const p = await runMassReplacePreview(
        db as any,
        { old_sap_code: '7004-OLD', new_sap_code: '7004-NEW', ecn_no: badEcn, target_parents: ['7001-EX-CERT'] },
        actor,
        ['plm_admin'],
      );
      expect(p.ex_blocked_parents.map((b) => b.parent_sap_code), `${badEcn} must block`).toEqual([
        '7001-EX-CERT',
      ]);
    }

    const okExec = await executeMassReplace(
      db as any,
      { old_sap_code: '7004-OLD', new_sap_code: '7004-NEW', ecn_no: 'ECN-VALID-EX', target_parents: ['7001-EX-CERT'] },
      actor,
      ['plm_admin'],
    );
    expect(okExec.status).toBe('executed');
    expect(okExec.applied_parents[0]!.override_ecn_no).toBe('ECN-VALID-EX');
    expect(okExec.applied_parents[0]!.override_ecr_no).toBe('ECR-2026-0099');
    const subs = db.tables.get('rd_plm_bom_substitutes')!;
    expect(subs).toHaveLength(1);
    expect(subs[0]!.approval_ecr_no).toBe('ECR-2026-0099');
    expect(subs[0]!.bom_row_id).toBe(10);
    expect(db.tables.get('rd_plm_substitute_audits')!.length).toBeGreaterThanOrEqual(1);
  });

  it('P0-2 & P1-7: requires verified FERT draft binding and isolates unmapped/non-finished drafts', async () => {
    const db = createMassReplaceMockDb();
    db.seed('rd_plm_parts', [
      { sap_code: '7004-OLD', name: '旧电阻', product_type: '7004' },
      { sap_code: '7004-NEW', name: '新电阻', product_type: '7004' },
      { sap_code: '7001-STD', name: 'DEMO5102 标准测试设备', product_type: 'FERT' },
      { sap_code: '7001-EX', name: 'DEMO5102 防爆测试设备', product_type: 'FERT' },
      { sap_code: '7006-SUB', name: '非整机半成品板', product_type: '7006' },
    ]);
    db.seed('rd_plm_compliance_certs', [
      { cert_no: 'CNEx25.3333X', cert_type: '防爆Ex', material: '7001-EX', status: 'valid' },
    ]);
    db.seed('rd_plm_draft_boms', [
      { id: 501, draft_code: '7001-STD', planning_model_code: '7001-EX', product_name: '7001-STD 改防爆', status: 'draft', lock_version: 1 },
      { id: 502, draft_code: 'DRAFT-CUSTOM-01', planning_model_code: null, product_name: '未绑定草稿', status: 'draft', lock_version: 1 },
      { id: 503, draft_code: 'DRAFT-SUB-02', planning_model_code: '7006-SUB', product_name: '半成品草稿', status: 'draft', lock_version: 1 },
    ]);
    db.seed('rd_plm_draft_bom_rows', [
      { id: 601, draft_bom_id: 501, sap_code: '7004-OLD', part_name: '旧电阻', lock_version: 1, notes: '' },
      { id: 602, draft_bom_id: 502, sap_code: '7004-OLD', part_name: '旧电阻', lock_version: 1, notes: '' },
      { id: 603, draft_bom_id: 503, sap_code: '7004-OLD', part_name: '旧电阻', lock_version: 1, notes: '' },
    ]);

    const partsMap = new Map<string, Record<string, unknown>>([
      ['7001-EX', { sap_code: '7001-EX', product_type: 'FERT' }],
      ['7006-SUB', { sap_code: '7006-SUB', product_type: '7006' }],
    ]);
    expect(resolveVerifiedDraftParentBinding({ draft_code: 'DRAFT-CUSTOM-01', planning_model_code: null }, partsMap).verified).toBe(false);
    expect(resolveVerifiedDraftParentBinding({ draft_code: 'DRAFT-SUB-02', planning_model_code: '7006-SUB' }, partsMap).verified).toBe(false);

    const autoExec = await executeMassReplace(
      db as any,
      { old_sap_code: '7004-OLD', new_sap_code: '7004-NEW' },
      { userId: '1', name: 'raw' },
      ['plm_admin'],
    );
    expect(autoExec.status).toBe('partial_blocked');
    expect(autoExec.job.target_parents_json).toEqual(['7001-EX']);
    expect(autoExec.total_draft_rows_updated).toBe(0);
    expect(autoExec.ex_blocked_parents.filter((b) => b.guard_source === 'unverified_draft_binding').length).toBe(2);
    for (const id of [601, 602, 603]) {
      expect(db.tables.get('rd_plm_draft_bom_rows')!.find((r) => r.id === id)!.sap_code).toBe('7004-OLD');
    }
  });

  it('P0-3: fails closed on missing tables, uses deadlock-free SHARE lock + plain read on PG, blocks truncated paths ahead of ECN lock allow, and checks draft parent_row_id Ex intermediates', async () => {
    for (const missing of [
      'rd_plm_ex_guard_locks',
      'rd_plm_compliance_certs',
      'rd_plm_parts',
      'rd_plm_bom_rows',
    ]) {
      const brokenDb = createMassReplaceMockDb({ omitCollections: [missing] });
      await expect(
        executeMassReplace(
          brokenDb as any,
          { old_sap_code: '7004-OLD', new_sap_code: '7004-NEW', target_parents: ['7001-STD'] },
          { userId: '1', name: 'raw' },
          ['plm_admin'],
        ),
      ).rejects.toMatchObject({ status: 503, code: 'EX_GUARD_DATA_UNAVAILABLE' });
    }

    // Deadlock-free PostgreSQL lock protocol: SHARE table lock + plain SELECT (NO FOR UPDATE on rd_plm_ex_guard_locks!)
    const db = createMassReplaceMockDb({ dialect: 'postgres' });
    db.seed('rd_plm_bom_rows', [
      { id: 1, parent_material: '7006-EX-PCBA', child_material: '7004-OLD', data_source: 'sap_live' },
      { id: 2, parent_material: '7001-HOST', child_material: '7006-EX-PCBA', data_source: 'sap_live' },
    ]);
    db.seed('rd_plm_parts', [
      { sap_code: '7004-OLD', name: '电阻', product_type: '7004' },
      { sap_code: '7004-NEW', name: '新电阻', product_type: '7004' },
      { sap_code: '7006-EX-PCBA', name: '本安电源板', product_type: '7006' },
      { sap_code: '7001-HOST', name: '主机整机', product_type: 'FERT' },
    ]);
    db.seed('rd_plm_compliance_certs', [
      { cert_no: 'CNEx25.4444X', cert_type: '防爆Ex', material: '7006-EX-PCBA', status: 'valid' },
    ]);

    const exec = await executeMassReplace(
      db as any,
      { old_sap_code: '7004-OLD', new_sap_code: '7004-NEW', target_parents: ['7001-HOST'] },
      { userId: '1', name: 'raw' },
      ['plm_admin'],
    );
    expect(exec.status).toBe('partial_blocked');
    expect(exec.ex_blocked_parents[0]!.cert_no).toBe('CNEx25.4444X');
    expect(db.executedSql.some((s) => s.includes('LOCK TABLE "rd_plm_ex_guard_locks" IN SHARE MODE'))).toBe(true);
    // Must NOT follow SHARE lock with FOR UPDATE on rd_plm_ex_guard_locks (eliminates PG SHARE+ROW SHARE deadlock!)
    expect(db.lockCalls.filter((c) => c.table === 'rd_plm_ex_guard_locks')).toHaveLength(0);

    // Path truncation blocks even with ECN-overridable lock + valid ECN
    const dbTrunc = createMassReplaceMockDb();
    dbTrunc.seed('rd_plm_bom_rows', [
      { id: 1, parent_material: '7001-T8', child_material: '7004-OLD', data_source: 'sap_live' },
      { id: 2, parent_material: '7006-U1', child_material: '7001-T8', data_source: 'sap_live' },
      { id: 3, parent_material: '7006-U2', child_material: '7006-U1', data_source: 'sap_live' },
      { id: 4, parent_material: '7006-U3', child_material: '7006-U2', data_source: 'sap_live' },
      { id: 5, parent_material: '7006-U4', child_material: '7006-U3', data_source: 'sap_live' },
      { id: 6, parent_material: '7006-U5', child_material: '7006-U4', data_source: 'sap_live' },
      { id: 7, parent_material: '7006-U6', child_material: '7006-U5', data_source: 'sap_live' },
      { id: 8, parent_material: '7006-U7', child_material: '7006-U6', data_source: 'sap_live' },
      { id: 9, parent_material: '7006-U8', child_material: '7006-U7', data_source: 'sap_live' },
      { id: 10, parent_material: '7001-U9-HIDDEN-EX', child_material: '7006-U8', data_source: 'sap_live' },
    ]);
    dbTrunc.seed('rd_plm_parts', [
      { sap_code: '7004-OLD', name: '旧料', product_type: '7004' },
      { sap_code: '7004-NEW', name: '新料', product_type: '7004' },
      { sap_code: '7001-T8', name: '八层整机', product_type: 'FERT' },
    ]);
    dbTrunc.seed('rd_plm_ex_guard_locks', [
      { id: 77, parent_sap_code: '7001-T8', part_sap_code: '7004-OLD', guard_type: 'ex_proof_cdf', allow_substitute_with_ecr: true, status: 'locked' },
    ]);
    dbTrunc.seed('rd_plm_ecns', [
      { ecn_no: 'ECN-T8-OK', status: '已生效', changes_json: [{ op: '替换', old_sap_code: '7004-OLD', new_sap_code: '7004-NEW' }], impact_json: ['7001-T8'] },
    ]);
    const truncExec = await executeMassReplace(
      dbTrunc as any,
      { old_sap_code: '7004-OLD', new_sap_code: '7004-NEW', ecn_no: 'ECN-T8-OK', target_parents: ['7001-T8'] },
      { userId: '1', name: 'raw' },
      ['plm_admin'],
    );
    expect(truncExec.status).toBe('partial_blocked');
    expect(truncExec.ex_blocked_parents[0]!.guard_source).toBe('path_truncated');

    // Draft-only parent_row_id Ex intermediate blocks 7001-STD
    const dbDraftMid = createMassReplaceMockDb();
    dbDraftMid.seed('rd_plm_parts', [
      { sap_code: '7004-OLD', name: '旧料', product_type: '7004' },
      { sap_code: '7004-NEW', name: '新料', product_type: '7004' },
      { sap_code: '7001-STD', name: '标准整机', product_type: 'FERT' },
      { sap_code: '7006-DRAFT-EX', name: '草稿独有防爆模组', product_type: '7006' },
    ]);
    dbDraftMid.seed('rd_plm_compliance_certs', [
      { cert_no: 'CNEx25.9999X', cert_type: '防爆Ex', material: '7006-DRAFT-EX', status: 'valid' },
    ]);
    dbDraftMid.seed('rd_plm_draft_boms', [
      { id: 901, draft_code: 'D-901', planning_model_code: '7001-STD', product_name: '标准整机草稿', status: 'draft', lock_version: 1 },
    ]);
    dbDraftMid.seed('rd_plm_draft_bom_rows', [
      { id: 910, draft_bom_id: 901, parent_row_id: null, sap_code: '7006-DRAFT-EX', part_name: '草稿防爆模组', lock_version: 1, notes: '' },
      { id: 911, draft_bom_id: 901, parent_row_id: 910, sap_code: '7004-OLD', part_name: '旧料', lock_version: 1, notes: '' },
    ]);
    expect(collectDraftRowAncestorCodes(dbDraftMid.tables.get('rd_plm_draft_bom_rows')!, '7004-OLD')).toEqual(['7006-DRAFT-EX']);
    const draftMidExec = await executeMassReplace(
      dbDraftMid as any,
      { old_sap_code: '7004-OLD', new_sap_code: '7004-NEW', target_parents: ['7001-STD'] },
      { userId: '1', name: 'raw' },
      ['plm_admin'],
    );
    expect(draftMidExec.status).toBe('partial_blocked');
    expect(draftMidExec.ex_blocked_parents[0]!.cert_no).toBe('CNEx25.9999X');
    expect(dbDraftMid.tables.get('rd_plm_draft_bom_rows')!.find((r) => r.id === 911)!.sap_code).toBe('7004-OLD');
  });

  it('P0-4: acquires draft header FOR UPDATE lock before rows, bumps header lock_version CAS, and rejects concurrent freeze', async () => {
    const dbOk = createMassReplaceMockDb();
    dbOk.seed('rd_plm_parts', [
      { sap_code: '7004-OLD', name: '旧料', product_type: '7004' },
      { sap_code: '7004-NEW', name: '新料', product_type: '7004' },
      { sap_code: '7001-STD', name: '标准整机', product_type: 'FERT' },
    ]);
    dbOk.seed('rd_plm_draft_boms', [
      { id: 701, draft_code: 'D-701', planning_model_code: '7001-STD', product_name: '标准草稿', status: 'draft', lock_version: 1 },
    ]);
    dbOk.seed('rd_plm_draft_bom_rows', [
      { id: 801, draft_bom_id: 701, sap_code: '7004-OLD', part_name: '旧料', lock_version: 1, notes: '' },
    ]);

    const resOk = await executeMassReplace(
      dbOk as any,
      { old_sap_code: '7004-OLD', new_sap_code: '7004-NEW', target_parents: ['7001-STD'] },
      { userId: '1', name: 'raw' },
      ['plm_admin'],
    );
    expect(resOk.total_draft_rows_updated).toBe(1);
    expect(dbOk.tables.get('rd_plm_draft_boms')![0]!.lock_version).toBe(2);
    expect(dbOk.tables.get('rd_plm_draft_bom_rows')![0]!.lock_version).toBe(2);
    expect(dbOk.lockCalls.findIndex((c) => c.table === 'rd_plm_draft_bom_rows')).toBeGreaterThan(
      dbOk.lockCalls.findIndex((c) => c.table === 'rd_plm_draft_boms'),
    );

    const dbFreeze = createMassReplaceMockDb({
      onDraftHeaderLock: (header) => {
        header.status = 'frozen';
      },
    });
    dbFreeze.seed('rd_plm_parts', [
      { sap_code: '7004-OLD', name: '旧料', product_type: '7004' },
      { sap_code: '7004-NEW', name: '新料', product_type: '7004' },
      { sap_code: '7001-STD', name: '标准整机', product_type: 'FERT' },
    ]);
    dbFreeze.seed('rd_plm_draft_boms', [
      { id: 702, draft_code: 'D-702', planning_model_code: '7001-STD', product_name: '并发冻结草稿', status: 'draft', lock_version: 1 },
    ]);
    dbFreeze.seed('rd_plm_draft_bom_rows', [
      { id: 802, draft_bom_id: 702, sap_code: '7004-OLD', part_name: '旧料', lock_version: 1, notes: '' },
    ]);
    await expect(
      executeMassReplace(
        dbFreeze as any,
        { old_sap_code: '7004-OLD', new_sap_code: '7004-NEW', target_parents: ['7001-STD'] },
        { userId: '1', name: 'raw' },
        ['plm_admin'],
      ),
    ).rejects.toMatchObject({ status: 409, code: 'DRAFT_BOM_CONCURRENTLY_FROZEN' });
    expect(dbFreeze.tables.get('rd_plm_draft_bom_rows')![0]!.sap_code).toBe('7004-OLD');
  });

  it('P1-6: verifies ALL affected Ex finished products on shared sub-assembly, separates SAP vs draft intermediates, never writes bom_row_id=NULL, and detects cycles', async () => {
    // 1) Shared sub-assembly 7006-SHARED used by TWO Ex products (7001-EX-A and 7001-EX-B):
    //    ECN + ECR approving ONLY 7001-EX-A MUST NOT write substitute on 7006-SHARED (would leak into unapproved 7001-EX-B!)
    const dbPartialShared = createMassReplaceMockDb();
    dbPartialShared.seed('rd_plm_bom_rows', [
      { id: 101, parent_material: '7006-SHARED', child_material: '7004-A', sap_code: '7004-A', data_source: 'sap_live' },
      { id: 102, parent_material: '7001-EX-A', child_material: '7006-SHARED', sap_code: '7006-SHARED', data_source: 'sap_live' },
      { id: 103, parent_material: '7001-EX-B', child_material: '7006-SHARED', sap_code: '7006-SHARED', data_source: 'sap_live' },
    ]);
    dbPartialShared.seed('rd_plm_parts', [
      { sap_code: '7004-A', name: 'A料', product_type: '7004' },
      { sap_code: '7004-B', name: 'B料', product_type: '7004' },
      { sap_code: '7006-SHARED', name: '共享防爆板卡', product_type: '7006' },
      { sap_code: '7001-EX-A', name: '防爆整机 A', product_type: 'FERT' },
      { sap_code: '7001-EX-B', name: '防爆整机 B', product_type: 'FERT' },
    ]);
    dbPartialShared.seed('rd_plm_compliance_certs', [
      { cert_no: 'CNEx25.A', cert_type: '防爆Ex', material: '7001-EX-A', status: 'valid' },
      { cert_no: 'CNEx25.B', cert_type: '防爆Ex', material: '7001-EX-B', status: 'valid' },
    ]);
    dbPartialShared.seed('rd_plm_ecns', [
      { ecn_no: 'ECN-ONLY-A', status: '已生效', source_ecr_no: 'ECR-ONLY-A', changes_json: [{ op: '替换', old_sap_code: '7004-A', new_sap_code: '7004-B' }], impact_json: ['7001-EX-A'] },
      { ecn_no: 'ECN-BOTH-AB', status: '已生效', source_ecr_no: 'ECR-BOTH-AB', changes_json: [{ op: '替换', old_sap_code: '7004-A', new_sap_code: '7004-B' }], impact_json: ['7001-EX-A', '7001-EX-B'] },
    ]);
    dbPartialShared.seed('rd_plm_ecrs', [
      { ecr_no: 'ECR-ONLY-A', status: 'converted', converted_ecn_no: 'ECN-ONLY-A', target_materials_json: ['7004-A', '7004-B'], affected_products_json: [{ material: '7001-EX-A' }] },
      { ecr_no: 'ECR-BOTH-AB', status: 'converted', converted_ecn_no: 'ECN-BOTH-AB', target_materials_json: ['7004-A', '7004-B'], affected_products_json: [{ material: '7001-EX-A' }, { material: '7001-EX-B' }] },
    ]);

    // ECN approving ONLY 7001-EX-A -> MUST skip shared row #101 citing unapproved 7001-EX-B!
    const onlyAExec = await executeMassReplace(
      dbPartialShared as any,
      { old_sap_code: '7004-A', new_sap_code: '7004-B', ecn_no: 'ECN-ONLY-A', target_parents: ['7001-EX-A'] },
      { userId: '1', name: 'raw' },
      ['plm_admin'],
    );
    expect(onlyAExec.applied_parents[0]!.local_substitute_action).toBe('skipped');
    expect(onlyAExec.applied_parents[0]!.local_substitute_skip_reason).toContain('7001-EX-B');
    expect(dbPartialShared.tables.get('rd_plm_bom_substitutes') ?? []).toHaveLength(0);

    // ECN + ECR approving BOTH 7001-EX-A AND 7001-EX-B -> allowed on row #101 with ECR-BOTH-AB!
    const bothExec = await executeMassReplace(
      dbPartialShared as any,
      { old_sap_code: '7004-A', new_sap_code: '7004-B', ecn_no: 'ECN-BOTH-AB', target_parents: ['7001-EX-A'] },
      { userId: '1', name: 'raw' },
      ['plm_admin'],
    );
    expect(bothExec.applied_parents[0]!.local_substitute_action).toBe('created');
    expect(dbPartialShared.tables.get('rd_plm_bom_substitutes')![0]!.bom_row_id).toBe(101);
    expect(dbPartialShared.tables.get('rd_plm_bom_substitutes')![0]!.approval_ecr_no).toBe('ECR-BOTH-AB');

    // 1b) Shared component S1 -> upper intermediate SUB_EX (with Ex cert) -> unselected finished product P_UNSEL (no direct cert):
    //     Without directional ECN+ECR approval for P_UNSEL, shared row #301 MUST be skipped!
    const dbMidEx = createMassReplaceMockDb();
    dbMidEx.seed('rd_plm_bom_rows', [
      { id: 301, parent_material: '7006-S1', child_material: '7004-A', sap_code: '7004-A', data_source: 'sap_live' },
      { id: 302, parent_material: '7001-P-SEL', child_material: '7006-S1', sap_code: '7006-S1', data_source: 'sap_live' },
      { id: 303, parent_material: '7006-SUB-EX', child_material: '7006-S1', sap_code: '7006-S1', data_source: 'sap_live' },
      { id: 304, parent_material: '7001-P-UNSEL', child_material: '7006-SUB-EX', sap_code: '7006-SUB-EX', data_source: 'sap_live' },
    ]);
    dbMidEx.seed('rd_plm_parts', [
      { sap_code: '7004-A', name: 'A料', product_type: '7004' },
      { sap_code: '7004-B', name: 'B料', product_type: '7004' },
      { sap_code: '7006-S1', name: '共享一级组件', product_type: '7006' },
      { sap_code: '7006-SUB-EX', name: '上层防爆中间模组', product_type: '7006' },
      { sap_code: '7001-P-SEL', name: '已选目标整机', product_type: 'FERT' },
      { sap_code: '7001-P-UNSEL', name: '未选受波及整机', product_type: 'FERT' },
    ]);
    dbMidEx.seed('rd_plm_compliance_certs', [
      { cert_no: 'CNEx25.SUBEX', cert_type: '防爆Ex', material: '7006-SUB-EX', status: 'valid' },
    ]);
    dbMidEx.seed('rd_plm_ecns', [
      { ecn_no: 'ECN-SEL-ONLY', status: '已生效', source_ecr_no: 'ECR-SEL-ONLY', changes_json: [{ op: '替换', old_sap_code: '7004-A', new_sap_code: '7004-B' }], impact_json: ['7001-P-SEL'] },
      { ecn_no: 'ECN-SEL-AND-UNSEL', status: '已生效', source_ecr_no: 'ECR-SEL-AND-UNSEL', changes_json: [{ op: '替换', old_sap_code: '7004-A', new_sap_code: '7004-B' }], impact_json: ['7001-P-SEL', '7001-P-UNSEL'] },
    ]);
    dbMidEx.seed('rd_plm_ecrs', [
      { ecr_no: 'ECR-SEL-ONLY', status: 'converted', converted_ecn_no: 'ECN-SEL-ONLY', target_materials_json: ['7004-A', '7004-B'], affected_products_json: [{ material: '7001-P-SEL' }] },
      { ecr_no: 'ECR-SEL-AND-UNSEL', status: 'converted', converted_ecn_no: 'ECN-SEL-AND-UNSEL', target_materials_json: ['7004-A', '7004-B'], affected_products_json: [{ material: '7001-P-SEL' }, { material: '7001-P-UNSEL' }] },
    ]);

    const midBlockedExec = await executeMassReplace(
      dbMidEx as any,
      { old_sap_code: '7004-A', new_sap_code: '7004-B', ecn_no: 'ECN-SEL-ONLY', target_parents: ['7001-P-SEL'] },
      { userId: '1', name: 'raw' },
      ['plm_admin'],
    );
    expect(midBlockedExec.applied_parents[0]!.local_substitute_action).toBe('skipped');
    expect(midBlockedExec.applied_parents[0]!.local_substitute_skip_reason).toContain('7001-P-UNSEL');
    expect(dbMidEx.tables.get('rd_plm_bom_substitutes') ?? []).toHaveLength(0);

    const midAllowedExec = await executeMassReplace(
      dbMidEx as any,
      { old_sap_code: '7004-A', new_sap_code: '7004-B', ecn_no: 'ECN-SEL-AND-UNSEL', target_parents: ['7001-P-SEL'] },
      { userId: '1', name: 'raw' },
      ['plm_admin'],
    );
    expect(midAllowedExec.applied_parents[0]!.local_substitute_action).toBe('created');
    expect(dbMidEx.tables.get('rd_plm_bom_substitutes')![0]!.bom_row_id).toBe(301);
    expect(dbMidEx.tables.get('rd_plm_bom_substitutes')![0]!.approval_ecr_no).toBe('ECR-SEL-AND-UNSEL');

    // 2) Draft-only parent_row_id sub-assembly MUST NOT bind an unrelated formal SAP BOM row!
    const dbDraftSep = createMassReplaceMockDb();
    dbDraftSep.seed('rd_plm_bom_rows', [
      { id: 777, parent_material: '7006-UNLINKED', child_material: '7004-A', sap_code: '7004-A', data_source: 'sap_live' },
    ]);
    dbDraftSep.seed('rd_plm_parts', [
      { sap_code: '7004-A', name: 'A料', product_type: '7004' },
      { sap_code: '7004-B', name: 'B料', product_type: '7004' },
      { sap_code: '7006-UNLINKED', name: '草稿试配板卡', product_type: '7006' },
      { sap_code: '7001-DRAFT-ONLY', name: '纯草稿整机', product_type: 'FERT' },
    ]);
    dbDraftSep.seed('rd_plm_draft_boms', [
      { id: 801, draft_code: 'D-801', planning_model_code: '7001-DRAFT-ONLY', product_name: '纯草稿', status: 'draft', lock_version: 1 },
    ]);
    dbDraftSep.seed('rd_plm_draft_bom_rows', [
      { id: 810, draft_bom_id: 801, parent_row_id: null, sap_code: '7006-UNLINKED', part_name: '草稿试配板卡', lock_version: 1, notes: '' },
      { id: 811, draft_bom_id: 801, parent_row_id: 810, sap_code: '7004-A', part_name: 'A料', lock_version: 1, notes: '' },
    ]);
    const draftSepExec = await executeMassReplace(
      dbDraftSep as any,
      { old_sap_code: '7004-A', new_sap_code: '7004-B', target_parents: ['7001-DRAFT-ONLY'] },
      { userId: '1', name: 'raw' },
      ['plm_admin'],
    );
    expect(draftSepExec.total_draft_rows_updated).toBe(1);
    expect(draftSepExec.applied_parents[0]!.local_substitute_action).toBe('skipped');
    expect(dbDraftSep.tables.get('rd_plm_bom_substitutes') ?? []).toHaveLength(0);

    // 3) Cycle detection on concrete bom_row_id + zero SAP live mutation
    const dbCycle = createMassReplaceMockDb();
    dbCycle.seed('rd_plm_bom_rows', [
      { id: 91, parent_material: '7001-STD', child_material: '7004-A', sap_code: '7004-A', data_source: 'sap_live' },
    ]);
    dbCycle.seed('rd_plm_parts', [
      { sap_code: '7004-A', name: 'A料', product_type: '7004' },
      { sap_code: '7004-B', name: 'B料', product_type: '7004' },
      { sap_code: '7001-STD', name: '标准机', product_type: 'FERT' },
    ]);
    dbCycle.seed('rd_plm_bom_substitutes', [
      { id: 1, scope: 'local_row', parent_sap_code: '7001-STD', bom_row_id: 999, primary_sap_code: '7004-B', substitute_sap_code: '7004-A', status: 'active', lock_version: 1 },
    ]);
    await expect(
      executeMassReplace(
        dbCycle as any,
        { old_sap_code: '7004-A', new_sap_code: '7004-B', target_parents: ['7001-STD'] },
        { userId: '1', name: 'raw' },
        ['plm_admin'],
      ),
    ).rejects.toMatchObject({ status: 409, code: 'CIRCULAR_SUBSTITUTION_DETECTED' });
    expect(dbCycle.mutationCalls.filter((m) => m.table === 'rd_plm_bom_rows')).toHaveLength(0);
  });

  it('P0-5: fails closed on shared-row 9-level single-origin depth truncation even when multi-seed graph reports complete', async () => {
    const db9 = createMassReplaceMockDb();
    const chain = ['7006-S1', '7006-D1', '7006-D2', '7006-D3', '7006-D4', '7006-D5', '7006-D6', '7006-D7', '7006-D8', '7001-FAR-EX'];
    const bomRows: Array<Record<string, any>> = [
      { id: 401, parent_material: '7006-S1', child_material: '7004-A', sap_code: '7004-A', data_source: 'sap_live' },
      { id: 402, parent_material: '7001-P-SEL', child_material: '7006-S1', sap_code: '7006-S1', data_source: 'sap_live' },
      ...chain.slice(0, -1).map((c, i) => ({ id: 410 + i, parent_material: chain[i + 1], child_material: c, sap_code: c, data_source: 'sap_live' })),
    ];
    db9.seed('rd_plm_bom_rows', bomRows);
    db9.seed('rd_plm_parts', [
      { sap_code: '7004-A', name: 'A料', product_type: '7004' },
      { sap_code: '7004-B', name: 'B料', product_type: '7004' },
      { sap_code: '7001-P-SEL', name: '已选整机', product_type: 'FERT' },
      ...chain.map((code) => ({ sap_code: code, name: code, product_type: code.startsWith('7001') ? '7001' : '7006' })),
    ]);
    db9.seed('rd_plm_compliance_certs', [{ cert_no: 'CNEx25.FAR9', cert_type: '防爆Ex', material: '7001-FAR-EX', status: 'valid' }]);
    const exCtx = await loadBatchExContext(db9 as any, ['7004-A', '7004-B', '7001-P-SEL', '7006-D5'], { oldSapCode: '7004-A', targetParents: ['7001-P-SEL', '7006-D5'] });
    expect(exCtx.pathTruncated).toBe(false);
    expect(exCtx.ancestorsTruncatedBySap.has('7006-S1')).toBe(true);
    expect(inspectSharedBindingUpstream('7006-S1', exCtx).truncated).toBe(true);
    const ecnEval = await evaluateApprovedEcnOverride(db9 as any, null);
    const subRes = await applyMassReplaceToLocalSubstitutes({
      db: db9 as any, tx: undefined, parentSapCode: '7001-P-SEL', oldSapCode: '7004-A', newSapCode: '7004-B', ecnNo: null, ecnEval, exCtx,
      exTriggered: false, overrideEcrNo: null, auditTag: 't', actor: { userId: '1', name: 'raw' }, actorRoles: ['plm_admin'], safeActorName: 'PLM管理员',
    });
    expect(subRes.action).toBe('skipped');
    expect(subRes.writtenCount).toBe(0);
    expect(subRes.skipReason).toContain('截断');
    const execRes = await executeMassReplace(db9 as any, { old_sap_code: '7004-A', new_sap_code: '7004-B', target_parents: ['7001-P-SEL', '7006-D5'] }, { userId: '1', name: 'raw' }, ['plm_admin']);
    expect(execRes.ex_blocked_parents.find((p) => p.parent_sap_code === '7001-P-SEL')?.guard_source).toBe('path_truncated');
    expect(db9.tables.get('rd_plm_bom_substitutes') ?? []).toHaveLength(0);
  });
});
