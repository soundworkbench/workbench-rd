import { createIntelIntakeActions, INTEL_INTAKE_COLLECTIONS, ensureIntelIntakeTables } from './intel-intake';
import { createIpdEngineActions } from './plugin-ipd-actions';
import { registerIpdCollections, applyIpdAdditiveSchemaMigration, seedIpdTemplatesAndPreReview } from './ipd';
import { createDefectFeishuActions, DEFECT_FEISHU_COLLECTIONS, ensureDefectFeishuTables } from './defect-feishu';
import type { Database } from '@nocobase/database';
import type { ActionHandler } from '@nocobase/server';
import { requireWorkbenchWriteAccess, sendError } from './auth-helpers';
import { createEcr } from './plm/ecr-service';
import { createBomRollupActions } from './bom-rollup/actions';
import { BOM_ROLLUP_COLLECTIONS, ensureBomRollupTables } from './bom-rollup/collections';
import { createBomSubstituteActions } from './bom-substitute/actions';
import { BOM_SUBSTITUTE_COLLECTIONS, ensureBomSubstituteTables } from './bom-substitute/collections';
import { createCapacityBaselineActions } from './capacity-baseline/actions';
import { CAPACITY_BASELINE_COLLECTIONS, ensureCapacityBaselineTables } from './capacity-baseline/collections';
import { createCollabOpsActions } from './collab-ops/actions';
import { COLLAB_OPS_COLLECTIONS, ensureCollabOpsTables } from './collab-ops/collections';
import { createCommercialLoopActions } from './commercial-loop/actions';
import { COMMERCIAL_LOOP_COLLECTIONS } from './commercial-loop/collections';
import { ensureCommercialLoopTables } from './commercial-loop/ddl';
import { createDraftEbomActions } from './draft-ebom/actions';
import { DRAFT_EBOM_COLLECTIONS, ensureDraftEbomSchema } from './draft-ebom/collections';
import { createDrawingDiffActions } from './drawing-diff/actions';
import { DRAWING_DIFF_COLLECTIONS, ensureDrawingDiffTables } from './drawing-diff/collections';
import { createEcnImpactActions } from './ecn-impact/actions';
import { ECN_IMPACT_COLLECTIONS, ensureEcnImpactTables } from './ecn-impact/collections';
import { createIpdOpsActions } from './ipd-ops/actions';
import { IPD_OPS_COLLECTIONS } from './ipd-ops/collections';
import { createPowerUxActions } from './power-ux/actions';
import { POWER_UX_COLLECTIONS, ensurePowerUxTables } from './power-ux/collections';
import { createWorkboxActions } from './workbox/actions';
import { WORKBOX_COLLECTIONS, ensureWorkboxTables } from './workbox/collections';
import { createParametricLibActions } from './parametric-lib/actions';
import { PARAMETRIC_LIB_COLLECTIONS, ensureParametricLibTables } from './parametric-lib/schema';
import { createDfmeaLabActions } from './dfmea-lab/actions';
import { DFMEA_LAB_COLLECTIONS, ensureDfmeaLabTables } from './dfmea-lab/collections';
import { createFirmwareBomActions } from './firmware-bom/actions';
import { FIRMWARE_BOM_COLLECTIONS, ensureFirmwareBomTables } from './firmware-bom/schema';
import { createDocRmaPilotActions } from './doc-rma-pilot/actions';
import { DOC_RMA_PILOT_COLLECTIONS, ensureDocRmaPilotTables } from './doc-rma-pilot/schema';
import { createDrawingPkgActions } from './plugin-drawing-pkg-actions';
import { DRAWING_PKG_COLLECTIONS, applyDrawingPkgAdditiveSchemaMigration, registerDrawingPkgCollections } from './drawing-pkg/collections';
import { createPartMasterActions } from './part-master/actions';
import { PART_MASTER_COLLECTIONS, applyPartMasterAdditiveSchemaMigration, registerPartMasterCollections } from './part-master/schema';

import { createCbbTrlScoreActions } from './cbb-trl-score/actions';
import { CBB_TRL_SCORE_COLLECTIONS, ensureCbbTrlScoreTables } from './cbb-trl-score/collections';
import { createWave2OpsActions } from './wave2-ops/actions';
import { catalogActions } from './part-selector/catalog';
import { createPartSelectorActions, ensurePartSelectorSchema, externalPartCacheCollection } from './part-selector';
import { createInsightActionsActions, ensureInsightActionsTables, INSIGHT_ACTIONS_COLLECTIONS } from './insight-actions';
import { getGtmActions, GTM_COLLECTIONS, ensureGtmTables } from './gtm';
import { createAccessControlActions } from './access-control';

const collections = [
  ...INTEL_INTAKE_COLLECTIONS,
  ...DEFECT_FEISHU_COLLECTIONS,
  externalPartCacheCollection,
  ...GTM_COLLECTIONS,
  ...INSIGHT_ACTIONS_COLLECTIONS,
  ...CBB_TRL_SCORE_COLLECTIONS,
  ...BOM_ROLLUP_COLLECTIONS,
  ...BOM_SUBSTITUTE_COLLECTIONS,
  ...CAPACITY_BASELINE_COLLECTIONS,
  ...COLLAB_OPS_COLLECTIONS,
  ...COMMERCIAL_LOOP_COLLECTIONS,
  ...DRAFT_EBOM_COLLECTIONS,
  ...DRAWING_DIFF_COLLECTIONS,
  ...ECN_IMPACT_COLLECTIONS,
  ...IPD_OPS_COLLECTIONS,
  ...POWER_UX_COLLECTIONS,
  ...WORKBOX_COLLECTIONS,
  ...PARAMETRIC_LIB_COLLECTIONS,
  ...DFMEA_LAB_COLLECTIONS,
  ...FIRMWARE_BOM_COLLECTIONS,
  ...DOC_RMA_PILOT_COLLECTIONS,
  ...DRAWING_PKG_COLLECTIONS,
  ...PART_MASTER_COLLECTIONS,
];

export function registerEngineering(db: Database) {
  const names = new Set<string>();
  for (const definition of collections) {
    if (names.has(definition.name)) throw new Error('Duplicate collection ' + definition.name);
    names.add(definition.name);
    if (!db.getCollection(definition.name)) db.collection(definition);
  }
  // Attach additive fields to the two existing PLM models before schema sync.
  registerIpdCollections(db);
  registerPartMasterCollections(db);
  registerDrawingPkgCollections(db);
}

export async function ensureEngineering(db: Database) {
  for (const definition of [...IPD_OPS_COLLECTIONS, ...DRAWING_PKG_COLLECTIONS, ...PART_MASTER_COLLECTIONS]) {
    await db.getCollection(definition.name)?.model.sync?.({ alter: false, force: false });
  }
  await applyIpdAdditiveSchemaMigration(db);
  await seedIpdTemplatesAndPreReview(db);
  await ensureIntelIntakeTables(db);
  await ensureDefectFeishuTables(db);
  await ensurePartSelectorSchema(db);
  await ensureGtmTables(db);
  await ensureInsightActionsTables(db);
  await ensureCbbTrlScoreTables(db);
  await ensureBomRollupTables(db);
  await ensureBomSubstituteTables(db);
  await ensureCapacityBaselineTables(db);
  await ensureCollabOpsTables(db);
  await ensureCommercialLoopTables(db);
  await ensureDraftEbomSchema(db);
  await ensureDrawingDiffTables(db);
  await ensureEcnImpactTables(db);
  await ensurePowerUxTables(db);
  await ensureWorkboxTables(db);
  await ensureParametricLibTables(db);
  await ensureDfmeaLabTables(db);
  await ensureFirmwareBomTables(db);
  await ensureDocRmaPilotTables(db);
  await applyDrawingPkgAdditiveSchemaMigration(db);
  await applyPartMasterAdditiveSchemaMigration(db);
}

const ipdQueries = new Set(['ipdTemplates', 'ipdProjectDetail', 'ipdTrEvaluate', 'ipdTasksList', 'ipdIssuesList', 'ipdTimesheetList', 'ipdTimesheetSummary']);

export function engineeringActions(db: Database, reserved: readonly string[]) {
  const engine = createIpdEngineActions(db, {});
  const defects = createDefectFeishuActions(db, { env: {} });
  const modules: Array<Record<string, ActionHandler>> = [
    createBomRollupActions(db),
    createBomSubstituteActions(db),
    createCapacityBaselineActions(db),
    createCollabOpsActions(db),
    createCommercialLoopActions(db),
    createDraftEbomActions(db),
    createDrawingDiffActions(db),
    createEcnImpactActions(db),
    createIpdOpsActions(db, {
      createEcrHook: async ({ issue, metadata, actor, note, transaction }) => {
        const targetMaterial = (
          metadata.suggestedEcrPayload.productCode ||
          issue.projectId ||
          issue.issueCode
        ).trim();
        const evalNote = [metadata.suggestedEcrPayload.evalNote, note?.trim()]
          .filter(Boolean)
          .join(' | ')
          .slice(0, 600);
        const createdEcr = await createEcr(
          db,
          {
            title: metadata.suggestedEcrPayload.title.slice(0, 200),
            reasonType: metadata.suggestedEcrPayload.reasonType,
            targetMaterials: [targetMaterial],
            evalNote,
            submitImmediately: true,
          },
          actor,
          Date.now(),
          transaction,
        );
        return { ecrNo: createdEcr.ecrNo };
      },
    }),
    createPowerUxActions(db),
    createWorkboxActions(db),
    createParametricLibActions(db),
    createDfmeaLabActions(db),
    createFirmwareBomActions(db),
    createDocRmaPilotActions(db),
    createDrawingPkgActions(db),
    createPartMasterActions(db),
    createWave2OpsActions(db),
    createCbbTrlScoreActions(db),
    catalogActions(db),
    // External services stay disabled in the neutral default installation.
    createPartSelectorActions(db, { env: {} }),
    getGtmActions(db),
    createIntelIntakeActions(db, { env: {} }),
    // Only explicit local actions. Public callbacks and outbound delivery are excluded.
    {
      ipdTemplates: engine.ipdTemplates,
      ipdProjectCreate: engine.ipdProjectCreate,
      ipdProjectDetail: engine.ipdProjectDetail,
      ipdNodeUpdate: engine.ipdNodeUpdate,
      ipdDeliverableBind: engine.ipdDeliverableBind,
      ipdPreReviewToggle: engine.ipdPreReviewToggle,
      ipdCommentCreate: engine.ipdCommentCreate,
      ipdTrEvaluate: engine.ipdTrEvaluate,
      ipdTrDecide: engine.ipdTrDecide,
      unifiedDefectsList: defects.unifiedDefectsList,
      unifiedDefectSync: defects.unifiedDefectSync,
    },
    createInsightActionsActions(db, { env: {} }),
    // No role or authentication administration via this public resource.
    { accessProfileMe: createAccessControlActions(db).accessProfileMe },
  ];
  const result: Record<string, ActionHandler> = {};
  for (const actions of modules) {
    for (const [name, handler] of Object.entries(actions)) {
      if (name in result || reserved.includes(name)) throw new Error('Duplicate action ' + name);
      result[name] = async (ctx, next) => {
        const user = ctx.state?.currentUser;
        if (!user?.id || user.isGuest || !String(user.id).trim()) {
          return sendError(ctx, 401, 'UNAUTHENTICATED', '请先登录');
        }
        if (name.startsWith('ipd') && !ipdQueries.has(name)) {
          if (!(await requireWorkbenchWriteAccess(ctx, db, name)).ok) return;
        }
        return handler(ctx, next);
      };
    }
  }
  return result;
}
