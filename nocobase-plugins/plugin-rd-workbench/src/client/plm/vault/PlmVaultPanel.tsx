import React, { useMemo, useState } from 'react';
import {
  fetchPlmReleasePkgFileBlob,
  fetchPlmVaultFileBlob,
  fetchPlmVaultHistory,
  PlmApiError,
  releasePlmVaultFile,
} from '../plmApi.js';
import type {
  PlmReleasePackage,
  PlmVaultFile,
  PlmVaultFileCategory,
  PlmVaultFileLifecycle,
  PlmVaultHistoryResponse,
} from '../../../shared/plm/index.js';
import { triggerBlobDownload } from './vaultShared.js';
import { VaultFilesTable } from './VaultFilesTable.js';
import { ReleasePackagesPanel } from './ReleasePackagesPanel.js';
import { CadBridgePanel } from './CadBridgePanel.js';

export {
  VAULT_CATEGORY_LABELS,
  formatBytes,
  isPreviewableFile,
} from './vaultShared.js';
export {
  PlmVaultUploadDrawer,
  PlmVaultPreviewDrawer,
  type PlmVaultUploadDrawerProps,
  type PlmVaultPreviewDrawerProps,
} from './VaultUploadDrawer.js';
export {
  PlmReleasePkgCreateDrawer,
  PlmReleasePkgDetailDrawer,
  type PlmReleasePkgCreateDrawerProps,
  type PlmReleasePkgDetailDrawerProps,
} from './ReleasePackagesPanel.js';

export type PlmVaultPanelMode = 'vault' | 'packages' | 'bridge';

export interface PlmVaultPanelProps {
  mode: PlmVaultPanelMode;
  vaultFiles: PlmVaultFile[];
  releasePkgs: PlmReleasePackage[];
  searchQuery: string;
  loading?: boolean;
  onRefreshVault: () => void;
  onFileUpdated: (file: PlmVaultFile) => void;
  onOpenUploadDrawer: (reviseTarget?: PlmVaultFile) => void;
  onOpenPreviewDrawer: (file: PlmVaultFile) => void;
  onOpen3dViewer?: (file: PlmVaultFile) => void;
  onOpenCreatePkgDrawer: () => void;
  onSelectPkg: (pkg: PlmReleasePackage) => void;
  onOpenCadImport: () => void;
  onToast?: (msg: string) => void;
}

export function PlmVaultPanel({
  mode,
  vaultFiles,
  releasePkgs,
  searchQuery,
  loading = false,
  onRefreshVault,
  onFileUpdated,
  onOpenUploadDrawer,
  onOpenPreviewDrawer,
  onOpen3dViewer,
  onOpenCreatePkgDrawer,
  onSelectPkg,
  onOpenCadImport,
  onToast,
}: PlmVaultPanelProps) {
  const [catFilter, setCatFilter] = useState<'ALL' | PlmVaultFileCategory>('ALL');
  const [lcFilter, setLcFilter] = useState<'ALL' | PlmVaultFileLifecycle>('ALL');
  const [busyFileId, setBusyFileId] = useState<string | null>(null);
  const [busyPkgNo, setBusyPkgNo] = useState<string | null>(null);
  const [expandedHistoryFileId, setExpandedHistoryFileId] = useState<string | null>(null);
  const [historyMap, setHistoryMap] = useState<Record<string, PlmVaultHistoryResponse>>({});
  const [historyLoadingMaster, setHistoryLoadingMaster] = useState<string | null>(null);
  const [sodReleaseTarget, setSodReleaseTarget] = useState<{
    file: PlmVaultFile;
    message: string;
  } | null>(null);
  const [sodOverrideReason, setSodOverrideReason] = useState('');

  const query = searchQuery.trim().toLowerCase();

  const filteredFiles = useMemo(
    () =>
      vaultFiles.filter((f) => {
        if (catFilter !== 'ALL' && f.fileCategory !== catFilter) return false;
        if (lcFilter !== 'ALL' && f.lifecycle !== lcFilter) return false;
        if (query) {
          const hay =
            `${f.fileName} ${f.sapCode} ${f.docMasterId} ${f.version} ${f.cadTool} ${f.sha256} ${f.uploadedBy}`.toLowerCase();
          if (!hay.includes(query)) return false;
        }
        return true;
      }),
    [vaultFiles, catFilter, lcFilter, query],
  );

  const filteredPkgs = useMemo(
    () =>
      releasePkgs.filter((p) => {
        if (!query) return true;
        const hay =
          `${p.pkgNo} ${p.supplierName} ${p.watermarkText} ${p.sapCodes.join(' ')}`.toLowerCase();
        return hay.includes(query);
      }),
    [releasePkgs, query],
  );

  const vaultFileById = useMemo(
    () => new Map(vaultFiles.map((f) => [f.fileId, f])),
    [vaultFiles],
  );

  const handleToggleHistory = async (fileId: string, docMasterId: string) => {
    if (expandedHistoryFileId === fileId) {
      setExpandedHistoryFileId(null);
      return;
    }
    setExpandedHistoryFileId(fileId);
    setHistoryLoadingMaster(docMasterId);
    try {
      const res = await fetchPlmVaultHistory(docMasterId);
      setHistoryMap((prev) => ({ ...prev, [docMasterId]: res }));
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : '加载版本链历史失败');
    } finally {
      setHistoryLoadingMaster(null);
    }
  };

  const handleDownloadFile = async (file: PlmVaultFile) => {
    setBusyFileId(file.fileId);
    try {
      const { blob } = await fetchPlmVaultFileBlob(file.fileId, false);
      triggerBlobDownload(blob, file.fileName);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : '文件下载失败');
    } finally {
      setBusyFileId(null);
    }
  };

  const handleQuickPkgWatermarkedDownload = async (pkg: PlmReleasePackage) => {
    const targetId =
      pkg.fileIds.find((id) => /\.pdf$/i.test(vaultFileById.get(id)?.fileName ?? '')) ??
      pkg.fileIds[0];
    if (!targetId) {
      onToast?.('该外发包内暂无可下载文件');
      return;
    }
    const fallbackName = vaultFileById.get(targetId)?.fileName ?? `${pkg.pkgNo}_${targetId}`;
    setBusyPkgNo(pkg.pkgNo);
    try {
      const { blob, watermarked, fileName } = await fetchPlmReleasePkgFileBlob(pkg.pkgNo, targetId);
      const outName = fileName || fallbackName;
      triggerBlobDownload(blob, outName);
      onRefreshVault();
      onToast?.(
        watermarked
          ? `已动态加盖像素水印并下载 ${outName}`
          : `已完成完整性核验并下载受控文件 ${outName}`,
      );
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : '下载水印受控文件失败');
    } finally {
      setBusyPkgNo(null);
    }
  };

  const handleReleaseAction = async (
    file: PlmVaultFile,
    action: 'release' | 'obsolete',
    overrideReason?: string,
  ) => {
    setBusyFileId(file.fileId);
    try {
      const res = await releasePlmVaultFile({
        fileId: file.fileId,
        action,
        overrideReason: overrideReason?.trim() || undefined,
      });
      onFileUpdated(res.file);
      onRefreshVault();
      if (expandedHistoryFileId) {
        fetchPlmVaultHistory(file.docMasterId)
          .then((hist) => setHistoryMap((prev) => ({ ...prev, [file.docMasterId]: hist })))
          .catch(() => {});
      }
      setSodReleaseTarget(null);
      setSodOverrideReason('');
      onToast?.(
        action === 'release'
          ? `${file.fileName} (${res.file.version}) 已发布受控并物理只读锁定，可加入外发包`
          : `${file.fileName} 已标记作废`,
      );
    } catch (err) {
      if (err instanceof PlmApiError && err.status === 403 && err.code === 'SOD_VIOLATION') {
        setSodReleaseTarget({ file, message: err.message });
      } else {
        onToast?.(err instanceof Error ? err.message : '状态切换失败');
      }
    } finally {
      setBusyFileId(null);
    }
  };

  if (mode === 'vault') {
    return (
      <VaultFilesTable
        loading={loading}
        filteredFiles={filteredFiles}
        catFilter={catFilter}
        lcFilter={lcFilter}
        busyFileId={busyFileId}
        expandedHistoryFileId={expandedHistoryFileId}
        historyMap={historyMap}
        historyLoadingMaster={historyLoadingMaster}
        sodReleaseTarget={sodReleaseTarget}
        sodOverrideReason={sodOverrideReason}
        onCatFilterChange={setCatFilter}
        onLcFilterChange={setLcFilter}
        onSodOverrideReasonChange={setSodOverrideReason}
        onCancelSodPrompt={() => {
          setSodReleaseTarget(null);
          setSodOverrideReason('');
        }}
        onOpenUploadDrawer={onOpenUploadDrawer}
        onOpenPreviewDrawer={onOpenPreviewDrawer}
        onOpen3dViewer={onOpen3dViewer}
        onToggleHistory={(fileId, docMasterId) => void handleToggleHistory(fileId, docMasterId)}
        onDownloadFile={(file) => void handleDownloadFile(file)}
        onReleaseAction={(file, action, reason) => void handleReleaseAction(file, action, reason)}
      />
    );
  }

  if (mode === 'packages') {
    return (
      <ReleasePackagesPanel
        loading={loading}
        filteredPkgs={filteredPkgs}
        busyPkgNo={busyPkgNo}
        onOpenCreatePkgDrawer={onOpenCreatePkgDrawer}
        onSelectPkg={onSelectPkg}
        onQuickWatermarkedDownload={(pkg) => void handleQuickPkgWatermarkedDownload(pkg)}
      />
    );
  }

  return <CadBridgePanel onOpenCadImport={onOpenCadImport} onToast={onToast} />;
}
