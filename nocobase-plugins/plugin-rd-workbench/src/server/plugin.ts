import { registerRdShellDomain } from './shell-registration';
import { registerEngineering, ensureEngineering, engineeringActions } from './engineering';
import { Plugin } from '@nocobase/server';
import {
  getActorFromContext,
  getQueryString,
  getRequestBody,
  isAuthorizedForHubSummary,
  isAuthorizedForSync,
  sendError,
} from './auth-helpers';
import { RD_WORKBENCH_COLLECTIONS } from './collections';
import { getOrgConfig } from './org-config';
import { getPlanningBundle } from './planning-service';
import { getPlmHubSummaryCounters } from './plm-service';
import { handleActionError, parseOptionalInt, sendJson } from './plugin-action-helpers';
import { createPlmCoreActions } from './plugin-plm-actions';
import { createPlmVaultAndP3Actions } from './plugin-vault-p3-actions';
import {
  buildSnapshotFromDb,
  buildZeroPiiHubSummary,
  claimPendingRefreshJobs,
  completeRefreshJob,
  enqueueProjectRefresh,
  getLatestProjectRefreshStatus,
  syncMeegleToDb,
} from './rd-service';
import { ensurePlmScaleIndexes, syncSapPlmBatch } from './sap-plm-service';
import { seedWorkbenchCollections } from './seed';

const LOGGED_IN_ACTIONS = [
  'snapshot',
  'planningBundle',
  'requestRefresh',
  'refreshStatus',
  'plmOverview',
  'plmParts',
  'plmPartDetail',
  'plmCreatePart',
  'plmUpdatePart',
  'plmWhereUsed',
  'plmBomSearch',
  'plmBom',
  'plmBomDiff',
  'plmEcns',
  'plmCreateEcn',
  'plmTransitionEcn',
  'plmCadLock',
  'plmSapSync',
  // P2 + P3 PLM Governance, Electronic Vault, Quality, Compliance & CAD Bridge actions
  'plmPartSimilar',
  'plmPartRequests',
  'plmPartRequestCreate',
  'plmPartRequestReview',
  'plmBaselines',
  'plmBaselineFreeze',
  'plmBaselineDiff',
  'plmEcrs',
  'plmEcrCreate',
  'plmEcrTransition',
  'plmEcnSignoff',
  'plmEcnVerifyClose',
  'plmVaultFiles',
  'plmVaultHistory',
  'plmVaultUpload',
  'plmVaultUploadInit',
  'plmVaultUploadChunk',
  'plmVaultUploadComplete',
  'plmVaultDownload',
  'plmVaultRelease',
  'plmReleasePkgs',
  'plmReleasePkgCreate',
  'plmReleasePkgDownload',
  'plmReleasePkgFileDownload',
  'plmReleasePkgRevoke',
  'plmQualityIssues',
  'plmQualityCreate',
  'plmQualityUpdate',
  'plmQualityToEcr',
  'plmCerts',
  'plmCertCreate',
  'plmCertUpdate',
  'plmRequirements',
  'plmRequirementCreate',
  'plmRequirementUpdate',
  'plmAvlQualApprove',
  'trReadiness',
  'plmCadBridgeExport',
  'plmCadBomImport',
  'plmSyncHealth',
  // 3D CAD Viewer Markup Annotations
  'plmFileMarkups',
  'plmFileMarkupCreate',
  'plmFileMarkupUpdate',
  'plmFileMarkupToIssue',
  'plmFileMarkupDelete',
];

const TOKEN_OR_ROLE_ACTIONS = [
  'syncMeegle',
  'syncSapPlm',
  'syncRefreshQueue',
  'syncRefreshComplete',
  'hubSummary',
];

export class PluginRdWorkbenchServer extends Plugin {
  private unregisterShell?: () => void;

  private attachShell() {
    this.unregisterShell ??= registerRdShellDomain(this.app.resourceManager, this.db);
  }

  private bootstrapInFlight: Promise<void> | null = null;

  private async runIdempotentBootstrap(): Promise<void> {
    if (this.bootstrapInFlight) {
      return this.bootstrapInFlight;
    }
    const run = (async () => {
      await ensurePlmScaleIndexes(this.db, this.app.log);
      await ensureEngineering(this.db);
      await seedWorkbenchCollections(this.db, this.app.log);
    })();
    this.bootstrapInFlight = run;
    try {
      await run;
    } finally {
      if (this.bootstrapInFlight === run) {
        this.bootstrapInFlight = null;
      }
    }
  }

  async afterAdd(): Promise<void> {}

  async beforeLoad(): Promise<void> {}

  async load(): Promise<void> {
    // 1. Register all 18 native NocoBase collections (visible in native Table/Kanban/Workflow/MCP)
    for (const collectionDef of RD_WORKBENCH_COLLECTIONS) {
      this.db.collection(collectionDef);
    }

    registerEngineering(this.db);
    this.attachShell();
    const engineering = engineeringActions(this.db, [...LOGGED_IN_ACTIONS, ...TOKEN_OR_ROLE_ACTIONS]);

    // 2. Define resourcer resource `rdWorkbench` with all IPD + Planning + PLM + Sync + Hub actions
    this.app.resourcer.define({
      name: 'rdWorkbench',
      actions: {
        // ---- RD Snapshot ----
        snapshot: async (ctx, next) => {
          try {
            sendJson(ctx, await buildSnapshotFromDb(this.db));
          } catch (err) {
            handleActionError(ctx, err);
          }
          await next();
        },

        // ---- Planning Center MCP Bundle ----
        planningBundle: async (ctx, next) => {
          try {
            const refreshParam = getQueryString(ctx, 'refresh');
            const forceRefresh = refreshParam === '1' || refreshParam === 'true';
            sendJson(ctx, await getPlanningBundle({ forceRefresh }));
          } catch (err) {
            handleActionError(ctx, err);
          }
          await next();
        },

        // ---- Single-Project Refresh Queue ----
        requestRefresh: async (ctx, next) => {
          try {
            const body = getRequestBody(ctx);
            const workItemId = String(
              body.workItemId ??
                body.work_item_id ??
                getQueryString(ctx, 'workItemId') ??
                ctx.action?.params?.filterByTk ??
                '',
            );
            const actor = getActorFromContext(ctx);
            const request = await enqueueProjectRefresh(this.db, workItemId, actor.name);
            sendJson(ctx, { ok: true, request });
          } catch (err) {
            handleActionError(ctx, err);
          }
          await next();
        },

        refreshStatus: async (ctx, next) => {
          try {
            const workItemId = String(
              getQueryString(ctx, 'workItemId') ??
                getQueryString(ctx, 'work_item_id') ??
                ctx.action?.params?.filterByTk ??
                '',
            );
            const request = await getLatestProjectRefreshStatus(this.db, workItemId);
            sendJson(ctx, { ok: true, workItemId, request });
          } catch (err) {
            handleActionError(ctx, err);
          }
          await next();
        },

        // ---- Meegle Sync & Host Poller (guarded by rd_meegle_sync/root OR RD_SYNC_TOKEN) ----
        syncMeegle: async (ctx, next) => {
          try {
            if (!(await isAuthorizedForSync(ctx))) {
              sendError(
                ctx,
                403,
                'SYNC_FORBIDDEN',
                '需要 rd_meegle_sync/root 角色或有效 RD_SYNC_TOKEN',
              );
              await next();
              return;
            }
            const body = getRequestBody(ctx);
            sendJson(ctx, await syncMeegleToDb(this.db, body));
          } catch (err) {
            handleActionError(ctx, err);
          }
          await next();
        },

        // ---- SAP S/4HANA Cloud Read-Only Batched PLM Sync (same strict sync auth + zero-PII) ----
        syncSapPlm: async (ctx, next) => {
          try {
            if (!(await isAuthorizedForSync(ctx))) {
              sendError(
                ctx,
                403,
                'SYNC_FORBIDDEN',
                '需要 rd_meegle_sync/root 角色或有效 RD_SYNC_TOKEN',
              );
              await next();
              return;
            }
            const body = getRequestBody(ctx);
            sendJson(ctx, await syncSapPlmBatch(this.db, body));
          } catch (err) {
            handleActionError(ctx, err);
          }
          await next();
        },

        syncRefreshQueue: async (ctx, next) => {
          try {
            if (!(await isAuthorizedForSync(ctx))) {
              sendError(
                ctx,
                403,
                'SYNC_FORBIDDEN',
                '需要 rd_meegle_sync/root 角色或有效 RD_SYNC_TOKEN',
              );
              await next();
              return;
            }
            const limitRaw = getQueryString(ctx, 'limit');
            const claimRaw = getQueryString(ctx, 'claim');
            const limit = limitRaw ? Number.parseInt(limitRaw, 10) || 10 : 10;
            const claim = claimRaw !== '0' && claimRaw !== 'false';
            const jobs = await claimPendingRefreshJobs(this.db, limit, claim);
            sendJson(ctx, { ok: true, count: jobs.length, jobs });
          } catch (err) {
            handleActionError(ctx, err);
          }
          await next();
        },

        syncRefreshComplete: async (ctx, next) => {
          try {
            if (!(await isAuthorizedForSync(ctx))) {
              sendError(
                ctx,
                403,
                'SYNC_FORBIDDEN',
                '需要 rd_meegle_sync/root 角色或有效 RD_SYNC_TOKEN',
              );
              await next();
              return;
            }
            const body = getRequestBody(ctx);
            const requestId = String(
              body.requestId ??
                body.id ??
                getQueryString(ctx, 'requestId') ??
                ctx.action?.params?.filterByTk ??
                '',
            );
            const { requestId: _r, id: _i, ...rest } = body;
            const updated = await completeRefreshJob(this.db, requestId, rest);
            if (!updated) {
              sendError(ctx, 404, 'REFRESH_REQUEST_NOT_FOUND', `未找到刷新任务：${requestId}`);
            } else {
              sendJson(ctx, { ok: true, request: updated });
            }
          } catch (err) {
            handleActionError(ctx, err);
          }
          await next();
        },

        ...engineering,
        ...createPlmCoreActions(this.db),
        ...createPlmVaultAndP3Actions(this.db),

        // ---- Strictly Zero-PII Hub Summary ----
        hubSummary: async (ctx, next) => {
          try {
            if (!(await isAuthorizedForHubSummary(ctx))) {
              sendError(
                ctx,
                401,
                'UNAUTHORIZED',
                '需要有效的 RD_HUB_SUMMARY_TOKEN 或已登录的研发工作台会话',
              );
              await next();
              return;
            }
            const [snapshot, plm] = await Promise.all([
              buildSnapshotFromDb(this.db),
              getPlmHubSummaryCounters(this.db),
            ]);
            const appBaseUrl = (
              process.env.RD_APP_BASE_URL ??
              process.env.APP_PUBLIC_PATH ??
              `${getOrgConfig().defaultHostUrl}/rd-workbench`
            ).trim();
            sendJson(ctx, buildZeroPiiHubSummary(snapshot, appBaseUrl, plm));
          } catch (err) {
            handleActionError(ctx, err);
          }
          await next();
        },
      },
    });

    // 3. ACL: allow loggedIn users for workbench actions; allow public entry for token/role-guarded sync & hubSummary
    // (their handlers enforce strict role check OR timing-safe Bearer token validation!).
    this.app.acl.allow('rdWorkbench', [...LOGGED_IN_ACTIONS, ...Object.keys(engineering)], 'loggedIn');
    this.app.acl.allow('rdWorkbench', TOKEN_OR_ROLE_ACTIONS, 'public');

    // 4. Container restart / hot-upgrade hook: ensure scale indexes & idempotent upgrade seeds run on app afterStart
    if (typeof this.app.on === 'function') {
      this.app.on('afterStart', async () => {
        try {
          await this.afterStart();
        } catch (err) {
          this.app.log?.warn?.(
            `[@soundworkbench/plugin-rd-workbench] afterStart bootstrap warning: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      });
    }
  }

  async install(): Promise<void> {
    await this.db.sync();
    await this.runIdempotentBootstrap();
  }

  async afterEnable(): Promise<void> {
    this.attachShell();
    await this.runIdempotentBootstrap();
  }

  async upgrade(): Promise<void> {
    await this.runIdempotentBootstrap();
  }

  async afterStart(): Promise<void> {
    await this.runIdempotentBootstrap();
  }

  async afterDisable(): Promise<void> {
    this.unregisterShell?.();
    this.unregisterShell = undefined;
  }

  async remove(): Promise<void> { await this.afterDisable(); }
}

export default PluginRdWorkbenchServer;
