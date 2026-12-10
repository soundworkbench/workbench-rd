import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  PlmBomResponse,
  PlmCadFile,
  PlmCcbDepartment,
  PlmCreateEcnInput,
  PlmEcn,
  PlmEcnAction,
  PlmEcr,
  PlmEcrAction,
  PlmEcrCreateInput,
  PlmOverviewResponse,
  PlmPart,
  PlmReleasePackage,
  PlmSapSyncJob,
  PlmSapSyncMode,
  PlmSapSyncTargetType,
  PlmSyncHealthResponse,
  PlmSystemBoundaryItem,
  PlmVaultFile,
  PlmWhereUsedResult,
} from '../../shared/plm/index.js';
import {
  createPlmEcn,
  createPlmEcr,
  fetchPlmBom,
  fetchPlmEcns,
  fetchPlmEcrs,
  fetchPlmOverview,
  fetchPlmPartDetail,
  fetchPlmParts,
  fetchPlmReleasePkgs,
  fetchPlmSapSyncQueue,
  fetchPlmSyncHealth,
  fetchPlmVaultFiles,
  PlmApiError,
  runPlmSapSync,
  signoffPlmEcn,
  togglePlmCadLock,
  transitionPlmEcn,
  transitionPlmEcr,
  verifyClosePlmEcn,
} from './plmApi.js';
import type { PlmBomViewMode } from './PlmBomTree.js';
import type { PlmVaultSubTab } from './PlmCadVault.js';
import type { ClientPlmBomSelection } from './plmClientTypes.js';
import { bumpMinorRev, type PlmDrawerPayload } from './PlmDetailContent.js';
import type { PlmChangeSubTab } from './PlmEcnBoard.js';
import type { PlmQualitySubTab } from './PlmQualityComplianceView.js';
import type { Plm3dViewerFileRef } from './Plm3dViewerModal.js';

export type PlmTabKey = 'bom' | 'ecn' | 'cad' | 'quality' | 'sap';

export type ActiveDrawerKind =
  | {
      kind: 'part';
      sap: string;
      part?: PlmPart;
      whereUsed?: PlmWhereUsedResult | null;
      hasSubBom?: boolean;
    }
  | { kind: 'ecn'; id: string }
  | { kind: 'new_ecn' }
  | { kind: 'ecr'; ecrNo: string }
  | { kind: 'new_ecr' }
  | { kind: 'part_request' }
  | { kind: 'baseline'; mode: 'freeze' | 'diff' }
  | { kind: 'cad_import' }
  | { kind: 'vault_upload'; reviseTarget?: PlmVaultFile }
  | { kind: 'vault_preview'; file: PlmVaultFile }
  | { kind: 'pkg_create' }
  | { kind: 'pkg_detail'; pkgNo: string }
  | null;

export interface UsePlmWorkspaceStateArgs {
  initialTab: PlmTabKey;
  initialSubTab?: string;
  initialProductId: string;
  drawerOpen?: boolean;
  onOpenDrawer: (content: PlmDrawerPayload | null, immediate?: boolean) => void;
  onToast?: (message: string) => void;
}

export function usePlmWorkspaceState({
  initialTab,
  initialSubTab,
  initialProductId,
  drawerOpen,
  onOpenDrawer,
  onToast,
}: UsePlmWorkspaceStateArgs) {
  const [tab, setTab] = useState<PlmTabKey>(initialTab);
  const [bomViewMode, setBomViewMode] = useState<PlmBomViewMode>('tree');
  const [changeSubTab, setChangeSubTab] = useState<PlmChangeSubTab>('ecn');
  const [vaultSubTab, setVaultSubTab] = useState<PlmVaultSubTab>('vault');
  const [qualitySubTab, setQualitySubTab] = useState<PlmQualitySubTab>('quality');
  const [bomSelection, setBomSelection] = useState<ClientPlmBomSelection>({
    productId: initialProductId,
  });
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Domain state
  const [overview, setOverview] = useState<PlmOverviewResponse | null>(null);
  const [parts, setParts] = useState<PlmPart[]>([]);
  const [bomResponse, setBomResponse] = useState<PlmBomResponse | null>(null);
  const [ecns, setEcns] = useState<PlmEcn[]>([]);
  const [ecrs, setEcrs] = useState<PlmEcr[]>([]);
  const [vaultFiles, setVaultFiles] = useState<PlmVaultFile[]>([]);
  const [releasePkgs, setReleasePkgs] = useState<PlmReleasePackage[]>([]);
  const [sapJobs, setSapJobs] = useState<PlmSapSyncJob[]>([]);
  const [boundaries, setBoundaries] = useState<PlmSystemBoundaryItem[]>([]);
  const [syncHealth, setSyncHealth] = useState<PlmSyncHealthResponse | null>(null);
  const [latestSapJob, setLatestSapJob] = useState<PlmSapSyncJob | null>(null);

  // Loading & busy states
  const [loading, setLoading] = useState<boolean>(true);
  const [bomLoading, setBomLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyFileKey, setBusyFileKey] = useState<string | null>(null);
  const [transitioningEcn, setTransitioningEcn] = useState<boolean>(false);
  const [signingDept, setSigningDept] = useState<PlmCcbDepartment | null>(null);
  const [verifyingClose, setVerifyingClose] = useState<boolean>(false);
  const [creatingEcn, setCreatingEcn] = useState<boolean>(false);
  const [transitioningEcr, setTransitioningEcr] = useState<boolean>(false);
  const [creatingEcr, setCreatingEcr] = useState<boolean>(false);
  const [runningSapSync, setRunningSapSync] = useState<boolean>(false);
  const [activeDrawer, setActiveDrawer] = useState<ActiveDrawerKind>(null);
  const activeDrawerRef = useRef<ActiveDrawerKind>(null);
  activeDrawerRef.current = activeDrawer;
  const [active3dFile, setActive3dFile] = useState<Plm3dViewerFileRef | null>(null);

  // Sync external navigation targets if props update
  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!initialSubTab) return;
    if (initialSubTab === 'ecr' || initialSubTab === 'ecn') {
      setChangeSubTab(initialSubTab);
    } else if (
      initialSubTab === 'vault' ||
      initialSubTab === 'packages' ||
      initialSubTab === 'bridge'
    ) {
      setVaultSubTab(initialSubTab);
    } else if (
      initialSubTab === 'quality' ||
      initialSubTab === 'rtm' ||
      initialSubTab === 'certs'
    ) {
      setQualitySubTab(initialSubTab);
    }
  }, [initialSubTab]);

  useEffect(() => {
    if (initialProductId) {
      setBomSelection({ productId: initialProductId });
    }
  }, [initialProductId]);

  useEffect(() => {
    if (drawerOpen === false) {
      setActiveDrawer(null);
    }
  }, [drawerOpen]);

  const initialLoadedRef = useRef(false);
  const bomReqSeqRef = useRef(0);

  const loadVaultData = useCallback(async () => {
    try {
      const [vfRes, pkgRes] = await Promise.all([fetchPlmVaultFiles(), fetchPlmReleasePkgs()]);
      setVaultFiles(vfRes.items ?? []);
      setReleasePkgs(pkgRes.items ?? []);
    } catch {
      // non-fatal background load
    }
  }, []);

  const loadAll = useCallback(async (target: ClientPlmBomSelection) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [ovRes, seedPartsRes, bomRes, ecnsRes, sapRes] = await Promise.all([
        fetchPlmOverview(),
        fetchPlmParts({ dataSource: 'seed', page: 1, pageSize: 100 }),
        fetchPlmBom(target.productId, {
          plant: target.plant,
          bomKey: target.bomKey,
          maxDepth: 6,
        }),
        fetchPlmEcns(),
        fetchPlmSapSyncQueue(),
      ]);
      setOverview(ovRes);
      setParts(seedPartsRes.items);
      setBomResponse(bomRes);
      setEcns(ecnsRes.items);
      setSapJobs(sapRes.jobs);
      setBoundaries(sapRes.systemBoundaries);
      initialLoadedRef.current = true;

      Promise.all([
        fetchPlmEcrs().catch(() => null),
        fetchPlmVaultFiles().catch(() => null),
        fetchPlmReleasePkgs().catch(() => null),
        fetchPlmSyncHealth().catch(() => null),
      ]).then(([ecrRes, vfRes, pkgRes, healthRes]) => {
        if (ecrRes) setEcrs(ecrRes.items ?? []);
        if (vfRes) setVaultFiles(vfRes.items ?? []);
        if (pkgRes) setReleasePkgs(pkgRes.items ?? []);
        if (healthRes) setSyncHealth(healthRes);
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PLM 数据加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initialLoadedRef.current) {
      void loadAll(bomSelection);
      return;
    }
    const seq = ++bomReqSeqRef.current;
    setBomLoading(true);
    fetchPlmBom(bomSelection.productId, {
      plant: bomSelection.plant,
      bomKey: bomSelection.bomKey,
      maxDepth: 6,
    })
      .then((res) => {
        if (seq === bomReqSeqRef.current) setBomResponse(res);
      })
      .catch((err) => {
        if (seq === bomReqSeqRef.current) {
          onToast?.(err instanceof Error ? err.message : '切换 EBOM 失败');
        }
      })
      .finally(() => {
        if (seq === bomReqSeqRef.current) setBomLoading(false);
      });
  }, [loadAll, bomSelection, onToast]);

  const handleSelectBom = useCallback(
    (nextSelection: ClientPlmBomSelection) => {
      setBomSelection(nextSelection);
      setTab('bom');
      setBomViewMode('tree');
      setActiveDrawer(null);
      onOpenDrawer(null, true);
    },
    [onOpenDrawer],
  );

  const handleToggleCadLock = useCallback(
    async (part: PlmPart, file: PlmCadFile) => {
      const key = `${part.sap}:${file.fileName}`;
      const isCheckedOut = file.lockState === 'checked_out';
      setBusyFileKey(key);
      try {
        const res = await togglePlmCadLock({
          sap: part.sap,
          fileName: file.fileName,
          action: isCheckedOut ? 'checkin' : 'checkout',
          nextRev: isCheckedOut ? bumpMinorRev(file.rev) : undefined,
          note: isCheckedOut ? '受控检入并升版' : '检出编辑锁定',
        });

        setParts((prev) => prev.map((p) => (p.sap === res.part.sap ? res.part : p)));
        setBomResponse((prev) =>
          prev
            ? {
                ...prev,
                rows: prev.rows.map((r) =>
                  r.sap === res.part.sap ? { ...r, part: res.part } : r,
                ),
                diffSummary: {
                  ...prev.diffSummary,
                  rows: prev.diffSummary.rows.map((r) =>
                    r.sap === res.part.sap ? { ...r, part: res.part } : r,
                  ),
                },
              }
            : prev,
        );
        setActiveDrawer((prev) =>
          prev && prev.kind === 'part' && prev.sap === res.part.sap
            ? { ...prev, part: res.part }
            : prev,
        );
        onToast?.(
          isCheckedOut
            ? `${file.fileName} 已检入升版至 ${res.file.rev}`
            : `${file.fileName} 已检出锁定`,
        );
      } catch (err) {
        if (err instanceof PlmApiError && err.status === 409) {
          onToast?.(`检出冲突：${err.message}`);
        } else {
          onToast?.(err instanceof Error ? err.message : '图档锁定操作失败');
        }
      } finally {
        setBusyFileKey(null);
      }
    },
    [onToast],
  );

  const handleTransitionEcn = useCallback(
    async (
      ecn: PlmEcn,
      action: PlmEcnAction,
      comment?: string,
      overrideReason?: string,
    ) => {
      setTransitioningEcn(true);
      try {
        const res = await transitionPlmEcn(ecn.id, { action, comment, overrideReason });
        setEcns((prev) => prev.map((item) => (item.id === res.ecn.id ? res.ecn : item)));
        if (res.updatedParts.length > 0) {
          const patchMap = new Map(res.updatedParts.map((p) => [p.sap, p]));
          setParts((prev) => prev.map((p) => patchMap.get(p.sap) ?? p));
        }
        if (res.sapJob) {
          setSapJobs((prev) => [res.sapJob!, ...prev]);
          setLatestSapJob(res.sapJob);
        }
        fetchPlmBom(bomSelection.productId, {
          plant: bomSelection.plant,
          bomKey: bomSelection.bomKey,
          maxDepth: 6,
        })
          .then(setBomResponse)
          .catch(() => {});
        fetchPlmOverview().then(setOverview).catch(() => {});

        const actionLabel =
          action === 'submit'
            ? '已提交 CCB 会签'
            : action === 'approve'
              ? '已审批通过，可推送 SAP'
              : action === 'reject'
                ? '已退回修改'
                : '已加入 SAP 抛转队列';
        onToast?.(`${res.ecn.id} ${actionLabel}`);
      } catch (err) {
        if (err instanceof PlmApiError && err.status === 403 && err.code === 'SOD_VIOLATION') {
          throw err;
        }
        onToast?.(err instanceof Error ? err.message : 'ECN 状态流转失败');
      } finally {
        setTransitioningEcn(false);
      }
    },
    [bomSelection, onToast],
  );

  const handleSignoffEcn = useCallback(
    async (
      ecn: PlmEcn,
      dept: PlmCcbDepartment,
      decision: 'approved' | 'rejected',
      comment?: string,
    ) => {
      setSigningDept(dept);
      try {
        const res = await signoffPlmEcn({ ecnId: ecn.id, dept, decision, comment });
        setEcns((prev) => prev.map((item) => (item.id === res.ecn.id ? res.ecn : item)));
        onToast?.(
          decision === 'approved'
            ? `${dept} 已同意会签${res.allApproved ? '（四部门全部通过）' : ''}`
            : `${dept} 已驳回会签`,
        );
      } catch (err) {
        onToast?.(err instanceof Error ? err.message : 'CCB 会签失败');
      } finally {
        setSigningDept(null);
      }
    },
    [onToast],
  );

  const handleVerifyCloseEcn = useCallback(
    async (ecn: PlmEcn, effectiveBatchOrWo: string, note?: string) => {
      setVerifyingClose(true);
      try {
        const res = await verifyClosePlmEcn({ ecnId: ecn.id, effectiveBatchOrWo, note });
        setEcns((prev) => prev.map((item) => (item.id === res.ecn.id ? res.ecn : item)));
        onToast?.(`${res.ecn.id} 已完成生效批次核验闭环（${effectiveBatchOrWo}）`);
      } catch (err) {
        onToast?.(err instanceof Error ? err.message : '批次核验闭环失败');
      } finally {
        setVerifyingClose(false);
      }
    },
    [onToast],
  );

  const handleCreateEcn = useCallback(
    async (input: PlmCreateEcnInput) => {
      setCreatingEcn(true);
      try {
        const res = await createPlmEcn(input);
        setEcns((prev) => [res.ecn, ...prev]);
        setTab('ecn');
        setChangeSubTab('ecn');
        setActiveDrawer({ kind: 'ecn', id: res.ecn.id });
        fetchPlmOverview().then(setOverview).catch(() => {});
        onToast?.(`已创建工程变更单 ${res.ecn.id}`);
      } finally {
        setCreatingEcn(false);
      }
    },
    [onToast],
  );

  const handleCreateEcr = useCallback(
    async (input: PlmEcrCreateInput) => {
      setCreatingEcr(true);
      try {
        const res = await createPlmEcr(input);
        setEcrs((prev) => [res.ecr, ...prev]);
        setTab('ecn');
        setChangeSubTab('ecr');
        setActiveDrawer({ kind: 'ecr', ecrNo: res.ecr.ecrNo });
        onToast?.(`已发起变更申请 ${res.ecr.ecrNo}`);
      } finally {
        setCreatingEcr(false);
      }
    },
    [onToast],
  );

  const handleTransitionEcr = useCallback(
    async (
      ecr: PlmEcr,
      action: PlmEcrAction,
      opts?: { evalNote?: string; switchMode?: string; overrideReason?: string },
    ) => {
      setTransitioningEcr(true);
      try {
        const res = await transitionPlmEcr({
          ecrNo: ecr.ecrNo,
          action,
          evalNote: opts?.evalNote,
          switchMode: opts?.switchMode,
          overrideReason: opts?.overrideReason,
        });
        setEcrs((prev) => prev.map((x) => (x.ecrNo === res.ecr.ecrNo ? res.ecr : x)));
        if (res.createdEcn) {
          setEcns((prev) => [res.createdEcn!, ...prev]);
          setChangeSubTab('ecn');
          setActiveDrawer({ kind: 'ecn', id: res.createdEcn.id });
          fetchPlmOverview().then(setOverview).catch(() => {});
          onToast?.(`已将 ${res.ecr.ecrNo} 转为正式变更单 ${res.createdEcn.id}`);
        } else {
          onToast?.(
            action === 'submit'
              ? `${res.ecr.ecrNo} 已提交评估`
              : action === 'approve'
                ? `${res.ecr.ecrNo} 已批准，可点击「转为正式 ECN」`
                : `${res.ecr.ecrNo} 已驳回`,
          );
        }
      } catch (err) {
        if (err instanceof PlmApiError && err.status === 403 && err.code === 'SOD_VIOLATION') {
          throw err;
        }
        onToast?.(err instanceof Error ? err.message : 'ECR 流转失败');
      } finally {
        setTransitioningEcr(false);
      }
    },
    [onToast],
  );

  const handleRunSapSync = useCallback(
    async (
      targetType: PlmSapSyncTargetType,
      targetId: string,
      mode: PlmSapSyncMode,
    ) => {
      setRunningSapSync(true);
      try {
        const res = await runPlmSapSync({ targetType, targetId, mode });
        setLatestSapJob(res.job);
        setSapJobs((prev) => [res.job, ...prev.filter((j) => j.id !== res.job.id)]);
        if (res.validationPassed) {
          onToast?.(
            mode === 'dry_run'
              ? `预检通过：${res.job.targetLabel}`
              : `已加入 SAP 抛转队列：${res.job.targetLabel}`,
          );
        } else {
          onToast?.(`校验未通过：${res.job.message}`);
        }
      } catch (err) {
        onToast?.(err instanceof Error ? err.message : 'SAP 校验失败');
      } finally {
        setRunningSapSync(false);
      }
    },
    [onToast],
  );

  // Hydrate part detail from server when opened by SAP code alone
  useEffect(() => {
    if (!activeDrawer || activeDrawer.kind !== 'part' || activeDrawer.part) return;
    const localMatch = parts.find((p) => p.sap === activeDrawer.sap);
    if (localMatch) {
      setActiveDrawer((prev) =>
        prev && prev.kind === 'part' && prev.sap === localMatch.sap
          ? { ...prev, part: localMatch }
          : prev,
      );
      return;
    }
    let cancelled = false;
    fetchPlmPartDetail(activeDrawer.sap)
      .then((detail) => {
        if (cancelled) return;
        setActiveDrawer((prev) =>
          prev && prev.kind === 'part' && prev.sap === detail.part.sap
            ? { ...prev, part: detail.part, whereUsed: detail.whereUsed }
            : prev,
        );
      })
      .catch((err) => {
        if (!cancelled) {
          onToast?.(err instanceof Error ? err.message : `未找到物料 ${activeDrawer.sap}`);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeDrawer, parts, onToast]);

  const openPartDrawer = useCallback(
    (part: PlmPart, opts?: { hasSubBom?: boolean }) => {
      if (drawerOpen !== false && activeDrawer?.kind === 'part' && activeDrawer.sap === part.sap) {
        setActiveDrawer(null);
        onOpenDrawer(null);
        return;
      }
      setActiveDrawer({
        kind: 'part',
        sap: part.sap,
        part,
        hasSubBom: opts?.hasSubBom ?? Boolean(part.hasBom),
      });
    },
    [drawerOpen, activeDrawer, onOpenDrawer],
  );

  const openPartSapDrawer = useCallback(
    (sap: string, opts?: { hasSubBom?: boolean }) => {
      if (drawerOpen !== false && activeDrawer?.kind === 'part' && activeDrawer.sap === sap) {
        setActiveDrawer(null);
        onOpenDrawer(null);
        return;
      }
      setActiveDrawer({
        kind: 'part',
        sap,
        hasSubBom: opts?.hasSubBom,
      });
    },
    [drawerOpen, activeDrawer, onOpenDrawer],
  );

  const openEcnDrawer = useCallback(
    (ecn: PlmEcn) => {
      if (drawerOpen !== false && activeDrawer?.kind === 'ecn' && activeDrawer.id === ecn.id) {
        setActiveDrawer(null);
        onOpenDrawer(null);
        return;
      }
      setActiveDrawer({ kind: 'ecn', id: ecn.id });
    },
    [drawerOpen, activeDrawer, onOpenDrawer],
  );

  const openEcrDrawer = useCallback(
    (ecr: PlmEcr) => {
      if (drawerOpen !== false && activeDrawer?.kind === 'ecr' && activeDrawer.ecrNo === ecr.ecrNo) {
        setActiveDrawer(null);
        onOpenDrawer(null);
        return;
      }
      setActiveDrawer({ kind: 'ecr', ecrNo: ecr.ecrNo });
    },
    [drawerOpen, activeDrawer, onOpenDrawer],
  );

  const openNewEcnDrawer = useCallback(() => {
    setActiveDrawer({ kind: 'new_ecn' });
  }, []);

  const openNewEcrDrawer = useCallback(() => {
    setActiveDrawer({ kind: 'new_ecr' });
  }, []);

  const handleSelectTab = useCallback(
    (nextTab: PlmTabKey) => {
      setTab(nextTab);
      setActiveDrawer(null);
      onOpenDrawer(null, true);
    },
    [onOpenDrawer],
  );

  return {
    tab,
    setTab,
    bomViewMode,
    setBomViewMode,
    changeSubTab,
    setChangeSubTab,
    vaultSubTab,
    setVaultSubTab,
    qualitySubTab,
    setQualitySubTab,
    bomSelection,
    searchQuery,
    setSearchQuery,
    overview,
    setOverview,
    parts,
    bomResponse,
    ecns,
    ecrs,
    setEcrs,
    vaultFiles,
    setVaultFiles,
    releasePkgs,
    setReleasePkgs,
    sapJobs,
    boundaries,
    syncHealth,
    latestSapJob,
    loading,
    bomLoading,
    errorMsg,
    busyFileKey,
    transitioningEcn,
    signingDept,
    verifyingClose,
    creatingEcn,
    transitioningEcr,
    creatingEcr,
    runningSapSync,
    activeDrawer,
    setActiveDrawer,
    activeDrawerRef,
    active3dFile,
    setActive3dFile,
    loadAll,
    loadVaultData,
    handleSelectBom,
    handleToggleCadLock,
    handleTransitionEcn,
    handleSignoffEcn,
    handleVerifyCloseEcn,
    handleCreateEcn,
    handleCreateEcr,
    handleTransitionEcr,
    handleRunSapSync,
    openPartDrawer,
    openPartSapDrawer,
    openEcnDrawer,
    openEcrDrawer,
    openNewEcnDrawer,
    openNewEcrDrawer,
    handleSelectTab,
  };
}
