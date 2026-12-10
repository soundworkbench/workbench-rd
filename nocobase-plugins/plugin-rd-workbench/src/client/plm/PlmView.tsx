import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PlmBomTree } from './PlmBomTree.js';
import { PlmCadVault } from './PlmCadVault.js';
import type { PlmDrawerPayload } from './PlmDetailContent.js';
import { PlmEcnBoard } from './PlmEcnBoard.js';
import { PlmQualityComplianceView } from './PlmQualityComplianceView.js';
import { PlmSapBoundary } from './PlmSapBoundary.js';
import { Plm3dViewerModal } from './Plm3dViewerModal.js';
import { buildPlmDrawerPayload } from './PlmDrawerSync.js';
import { usePlmWorkspaceState, type PlmTabKey } from './usePlmWorkspaceState.js';

export type { PlmTabKey };

export interface PlmViewProps {
  /** Opens or closes the host app's Apple Fluid Spring Right Drawer */
  onOpenDrawer: (content: PlmDrawerPayload | null, immediate?: boolean) => void;
  /** Optional host drawer open state so closing via ESC/drag clears row selection */
  drawerOpen?: boolean;
  /** Jumps from PLM ECN / BOM back to 开发流程 (IPD FlowView) */
  onJumpToFlow?: (projectId: string) => void;
  /** Jumps from PLM Part Where-Used back to 产品树 (ProductTreeView) */
  onJumpToProductTree?: (productName: string) => void;
  /** Optional initial sub-tab when navigated from a cross-link / TR readiness card */
  initialTab?: PlmTabKey;
  /** Optional nested sub-tab hint (e.g. 'ecr', 'vault', 'packages', 'quality', 'rtm', 'certs') */
  initialSubTab?: string;
  /** Optional initial BOM productId when navigated from a cross-link card */
  initialProductId?: string;
  /** Optional scroll state for sticky translucent topbar edge */
  scrolled?: boolean;
  /** Optional mobile sidebar toggle callback */
  onToggleMobileNav?: () => void;
  /** Optional host toast notification callback */
  onToast?: (message: string) => void;
}

const PLM_TABS: Array<{ key: PlmTabKey; label: string }> = [
  { key: 'bom', label: '物料与 EBOM' },
  { key: 'ecn', label: '变更 ECR / ECN' },
  { key: 'cad', label: '图档与外发仓' },
  { key: 'quality', label: '质量与合规' },
  { key: 'sap', label: 'SAP 与系统边界' },
];

export function PlmView({
  onOpenDrawer,
  drawerOpen,
  onJumpToFlow,
  onJumpToProductTree,
  initialTab = 'bom',
  initialSubTab,
  initialProductId = 'DemoDevice-X1',
  scrolled = false,
  onToggleMobileNav,
  onToast,
}: PlmViewProps) {
  const ws = usePlmWorkspaceState({
    initialTab,
    initialSubTab,
    initialProductId,
    drawerOpen,
    onOpenDrawer,
    onToast,
  });

  // Gliding 5-tab pill thumb
  const tabPillRef = useRef<HTMLDivElement | null>(null);
  const [tabThumb, setTabThumb] = useState({ left: 0, width: 0, ready: false });

  useLayoutEffect(() => {
    const sync = () => {
      const box = tabPillRef.current;
      if (!box) return;
      const active = box.querySelector<HTMLElement>('.cs-tab-pill[data-state="active"]');
      if (!active) return;
      setTabThumb({ left: active.offsetLeft, width: active.offsetWidth, ready: true });
    };
    sync();
    const raf = requestAnimationFrame(sync);
    window.addEventListener('resize', sync);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', sync);
    };
  }, [ws.tab]);

  // Sync live drawer payload whenever activeDrawer or underlying data changes
  useEffect(() => {
    const payload = buildPlmDrawerPayload({
      activeDrawer: ws.activeDrawer,
      activeDrawerRef: ws.activeDrawerRef,
      parts: ws.parts,
      ecns: ws.ecns,
      ecrs: ws.ecrs,
      vaultFiles: ws.vaultFiles,
      releasePkgs: ws.releasePkgs,
      overview: ws.overview,
      bomResponse: ws.bomResponse,
      bomSelection: ws.bomSelection,
      busyFileKey: ws.busyFileKey,
      transitioningEcn: ws.transitioningEcn,
      signingDept: ws.signingDept,
      verifyingClose: ws.verifyingClose,
      creatingEcn: ws.creatingEcn,
      transitioningEcr: ws.transitioningEcr,
      creatingEcr: ws.creatingEcr,
      setTab: ws.setTab,
      setChangeSubTab: ws.setChangeSubTab,
      setActiveDrawer: ws.setActiveDrawer,
      setActive3dFile: ws.setActive3dFile,
      setOverview: ws.setOverview,
      setVaultFiles: ws.setVaultFiles,
      setReleasePkgs: ws.setReleasePkgs,
      onOpenDrawer,
      onJumpToFlow,
      onJumpToProductTree,
      onToast,
      handleToggleCadLock: ws.handleToggleCadLock,
      handleTransitionEcn: ws.handleTransitionEcn,
      handleSignoffEcn: ws.handleSignoffEcn,
      handleVerifyCloseEcn: ws.handleVerifyCloseEcn,
      handleCreateEcn: ws.handleCreateEcn,
      handleCreateEcr: ws.handleCreateEcr,
      handleTransitionEcr: ws.handleTransitionEcr,
      handleSelectBom: ws.handleSelectBom,
      loadVaultData: ws.loadVaultData,
    });
    if (payload) {
      onOpenDrawer(payload);
    }
  }, [
    ws.activeDrawer,
    ws.parts,
    ws.ecns,
    ws.ecrs,
    ws.vaultFiles,
    ws.releasePkgs,
    ws.overview,
    ws.bomResponse,
    ws.bomSelection,
    ws.busyFileKey,
    ws.transitioningEcn,
    ws.signingDept,
    ws.verifyingClose,
    ws.creatingEcn,
    ws.transitioningEcr,
    ws.creatingEcr,
    ws.setTab,
    ws.setChangeSubTab,
    ws.setActiveDrawer,
    ws.setActive3dFile,
    ws.setOverview,
    ws.setVaultFiles,
    ws.setReleasePkgs,
    ws.activeDrawerRef,
    onOpenDrawer,
    onJumpToFlow,
    onJumpToProductTree,
    onToast,
    ws.handleToggleCadLock,
    ws.handleTransitionEcn,
    ws.handleSignoffEcn,
    ws.handleVerifyCloseEcn,
    ws.handleCreateEcn,
    ws.handleCreateEcr,
    ws.handleTransitionEcr,
    ws.handleSelectBom,
    ws.loadVaultData,
  ]);

  const searchPlaceholder =
    ws.tab === 'ecn'
      ? '搜索变更单号、ECR、主题或料号'
      : ws.tab === 'cad'
        ? '搜索受控文件、外发供应商或料号'
        : ws.tab === 'quality'
          ? '搜索缺陷单号、需求、认证或二供'
          : '搜索 SAP 料号、名称或规格';

  const selectedSap = ws.activeDrawer?.kind === 'part' ? ws.activeDrawer.sap : null;
  const selectedEcnId = ws.activeDrawer?.kind === 'ecn' ? ws.activeDrawer.id : null;
  const selectedEcrNo = ws.activeDrawer?.kind === 'ecr' ? ws.activeDrawer.ecrNo : null;

  return (
    <div className="plm-root" data-plm-workspace="true" data-plm-active-tab={ws.tab}>
      {/* Single Clean Topbar: Title + Gliding 5-Tab Pill + Live Search & Action */}
      <header
        className="ops-topbar"
        id="topBar"
        data-scrolled={scrolled ? 'true' : 'false'}
      >
        {onToggleMobileNav && (
          <button
            type="button"
            className="ops-icon-btn ops-mobile-toggle"
            id="btnMobileNav"
            aria-label="展开导航菜单"
            title="展开导航菜单"
            onClick={onToggleMobileNav}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              width="18"
              height="18"
            >
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d="M9 4v16" />
            </svg>
          </button>
        )}

        <strong className="ops-topbar-title">PLM</strong>

        <div className="cs-tabs-pill" ref={tabPillRef} role="tablist" aria-label="PLM 模块切换">
          {tabThumb.ready && (
            <i
              className="cs-tab-pill-thumb"
              aria-hidden="true"
              style={{
                width: `${tabThumb.width}px`,
                transform: `translate3d(${tabThumb.left}px, 0, 0)`,
              }}
            />
          )}
          {PLM_TABS.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              className="cs-tab-pill"
              data-plm-tab={item.key}
              aria-selected={ws.tab === item.key}
              data-state={ws.tab === item.key ? 'active' : 'inactive'}
              onClick={() => ws.handleSelectTab(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="ops-topbar-right">
          <input
            className="cs-search"
            id="plmSearch"
            type="search"
            placeholder={searchPlaceholder}
            aria-label="搜索 PLM 数据"
            value={ws.searchQuery}
            onChange={(e) => ws.setSearchQuery(e.target.value)}
          />
          {ws.tab === 'sap' ? (
            <button
              type="button"
              className="cs-btn cs-btn--primary"
              disabled={ws.runningSapSync}
              onClick={() => void ws.handleRunSapSync('bom', ws.bomSelection.productId, 'dry_run')}
            >
              {ws.runningSapSync ? '预检中…' : '运行预检'}
            </button>
          ) : ws.tab === 'ecn' && ws.changeSubTab === 'ecr' ? (
            <button
              type="button"
              className="cs-btn cs-btn--primary"
              data-plm-drawer-trigger="true"
              onClick={ws.openNewEcrDrawer}
            >
              发起 ECR
            </button>
          ) : (
            <button
              type="button"
              className="cs-btn cs-btn--primary"
              id="btnTopNewEcn"
              onClick={ws.openNewEcnDrawer}
            >
              发起工程变更
            </button>
          )}
        </div>
      </header>

      <main className="ops-content" id="mainContent">
        {ws.errorMsg && (
          <div className="plm-error-bar" role="alert">
            <span>PLM 数据加载失败：{ws.errorMsg}</span>
            <button
              type="button"
              className="cs-btn cs-btn--secondary plm-btn-sm"
              onClick={() => void ws.loadAll(ws.bomSelection)}
            >
              重试
            </button>
          </div>
        )}

        {ws.tab === 'bom' && (
          <PlmBomTree
            bomSummaries={ws.overview?.bomSummaries ?? []}
            totalBomHeaders={ws.overview?.counters?.totalBomHeaders}
            bomSelection={ws.bomSelection}
            bomResponse={ws.bomResponse}
            bomLoading={ws.bomLoading}
            viewMode={ws.bomViewMode}
            searchQuery={ws.searchQuery}
            selectedSap={selectedSap}
            loading={ws.loading}
            onChangeViewMode={ws.setBomViewMode}
            onSelectBom={ws.handleSelectBom}
            onSelectPart={ws.openPartDrawer}
            onSelectPartSap={ws.openPartSapDrawer}
            onOpenPartRequest={() => ws.setActiveDrawer({ kind: 'part_request' })}
            onOpenBaselineFreeze={() => ws.setActiveDrawer({ kind: 'baseline', mode: 'freeze' })}
            onOpenBaselineDiff={() => ws.setActiveDrawer({ kind: 'baseline', mode: 'diff' })}
            onOpenCadImport={() => ws.setActiveDrawer({ kind: 'cad_import' })}
            onToast={onToast}
          />
        )}

        {ws.tab === 'ecn' && (
          <PlmEcnBoard
            ecns={ws.ecns}
            ecrs={ws.ecrs}
            subTab={ws.changeSubTab}
            searchQuery={ws.searchQuery}
            selectedEcnId={selectedEcnId}
            selectedEcrNo={selectedEcrNo}
            loading={ws.loading}
            onChangeSubTab={ws.setChangeSubTab}
            onSelectEcn={ws.openEcnDrawer}
            onOpenNewEcn={ws.openNewEcnDrawer}
            onSelectEcr={ws.openEcrDrawer}
            onOpenNewEcr={ws.openNewEcrDrawer}
          />
        )}

        {ws.tab === 'cad' && (
          <PlmCadVault
            parts={ws.parts}
            vaultFiles={ws.vaultFiles}
            releasePkgs={ws.releasePkgs}
            subTab={ws.vaultSubTab}
            searchQuery={ws.searchQuery}
            busyFileKey={ws.busyFileKey}
            loading={ws.loading}
            onChangeSubTab={ws.setVaultSubTab}
            onToggleLock={ws.handleToggleCadLock}
            onSelectPart={(p) => ws.openPartDrawer(p)}
            onRefreshVault={() => void ws.loadVaultData()}
            onVaultFileUpdated={(updated) =>
              ws.setVaultFiles((prev) =>
                prev.map((x) => (x.fileId === updated.fileId ? updated : x)),
              )
            }
            onOpenUploadDrawer={(reviseTarget) =>
              ws.setActiveDrawer({ kind: 'vault_upload', reviseTarget })
            }
            onOpenPreviewDrawer={(file) => ws.setActiveDrawer({ kind: 'vault_preview', file })}
            onOpen3dViewer={(file) => ws.setActive3dFile(file)}
            onOpenCreatePkgDrawer={() => ws.setActiveDrawer({ kind: 'pkg_create' })}
            onSelectPkg={(pkg) => ws.setActiveDrawer({ kind: 'pkg_detail', pkgNo: pkg.pkgNo })}
            onOpenCadImport={() => ws.setActiveDrawer({ kind: 'cad_import' })}
            onToast={onToast}
          />
        )}

        {ws.tab === 'quality' && (
          <PlmQualityComplianceView
            subTab={ws.qualitySubTab}
            defaultMaterial={ws.bomResponse?.bom?.material || ws.bomSelection.productId}
            searchQuery={ws.searchQuery}
            onChangeSubTab={ws.setQualitySubTab}
            onOpenDrawer={(payload) => {
              ws.setActiveDrawer(null);
              onOpenDrawer(payload);
            }}
            onEcrCreatedFromQuality={(ecr) => {
              ws.setEcrs((prev) => [ecr, ...prev]);
            }}
            onJumpToEcr={(ecrNo) => {
              ws.setTab('ecn');
              ws.setChangeSubTab('ecr');
              ws.setActiveDrawer({ kind: 'ecr', ecrNo });
            }}
            onToast={onToast}
          />
        )}

        {ws.tab === 'sap' && (
          <PlmSapBoundary
            bomSummaries={ws.overview?.bomSummaries ?? []}
            ecns={ws.ecns}
            jobs={ws.sapJobs}
            systemBoundaries={ws.boundaries}
            syncHealth={ws.syncHealth}
            latestJob={ws.latestSapJob}
            runningSync={ws.runningSapSync}
            onRunSapSync={ws.handleRunSapSync}
          />
        )}
      </main>

      {ws.active3dFile && (
        <Plm3dViewerModal
          file={ws.active3dFile}
          onClose={() => ws.setActive3dFile(null)}
          onToast={onToast}
          onJumpToQualityIssue={(issueNo) => {
            ws.setActive3dFile(null);
            ws.setTab('quality');
            ws.setQualitySubTab('quality');
            ws.setSearchQuery(issueNo);
          }}
        />
      )}
    </div>
  );
}
