import type { Database } from '@nocobase/database';
import type {
  PlmBaselineDiffResponse,
  PlmBaselineDiffRow,
  PlmBaselineDiffStatus,
  PlmBaselineStageTag,
  PlmBaselinesListResponse,
  PlmBomBaseline,
  PlmBomBaselineSnapshotRow,
} from '../../shared/plm/index';
import type { WorkbenchActor } from '../auth-helpers';
import { getBom } from './bom-service';
import { parseJsonArray, PlmServiceError, toIso, toPlain } from './common';
import { BaselineFreezeSchema, nextSequenceNumber } from './p2p3-common';

// ==================== P2-D: BOM Baseline Freeze & Two-Version Redline Diff ====================

function mapBaselineRow(raw: Record<string, any>): PlmBomBaseline {
  const snapshot = parseJsonArray<PlmBomBaselineSnapshotRow>(raw.snapshot_json);
  return {
    id: Number(raw.id ?? 0),
    baselineNo: String(raw.baseline_no),
    productId: String(raw.product_id ?? ''),
    material: String(raw.material),
    name: String(raw.name),
    stageTag: (raw.stage_tag || 'DVT') as PlmBaselineStageTag,
    plant: String(raw.plant ?? ''),
    bomKey: String(raw.bom_key ?? ''),
    snapshot,
    rowCount: Number(raw.row_count ?? snapshot.length),
    frozenBy: String(raw.frozen_by ?? ''),
    frozenByUserId: raw.frozen_by_user_id ? String(raw.frozen_by_user_id) : null,
    frozenAt: toIso(raw.frozen_at ?? raw.createdAt ?? new Date()),
    note: String(raw.note ?? ''),
  };
}

export async function listBomBaselines(
  db: Database,
  filter: { productId?: string; material?: string; stageTag?: string } = {},
): Promise<PlmBaselinesListResponse> {
  const productId = (filter.productId ?? '').trim().toLowerCase();
  const material = (filter.material ?? '').trim().toLowerCase();
  const stageTag = (filter.stageTag ?? '').trim().toUpperCase();

  const col = db.getCollection('rd_plm_bom_baselines');
  const rows = col ? await col.model.findAll({ order: [['id', 'DESC']] }) : [];
  const items = rows
    .map((r) => mapBaselineRow(toPlain(r)))
    .filter((b) => {
      if (productId && b.productId.toLowerCase() !== productId && b.material.toLowerCase() !== productId) {
        return false;
      }
      if (material && b.material.toLowerCase() !== material) return false;
      if (stageTag && stageTag !== 'ALL' && b.stageTag !== stageTag) return false;
      return true;
    });

  return { total: items.length, items };
}

export async function freezeBomBaseline(
  db: Database,
  input: unknown,
  actor: WorkbenchActor,
  nowMs = Date.now(),
): Promise<PlmBomBaseline> {
  const parsed = BaselineFreezeSchema.safeParse(input);
  if (!parsed.success) {
    throw new PlmServiceError('INVALID_BASELINE_INPUT', 400, 'BOM 基线冻结参数无效', {
      issues: parsed.error.issues.slice(0, 8),
    });
  }
  const data = parsed.data;
  const bomRes = await getBom(db, data.productId, {
    bomKey: data.bomKey,
    plant: data.plant,
  });

  const snapshot: PlmBomBaselineSnapshotRow[] = bomRes.rows.map((r) => ({
    lvl: r.lvl,
    sap: r.sap,
    name: r.part?.name ?? r.sap,
    rev: r.part?.rev ?? 'A.1',
    qty: r.qty,
    unit: r.unit,
    parentSap: r.parentSap,
    itemNo: r.itemNo,
    note: r.note,
  }));

  const rootMaterial = bomRes.bom.material || bomRes.rows[0]?.sap || data.productId;
  const model = db.getCollection('rd_plm_bom_baselines')!.model;
  const existing = (await model.findAll()).map(toPlain);
  const dateCompact = new Date(nowMs).toISOString().slice(0, 10).replace(/-/g, '');
  const seq = nextSequenceNumber(
    existing.map((r) => String(r.baseline_no ?? '')),
    /^BL-[A-Z]+-\d{8}-(\d+)$/,
  );
  const baselineNo = `BL-${data.stageTag}-${dateCompact}-${String(seq).padStart(3, '0')}`;

  const created = await model.create({
    baseline_no: baselineNo,
    product_id: bomRes.bom.id,
    material: rootMaterial,
    name: data.name,
    stage_tag: data.stageTag,
    plant: bomRes.bom.plant ?? data.plant ?? '',
    bom_key: bomRes.bom.bomKey ?? data.bomKey ?? '',
    snapshot_json: snapshot,
    row_count: snapshot.length,
    frozen_by: actor.name,
    frozen_by_user_id: actor.userId,
    frozen_at: new Date(nowMs),
    note: data.note?.trim() || '',
  });

  return mapBaselineRow(toPlain(created));
}

export async function diffBomBaselines(
  db: Database,
  fromBaselineNo: string,
  toBaselineNo: string,
): Promise<PlmBaselineDiffResponse> {
  const fromNo = fromBaselineNo.trim();
  const toNo = (toBaselineNo || 'current').trim();
  if (!fromNo) {
    throw new PlmServiceError('INVALID_BASELINE_DIFF', 400, '缺少 fromBaseline 基线编号');
  }

  const model = db.getCollection('rd_plm_bom_baselines')!.model;
  const fromRow = await model.findOne({ where: { baseline_no: fromNo } });
  if (!fromRow) {
    throw new PlmServiceError('BASELINE_NOT_FOUND', 404, `未找到基线：${fromNo}`);
  }
  const fromBase = mapBaselineRow(toPlain(fromRow));

  let toMeta: PlmBaselineDiffResponse['toBaseline'];
  let toSnapshot: PlmBomBaselineSnapshotRow[];

  if (toNo.toLowerCase() === 'current') {
    const live = await getBom(db, fromBase.productId || fromBase.material, {
      bomKey: fromBase.bomKey || undefined,
      plant: fromBase.plant || undefined,
    });
    toSnapshot = live.rows.map((r) => ({
      lvl: r.lvl,
      sap: r.sap,
      name: r.part?.name ?? r.sap,
      rev: r.part?.rev ?? 'A.1',
      qty: r.qty,
      unit: r.unit,
      parentSap: r.parentSap,
      itemNo: r.itemNo,
      note: r.note,
    }));
    toMeta = {
      baselineNo: 'current',
      name: `${live.bom.productName} 当前实时 EBOM`,
      stageTag: 'LIVE',
      material: live.bom.material || fromBase.material,
      frozenAt: new Date().toISOString(),
      rowCount: toSnapshot.length,
    };
  } else {
    const toRow = await model.findOne({ where: { baseline_no: toNo } });
    if (!toRow) {
      throw new PlmServiceError('BASELINE_NOT_FOUND', 404, `未找到对比目标基线：${toNo}`);
    }
    const toBase = mapBaselineRow(toPlain(toRow));
    toSnapshot = toBase.snapshot;
    toMeta = {
      baselineNo: toBase.baselineNo,
      name: toBase.name,
      stageTag: toBase.stageTag,
      material: toBase.material,
      frozenAt: toBase.frozenAt,
      rowCount: toBase.rowCount,
    };
  }

  const rowKey = (r: PlmBomBaselineSnapshotRow) => `${r.parentSap ?? 'ROOT'}::${r.sap}`;
  const fromMap = new Map<string, PlmBomBaselineSnapshotRow>();
  for (const r of fromBase.snapshot) {
    fromMap.set(rowKey(r), r);
  }
  const toMap = new Map<string, PlmBomBaselineSnapshotRow>();
  for (const r of toSnapshot) {
    toMap.set(rowKey(r), r);
  }

  const diffRows: PlmBaselineDiffRow[] = [];
  let added = 0;
  let removed = 0;
  let qtyChanged = 0;
  let revChanged = 0;
  let same = 0;

  // Preserve order of `toSnapshot` first, then append removed items from `fromBase`
  for (const [key, toR] of toMap.entries()) {
    const fromR = fromMap.get(key);
    if (!fromR) {
      added++;
      diffRows.push({
        sap: toR.sap,
        name: toR.name,
        parentSap: toR.parentSap,
        lvl: toR.lvl,
        unit: toR.unit,
        status: 'added',
        fromQty: null,
        toQty: toR.qty,
        fromRev: null,
        toRev: toR.rev,
        detail: `新增物料（用量 ${toR.qty} ${toR.unit}，版本 ${toR.rev}）`,
      });
    } else if (Number(fromR.qty) !== Number(toR.qty)) {
      qtyChanged++;
      const revSuffix = fromR.rev !== toR.rev ? ` · 版本 ${fromR.rev}→${toR.rev}` : '';
      diffRows.push({
        sap: toR.sap,
        name: toR.name,
        parentSap: toR.parentSap,
        lvl: toR.lvl,
        unit: toR.unit,
        status: 'qty_changed',
        fromQty: fromR.qty,
        toQty: toR.qty,
        fromRev: fromR.rev,
        toRev: toR.rev,
        detail: `用量变更 ${fromR.qty} → ${toR.qty} ${toR.unit}${revSuffix}`,
      });
    } else if (fromR.rev !== toR.rev) {
      revChanged++;
      diffRows.push({
        sap: toR.sap,
        name: toR.name,
        parentSap: toR.parentSap,
        lvl: toR.lvl,
        unit: toR.unit,
        status: 'rev_changed',
        fromQty: fromR.qty,
        toQty: toR.qty,
        fromRev: fromR.rev,
        toRev: toR.rev,
        detail: `版本升级 ${fromR.rev} → ${toR.rev}`,
      });
    } else {
      same++;
      diffRows.push({
        sap: toR.sap,
        name: toR.name,
        parentSap: toR.parentSap,
        lvl: toR.lvl,
        unit: toR.unit,
        status: 'same',
        fromQty: fromR.qty,
        toQty: toR.qty,
        fromRev: fromR.rev,
        toRev: toR.rev,
        detail: '无变更',
      });
    }
  }

  for (const [key, fromR] of fromMap.entries()) {
    if (!toMap.has(key)) {
      removed++;
      const status: PlmBaselineDiffStatus = 'removed';
      diffRows.push({
        sap: fromR.sap,
        name: fromR.name,
        parentSap: fromR.parentSap,
        lvl: fromR.lvl,
        unit: fromR.unit,
        status,
        fromQty: fromR.qty,
        toQty: null,
        fromRev: fromR.rev,
        toRev: null,
        detail: `已从 BOM 移除（原用量 ${fromR.qty} ${fromR.unit}，版本 ${fromR.rev}）`,
      });
    }
  }

  return {
    fromBaseline: {
      baselineNo: fromBase.baselineNo,
      name: fromBase.name,
      stageTag: fromBase.stageTag,
      material: fromBase.material,
      frozenAt: fromBase.frozenAt,
      rowCount: fromBase.rowCount,
    },
    toBaseline: toMeta,
    counts: {
      total: diffRows.length,
      added,
      removed,
      qtyChanged,
      revChanged,
      same,
    },
    rows: diffRows,
  };
}

