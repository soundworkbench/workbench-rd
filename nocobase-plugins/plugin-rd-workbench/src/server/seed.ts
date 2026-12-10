import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Database } from '@nocobase/database';
import type { PlmStateSnapshot } from '../shared/plm/index';
import type { RdSnapshotPayload, RoadmapItem } from '../shared/types';
import { getOrgConfig } from './org-config';
import { seedPlmP2P3Collections } from './seed-p2p3';

export function resolveBundledDataPath(fileName: string): string {
  const candidates = [
    path.resolve(__dirname, 'data', fileName),
    path.resolve(__dirname, '../data', fileName),
    path.resolve(__dirname, '../server/data', fileName),
    path.resolve(__dirname, '../../dist/server/data', fileName),
    path.resolve(__dirname, '../../data', fileName),
    path.resolve(__dirname, '../../../../data', fileName),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(`SEED_DATA_FILE_NOT_FOUND: ${fileName}`);
}

export function loadBundledJson<T>(fileName: string): T {
  const fullPath = resolveBundledDataPath(fileName);
  return JSON.parse(readFileSync(fullPath, 'utf8')) as T;
}


export function buildFeishuProjectUrl(workItemId: string): string {
  return `${getOrgConfig().feishuProjectBaseUrl}/${workItemId}`;
}

export interface SeedResult {
  seededPlm: boolean;
  seededRd: boolean;
  seededPlmP2P3: boolean;
  counts: {
    projects: number;
    workflowNodes: number;
    plmParts: number;
    plmCadFiles: number;
    plmBomRows: number;
    plmEcns: number;
    plmSapJobs: number;
    plmBaselines: number;
    plmPartRequests: number;
    plmEcrs: number;
    plmVaultFiles: number;
    plmReleasePackages: number;
    plmQualityIssues: number;
    plmComplianceCerts: number;
    plmRequirements: number;
    plmFileMarkups: number;
  };
}

export async function seedWorkbenchCollections(
  db: Database,
  logger?: { info?(...args: unknown[]): void; warn?(...args: unknown[]): void },
): Promise<SeedResult> {
  const result: SeedResult = {
    seededPlm: false,
    seededRd: false,
    seededPlmP2P3: false,
    counts: {
      projects: 0,
      workflowNodes: 0,
      plmParts: 0,
      plmCadFiles: 0,
      plmBomRows: 0,
      plmEcns: 0,
      plmSapJobs: 0,
      plmBaselines: 0,
      plmPartRequests: 0,
      plmEcrs: 0,
      plmVaultFiles: 0,
      plmReleasePackages: 0,
      plmQualityIssues: 0,
      plmComplianceCerts: 0,
      plmRequirements: 0,
      plmFileMarkups: 0,
    },
  };

  // 1. Idempotent PLM seed: ONLY when rd_plm_parts count === 0
  const partsCol = db.getCollection('rd_plm_parts');
  if (partsCol) {
    const existingPartsCount = await partsCol.model.count();
    if (existingPartsCount === 0) {
      const plmSeed = loadBundledJson<PlmStateSnapshot>('dev-plm.json');
      await db.sequelize.transaction(async (transaction: unknown) => {
        const txOpts = { transaction };
        const partsModel = db.getCollection('rd_plm_parts')!.model;
        const cadModel = db.getCollection('rd_plm_cad_files')!.model;
        const bomModel = db.getCollection('rd_plm_bom_rows')!.model;
        const ecnModel = db.getCollection('rd_plm_ecns')!.model;
        const sapModel = db.getCollection('rd_plm_sap_jobs')!.model;

        const seededBomRootSaps = new Set<string>();
        for (const bom of Object.values(plmSeed.boms ?? {})) {
          const rootRow = bom.rows.find((r) => r.lvl === 0);
          if (rootRow?.sap) seededBomRootSaps.add(rootRow.sap);
        }

        const partRows = plmSeed.parts.map((part) => ({
          sap_code: part.sap,
          name: part.name,
          rev: part.rev,
          tool: part.tool,
          category: part.category,
          reuse_grade: part.reuse,
          lifecycle: part.lifecycle,
          lock_status: part.lockLabel,
          sap_sync_status: part.sapSyncStatus,
          shape: part.shape,
          owner_name: part.owner,
          spec: part.spec,
          unit: part.unit || '件',
          base_unit: part.unit || '件',
          product_type:
            part.category === '整机'
              ? 'FERT'
              : part.category === '结构件' || part.category === '电子件'
                ? 'HALB'
                : 'ROH',
          product_group: part.category || null,
          plants_json: [],
          sap_changed_at: null,
          data_source: 'seed',
          has_bom: seededBomRootSaps.has(part.sap),
          avl_json: part.avl ?? [],
          used_in_json: part.usedIn ?? [],
          history_json: part.history ?? [],
        }));
        if (partRows.length > 0) {
          await partsModel.bulkCreate(partRows, txOpts);
        }

        const cadRows: Array<Record<string, unknown>> = [];
        for (const part of plmSeed.parts) {
          for (const file of part.files ?? []) {
            cadRows.push({
              sap_code: part.sap,
              file_name: file.fileName,
              file_type: file.fileType,
              category: file.category || 'native',
              tool: file.tool || part.tool,
              version: file.rev,
              lock_state: file.lockState,
              locked_by: file.checkedOutBy ?? null,
              locked_by_user_id: null,
              locked_at: file.checkedOutAt ? new Date(file.checkedOutAt) : null,
              note: file.note ?? null,
            });
          }
        }
        if (cadRows.length > 0) {
          await cadModel.bulkCreate(cadRows, txOpts);
        }

        const bomRows: Array<Record<string, unknown>> = [];
        for (const bom of Object.values(plmSeed.boms ?? {})) {
          bom.rows.forEach((row, seq) => {
            bomRows.push({
              product_id: bom.id,
              product_name: bom.productName,
              base_rev: bom.baseRev,
              draft_rev: bom.draftRev,
              feishu_proj_id: bom.feishuProjId,
              sap_status: bom.sapStatus,
              lvl: row.lvl,
              seq,
              sap_code: row.sap,
              qty: row.qty,
              unit: row.unit,
              diff_type: row.diff,
              diff_text: row.diffTxt ?? null,
              note: row.note ?? null,
              data_source: 'seed',
            });
          });
        }
        if (bomRows.length > 0) {
          await bomModel.bulkCreate(bomRows, txOpts);
        }

        const ecnRows = (plmSeed.ecns ?? []).map((ecn) => ({
          ecn_no: ecn.id,
          title: ecn.title,
          status: ecn.status,
          tool: ecn.tool,
          owner_name: ecn.owner,
          ecn_date: ecn.date,
          switch_mode: ecn.switchMode,
          feishu_proj_id: ecn.feishuProjId ?? null,
          feishu_link: ecn.feishuLink,
          sap_sync: ecn.sapSync,
          impact_json: ecn.impact ?? [],
          changes_json: ecn.changes ?? [],
          steps_json: ecn.steps ?? [],
        }));
        if (ecnRows.length > 0) {
          await ecnModel.bulkCreate(ecnRows, txOpts);
        }

        const sapRows = (plmSeed.sapSyncJobs ?? []).map((job) => ({
          job_no: job.id,
          target_type: job.targetType,
          target_id: job.targetId,
          target_label: job.targetLabel,
          mode: job.mode,
          status: job.status,
          passed: Boolean(job.passed),
          checks_json: job.checks ?? [],
          requested_by: job.requestedBy,
          requested_at: job.requestedAt ? new Date(job.requestedAt) : new Date(),
          completed_at: job.completedAt ? new Date(job.completedAt) : null,
          sap_doc_no: job.sapDocNo ?? null,
          message: job.message,
        }));
        if (sapRows.length > 0) {
          await sapModel.bulkCreate(sapRows, txOpts);
        }

        result.seededPlm = true;
        result.counts.plmParts = partRows.length;
        result.counts.plmCadFiles = cadRows.length;
        result.counts.plmBomRows = bomRows.length;
        result.counts.plmEcns = ecnRows.length;
        result.counts.plmSapJobs = sapRows.length;
      });
      logger?.info?.(
        `[@soundworkbench/plugin-rd-workbench] Seeded PLM collections: ${result.counts.plmParts} parts, ${result.counts.plmBomRows} BOM rows, ${result.counts.plmEcns} ECNs.`,
      );
    }
  }

  // 2. Idempotent RD seed: ONLY when rd_projects count === 0 (NEVER overwrite live Meegle data!)
  const projCol = db.getCollection('rd_projects');
  if (projCol) {
    const existingProjCount = await projCol.model.count();
    if (existingProjCount === 0) {
      const rdSeed = loadBundledJson<RdSnapshotPayload>('dev-meegle-snapshot.json');
      const roadmapById = new Map<string, RoadmapItem>(
        (rdSeed.roadmap ?? []).map((rm) => [rm.id, rm]),
      );
      const syncedAt = rdSeed.fetchedAt ? new Date(rdSeed.fetchedAt) : new Date();

      await db.sequelize.transaction(async (transaction: unknown) => {
        const txOpts = { transaction };
        const projModel = db.getCollection('rd_projects')!.model;
        const nodeModel = db.getCollection('rd_workflow_nodes')!.model;

        const projectRows: Array<Record<string, unknown>> = (rdSeed.projects ?? []).map((p) => {
          const rm = roadmapById.get(p.id) ?? null;
          const wf = rdSeed.workflows?.[p.id] ?? null;
          const missingDeliverables = p.ws ? Math.max(0, p.ws.req_t - p.ws.req_f) : 0;
          return {
            work_item_id: p.id,
            name: p.n,
            line_name: p.ln,
            template_name: p.tpl,
            stage: p.st,
            status: p.fin === 1 ? 'done' : 'open',
            is_key_project: p.lv === '公司级',
            is_test: p.tst === 1,
            planned_release_date: p.rel ?? rm?.rel ?? null,
            pvt_date: rm?.pvt ?? null,
            overdue_days: p.od ?? rm?.od ?? 0,
            missing_deliverables_count: missingDeliverables,
            feishu_url: buildFeishuProjectUrl(p.id),
            data_source: 'seed',
            raw_json: {
              project: p,
              roadmap: rm,
              workflowMeta: wf
                ? { stages: wf.stages, hidden_dummy: wf.hidden_dummy ?? 0 }
                : null,
              snapshotToday: rdSeed.today,
            },
            synced_at: syncedAt,
          };
        });

        // Also preserve any roadmap items whose ID was not in projects list
        const seenProjIds = new Set(projectRows.map((r) => r.work_item_id));
        for (const rm of rdSeed.roadmap ?? []) {
          if (seenProjIds.has(rm.id)) continue;
          const wf = rdSeed.workflows?.[rm.id] ?? null;
          projectRows.push({
            work_item_id: rm.id,
            name: rm.n,
            line_name: rm.ln,
            template_name: '产品开发流程',
            stage: rm.st,
            status: 'open',
            is_key_project: rm.lv === '公司级',
            is_test: false,
            planned_release_date: rm.rel ?? null,
            pvt_date: rm.pvt ?? null,
            overdue_days: rm.od ?? 0,
            missing_deliverables_count: 0,
            feishu_url: buildFeishuProjectUrl(rm.id),
            data_source: 'seed',
            raw_json: {
              project: null,
              roadmap: rm,
              workflowMeta: wf
                ? { stages: wf.stages, hidden_dummy: wf.hidden_dummy ?? 0 }
                : null,
              snapshotToday: rdSeed.today,
            },
            synced_at: syncedAt,
          });
        }

        if (projectRows.length > 0) {
          await projModel.bulkCreate(projectRows, txOpts);
        }

        const nodeRows: Array<Record<string, unknown>> = [];
        for (const [projId, wf] of Object.entries(rdSeed.workflows ?? {})) {
          for (const node of wf.nodes ?? []) {
            nodeRows.push({
              project_work_item_id: projId,
              node_key: node.k,
              stage_key: node.st,
              stage_label: node.st,
              lane_key: node.bd,
              node_type: node.g === 1 ? 'gate' : 'activity',
              name: node.n,
              code: node.t || '',
              status: node.s,
              owner_role: node.rl,
              owner_name: (node.ow ?? []).join('、'),
              delay_days: node.dl ?? 0,
              progress_done: node.rf ?? 0,
              progress_total: node.rc ?? 0,
              raw_json: node,
            });
          }
        }
        if (nodeRows.length > 0) {
          await nodeModel.bulkCreate(nodeRows, txOpts);
        }

        result.seededRd = true;
        result.counts.projects = projectRows.length;
        result.counts.workflowNodes = nodeRows.length;
      });
      logger?.info?.(
        `[@soundworkbench/plugin-rd-workbench] Seeded RD collections: ${result.counts.projects} projects, ${result.counts.workflowNodes} workflow nodes.`,
      );
    }
  }


  await seedPlmP2P3Collections(db, result, resolveBundledDataPath, logger);

  return result;
}
