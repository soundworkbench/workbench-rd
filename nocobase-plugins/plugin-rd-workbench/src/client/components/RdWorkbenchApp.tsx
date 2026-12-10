import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAPIClient } from '@nocobase/client';
import type {
  PlanningBundleResponse,
  PlanningLine,
  PlanningProduct,
  RdProject,
  RdSnapshotResponse,
  RoadmapItem,
} from '../../shared/types';
import {
  fetchPlanningBundle,
  fetchProjectRefreshStatus,
  fetchRdSnapshot,
  PlmApiError,
  setWorkbenchApiClient,
  triggerProjectRefresh,
} from '../api/workbenchApi';
import {
  buildPackages,
  type ActivityPackage,
  type TechSelection,
  type TechSelKind,
  type WaistKind,
  type WaistSelection,
} from '../lib/ipd';
import type { PlmDrawerPayload } from '../plm/PlmDetailContent';
import { PlmView } from '../plm/PlmView';
import { injectWorkbenchStyles } from '../styles/injectStyles';
import { DetailSheet } from './DetailSheet';
import { FlowView } from './FlowView';
import { ProductTreeView } from './ProductTreeView';
import { ProjectsView } from './ProjectsView';
import { Sidebar, type NavKey } from './Sidebar';
import { TechTreeView } from './TechTreeView';
import { TopBar } from './TopBar';
import { WaistView } from './WaistView';
import {
  buildSigninRedirectUrl,
  shouldSilentRedirectToSignin,
  useWorkbenchRouter,
} from './useWorkbenchRouter';
import { buildWorkbenchSheetProps, type SheetState } from './WorkbenchDrawers';

export interface RdWorkbenchAppProps {
  initialNav?: NavKey;
  embedded?: boolean;
}

export function RdWorkbenchApp({ initialNav, embedded = false }: RdWorkbenchAppProps) {
  let apiClient: ReturnType<typeof useAPIClient> | null = null;
  try {
    apiClient = useAPIClient();
  } catch {
    apiClient = null;
  }

  useEffect(() => {
    injectWorkbenchStyles();
  }, []);

  useEffect(() => {
    if (apiClient) {
      setWorkbenchApiClient(apiClient);
    }
  }, [apiClient]);

  const [snapshot, setSnapshot] = useState<RdSnapshotResponse | null>(null);
  const [planning, setPlanning] = useState<PlanningBundleResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [authRequired, setAuthRequired] = useState<boolean>(false);
  const [redirectingAuth, setRedirectingAuth] = useState<boolean>(() =>
    shouldSilentRedirectToSignin(apiClient),
  );

  // Projects View filter state
  const [rmLevel, setRmLevel] = useState<'ALL' | '公司级'>('ALL');
  const [ovLine, setOvLine] = useState<string>('ALL');
  const [ovTpl, setOvTpl] = useState<'PDP' | 'ALL'>('PDP');
  const [ovStatus, setOvStatus] = useState<'open' | 'done'>('open');
  const [ovShowTest, setOvShowTest] = useState<boolean>(false);

  // Flow View state
  const [projectId, setProjectId] = useState<string>('DEMO-PROJ-001');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [refreshingProject, setRefreshingProject] = useState<boolean>(false);

  // Waist / Product Tree / Tech Tree state
  const [waistSel, setWaistSel] = useState<WaistSelection | null>(null);
  const [ptLine, setPtLine] = useState<string>('L2');
  const [ptFamily, setPtFamily] = useState<string>('ALL');
  const [ptQuery, setPtQuery] = useState<string>('');
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [ttStatus, setTtStatus] = useState<string>('ALL');
  const [ttSel, setTtSel] = useState<TechSelection | null>(null);

  // Sheet & Toast state
  const [sheet, setSheet] = useState<SheetState>({ type: 'none' });
  const [immediateClose, setImmediateClose] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [toastVisible, setToastVisible] = useState(false);
  const toastTimerRef = useRef<number | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setToastVisible(true);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastVisible(false), 2600);
  }, []);

  const closeSheet = useCallback((immediate = false) => {
    setImmediateClose(immediate);
    setSheet({ type: 'none' });
    setSelectedProductId(null);
  }, []);

  const {
    nav,
    setNav,
    projTab,
    setProjTab,
    flowMode,
    setFlowMode,
    collapsed,
    mobileNavOpen,
    setMobileNavOpen,
    scrolled,
    isMobileCompact,
    plmTarget,
    handleToggleSide,
    handleSelectNav,
    handleBrandHome,
    handleToggleMobileNav,
    handleNavigateToPlm,
  } = useWorkbenchRouter(initialNav, closeSheet);

  const loadData = useCallback(async () => {
    setLoadError(null);
    setAuthRequired(false);
    if (shouldSilentRedirectToSignin(apiClient)) {
      setRedirectingAuth(true);
      if (typeof window !== 'undefined') {
        window.location.replace(buildSigninRedirectUrl());
      }
      return;
    }
    setRedirectingAuth(false);
    try {
      if (apiClient) setWorkbenchApiClient(apiClient);
      const [rdSnap, planBundle] = await Promise.all([
        fetchRdSnapshot(),
        fetchPlanningBundle(),
      ]);
      setSnapshot(rdSnap);
      setPlanning(planBundle);
      const rich = rdSnap.projects.filter((p) => p.hasWf === 1 && rdSnap.workflows[p.id]);
      if (rich.length > 0 && !rdSnap.workflows['DEMO-PROJ-001']) {
        setProjectId(rich[0]!.id);
      }
    } catch (err) {
      if (err instanceof PlmApiError && (err.status === 401 || err.status === 403)) {
        setAuthRequired(true);
      } else {
        setLoadError(err instanceof Error ? err.message : '数据加载失败');
      }
    }
  }, [apiClient]);

  useEffect(() => {
    void loadData();
    return () => {
      if (pollTimerRef.current) window.clearTimeout(pollTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, [loadData]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (sheet.type === 'none') return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          '#detailSheet, .rm-item, .rm-unsched-btn, .rm-m-card, .ipd-l2-card, .ipd-gate-btn, [data-open-proj], .waist-node, .ptree-prod, .ttree-card, .ttree-plat, [data-plm-bom-row], [data-plm-part-row], [data-plm-ecn-card], [data-plm-ecr-card], [data-plm-new-ecn], [data-plm-drawer-trigger], #btnTopNewEcn, [data-plm-cad-row], [data-plm-vault-row], [data-plm-pkg-row], [data-plm-quality-row], [data-plm-cert-row], [data-plm-req-row]',
        )
      ) {
        return;
      }
      if (nav === 'waist' && waistSel) setWaistSel(null);
      if (nav === 'ttree' && ttSel) setTtSel(null);
      closeSheet(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (nav === 'waist' && waistSel) setWaistSel(null);
        if (nav === 'ttree' && ttSel) setTtSel(null);
        closeSheet(false);
        setMobileNavOpen(false);
      }
    };
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [sheet.type, nav, waistSel, ttSel, closeSheet, setMobileNavOpen]);

  const richProjects = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.projects.filter((p) => p.hasWf === 1 && Boolean(snapshot.workflows[p.id]));
  }, [snapshot]);

  const currentProject = useMemo(() => {
    if (!snapshot) return undefined;
    return (
      snapshot.projects.find((p) => p.id === projectId) ??
      richProjects[0] ??
      snapshot.projects[0]
    );
  }, [snapshot, projectId, richProjects]);

  const currentWorkflow = useMemo(() => {
    if (!snapshot || !currentProject) return undefined;
    return snapshot.workflows[currentProject.id];
  }, [snapshot, currentProject]);

  const currentFlowPackages = useMemo(() => {
    if (!currentWorkflow) return { pkgList: [], pkgById: {} as Record<string, ActivityPackage> };
    return buildPackages(currentWorkflow);
  }, [currentWorkflow]);

  const handlePlmOpenDrawer = useCallback(
    (payload: PlmDrawerPayload | null, immediate = false) => {
      if (payload) {
        setImmediateClose(false);
        setSheet({ type: 'plm', payload });
      } else {
        closeSheet(immediate);
      }
    },
    [closeSheet],
  );

  const handlePlmJumpToFlow = useCallback(
    (pid: string) => {
      setProjectId(pid);
      setRoleFilter('ALL');
      setNav('flow');
      closeSheet(true);
    },
    [closeSheet, setNav],
  );

  const handlePlmJumpToProductTree = useCallback(
    (name: string) => {
      setPtQuery(name);
      setPtFamily('ALL');
      setNav('ptree');
      closeSheet(true);
    },
    [closeSheet, setNav],
  );

  const handleManualProjectRefresh = useCallback(async () => {
    if (!currentProject || refreshingProject) return;
    const targetId = currentProject.id;
    setRefreshingProject(true);
    try {
      const res = await triggerProjectRefresh(targetId);
      if (res.request.debounced) {
        showToast('60 秒内已提交刷新请求，正在等待最新流程回传');
      } else {
        showToast(`已提交「${currentProject.n}」流程刷新请求`);
      }

      let attempts = 0;
      const poll = async () => {
        attempts++;
        try {
          const st = await fetchProjectRefreshStatus(targetId);
          if (st.request?.status === 'done') {
            const latestSnap = await fetchRdSnapshot();
            setSnapshot(latestSnap);
            setRefreshingProject(false);
            showToast('当前项目流程已同步最新状态');
            return;
          }
          if (st.request?.status === 'failed') {
            setRefreshingProject(false);
            showToast(st.request.errorMessage || '刷新任务执行失败，请稍后重试');
            return;
          }
        } catch {
          // ignore transient poll error
        }
        if (attempts < 4) {
          pollTimerRef.current = window.setTimeout(poll, 1500);
        } else {
          setRefreshingProject(false);
        }
      };
      pollTimerRef.current = window.setTimeout(poll, 1200);
    } catch {
      setRefreshingProject(false);
      showToast('提交刷新请求失败，请稍后重试');
    }
  }, [currentProject, refreshingProject, showToast]);

  const handleSelectRoadmapItem = useCallback(
    (item: RoadmapItem) => {
      if (sheet.type === 'roadmap' && sheet.item.id === item.id) {
        closeSheet(false);
        return;
      }
      setImmediateClose(false);
      setSheet({ type: 'roadmap', item });
    },
    [sheet, closeSheet],
  );

  const handleClickProjectRow = useCallback(
    (proj: RdProject) => {
      if (snapshot?.workflows[proj.id]) {
        setProjectId(proj.id);
        setRoleFilter('ALL');
        setNav('flow');
        closeSheet(true);
        return;
      }
      const rm = snapshot?.roadmap.find((r) => r.id === proj.id);
      if (rm) {
        setImmediateClose(false);
        setSheet({ type: 'roadmap', item: rm });
      } else {
        showToast('该项目暂未拉取完整流程快照，点击刷新或等待 15 分钟同步后可展开');
      }
    },
    [snapshot, closeSheet, setNav, showToast],
  );

  const handleSelectFlowPkg = useCallback(
    (
      pkg: ActivityPackage,
      _pkgById: Record<string, ActivityPackage>,
      focusKey: string | null,
    ) => {
      if (!currentProject) return;
      if (
        !focusKey &&
        sheet.type === 'pkg' &&
        sheet.pkgId === pkg.id &&
        sheet.projectId === currentProject.id
      ) {
        closeSheet(false);
        return;
      }
      setImmediateClose(false);
      setSheet({
        type: 'pkg',
        projectId: currentProject.id,
        pkgId: pkg.id,
        focusKey,
      });
    },
    [currentProject, sheet, closeSheet],
  );

  const handleSelectWaistNode = useCallback(
    (kind: WaistKind, id: string) => {
      if (waistSel && waistSel.kind === kind && waistSel.id === id) {
        setWaistSel(null);
        closeSheet(false);
        return;
      }
      setWaistSel({ kind, id });
      setImmediateClose(false);
      setSheet({ type: 'waist', kind, id });
    },
    [waistSel, closeSheet],
  );

  const handleSelectProduct = useCallback((product: PlanningProduct, line: PlanningLine) => {
    setSelectedProductId(product.id);
    setImmediateClose(false);
    setSheet({ type: 'product', product, line });
  }, []);

  const handleSelectTechNode = useCallback(
    (kind: TechSelKind, id: string) => {
      if (ttSel && ttSel.kind === kind && ttSel.id === id) {
        setTtSel(null);
        closeSheet(false);
        return;
      }
      setTtSel({ kind, id });
      setImmediateClose(false);
      setSheet({ type: 'tech', kind, id });
    },
    [ttSel, closeSheet],
  );

  const sheetProps = useMemo(
    () =>
      buildWorkbenchSheetProps({
        sheet,
        snapshot,
        planning,
        currentProject,
        currentFlowPackages,
        setProjectId,
        setRoleFilter,
        setNav,
        setPtLine,
        setPtFamily,
        setWaistSel,
        setTtSel,
        setSelectedProductId,
        setImmediateClose,
        setSheet,
        closeSheet,
        handleNavigateToPlm,
      }),
    [
      sheet,
      snapshot,
      planning,
      currentProject,
      currentFlowPackages,
      setNav,
      closeSheet,
      handleNavigateToPlm,
    ],
  );

  if (redirectingAuth) {
    return (
      <div className="cry-rd-root">
        <div className="rd-auth-shell">
          <div className="rd-auth-card">
            <h2 className="rd-auth-title">SoundWorkbench 研发工作台</h2>
            <p className="rd-auth-desc">正在跳转至登录页面…</p>
          </div>
        </div>
      </div>
    );
  }

  if (authRequired) {
    return (
      <div className="cry-rd-root">
        <div className="rd-auth-shell">
          <div className="rd-auth-card">
            <h2 className="rd-auth-title">SoundWorkbench 研发工作台</h2>
            <p className="rd-auth-desc">
              请先登录 NocoBase 账号（支持飞书统一认证）以访问研发项目与 PLM 数据。
            </p>
            <a className="cs-btn cs-btn--primary" href={buildSigninRedirectUrl()}>
              前往登录
            </a>
          </div>
        </div>
      </div>
    );
  }

  const selectedRmId = sheet.type === 'roadmap' ? sheet.item.id : null;
  const selectedPkgId = sheet.type === 'pkg' ? sheet.pkgId : null;

  return (
    <div className={`cry-rd-root ${embedded ? 'cry-rd-embedded' : ''}`}>
      <div
        className={`cs-app ${mobileNavOpen ? 'is-mobile-nav' : ''}`}
        id="csApp"
        data-collapsed={collapsed ? 'true' : 'false'}
      >
        <Sidebar
          activeNav={nav}
          collapsed={collapsed}
          onSelectNav={handleSelectNav}
          onBrandHome={handleBrandHome}
          onToggleSide={handleToggleSide}
        />

        <div className="ops-main">
          {nav === 'plm' ? (
            <PlmView
              initialTab={plmTarget.tab}
              initialSubTab={plmTarget.subTab}
              initialProductId={plmTarget.productId}
              scrolled={scrolled}
              drawerOpen={sheet.type === 'plm'}
              onToggleMobileNav={handleToggleMobileNav}
              onToast={showToast}
              onOpenDrawer={handlePlmOpenDrawer}
              onJumpToFlow={handlePlmJumpToFlow}
              onJumpToProductTree={handlePlmJumpToProductTree}
            />
          ) : (
            <>
              <TopBar
                nav={nav}
                scrolled={scrolled}
                onToggleMobileNav={handleToggleMobileNav}
                richProjects={richProjects}
                currentProject={currentProject}
                currentWorkflow={currentWorkflow}
                roleFilter={roleFilter}
                flowMode={flowMode}
                refreshingProject={refreshingProject}
                onChangeProject={(id) => {
                  setProjectId(id);
                  setRoleFilter('ALL');
                  closeSheet(true);
                }}
                onRefreshProject={handleManualProjectRefresh}
                onChangeRoleFilter={setRoleFilter}
                onChangeFlowMode={setFlowMode}
                hasWaistSel={Boolean(waistSel)}
                onClearWaist={() => {
                  setWaistSel(null);
                  closeSheet(true);
                }}
                planning={planning}
                ptLine={ptLine}
                ptFamily={ptFamily}
                ptQuery={ptQuery}
                onChangePtLine={(lineCode) => {
                  setPtLine(lineCode);
                  setPtFamily('ALL');
                  closeSheet(true);
                }}
                onChangePtFamily={setPtFamily}
                onChangePtQuery={setPtQuery}
                ttStatus={ttStatus}
                onChangeTtStatus={(st) => {
                  setTtStatus(st);
                  setTtSel(null);
                  closeSheet(true);
                }}
              />

              <main className="ops-content" id="mainContent">
                {loadError ? (
                  <section className="cs-sheet-panel" style={{ padding: '24px' }}>
                    <div className="cs-alert cs-alert--danger">
                      数据加载失败：{loadError}
                      <button
                        type="button"
                        className="cs-btn cs-btn--secondary"
                        style={{ marginLeft: '12px' }}
                        onClick={() => void loadData()}
                      >
                        重试
                      </button>
                    </div>
                  </section>
                ) : !snapshot || !planning ? (
                  <section
                    className="cs-sheet-panel"
                    style={{ padding: '24px', color: 'var(--cs-muted)' }}
                  >
                    正在同步研发项目与规划中心数据…
                  </section>
                ) : nav === 'projects' ? (
                  <ProjectsView
                    today={snapshot.today}
                    roadmap={snapshot.roadmap}
                    projects={snapshot.projects}
                    projTab={projTab}
                    rmLevel={rmLevel}
                    ovLine={ovLine}
                    ovTpl={ovTpl}
                    ovStatus={ovStatus}
                    ovShowTest={ovShowTest}
                    isMobileCompact={isMobileCompact}
                    selectedRmId={selectedRmId}
                    onChangeProjTab={(tab) => {
                      setProjTab(tab);
                      closeSheet(true);
                    }}
                    onChangeRmLevel={setRmLevel}
                    onSelectRoadmapItem={handleSelectRoadmapItem}
                    onChangeOvTpl={setOvTpl}
                    onChangeOvStatus={setOvStatus}
                    onChangeOvLine={setOvLine}
                    onChangeOvShowTest={setOvShowTest}
                    onClickProjectRow={handleClickProjectRow}
                  />
                ) : nav === 'flow' && currentWorkflow ? (
                  <FlowView
                    workflow={currentWorkflow}
                    flowMode={flowMode}
                    roleFilter={roleFilter}
                    selectedPkgId={selectedPkgId}
                    onSelectPkg={handleSelectFlowPkg}
                  />
                ) : nav === 'waist' ? (
                  <WaistView
                    planning={planning}
                    waistSel={waistSel}
                    onSelectNode={handleSelectWaistNode}
                  />
                ) : nav === 'ptree' ? (
                  <ProductTreeView
                    planning={planning}
                    ptLine={ptLine}
                    ptFamily={ptFamily}
                    ptQuery={ptQuery}
                    selectedProductId={selectedProductId}
                    onSelectProduct={handleSelectProduct}
                  />
                ) : (
                  <TechTreeView
                    planning={planning}
                    ttStatus={ttStatus}
                    ttSel={ttSel}
                    onSelectTechNode={handleSelectTechNode}
                  />
                )}
              </main>
            </>
          )}
        </div>

        <DetailSheet
          open={sheetProps.open}
          immediateClose={immediateClose}
          swapKey={sheetProps.swapKey}
          title={sheetProps.title}
          subtitle={sheetProps.subtitle}
          body={sheetProps.body}
          footer={sheetProps.footer}
          focusNodeKey={sheetProps.focusNodeKey}
          onRequestClose={() => {
            if (sheet.type === 'waist') setWaistSel(null);
            if (sheet.type === 'tech') setTtSel(null);
            closeSheet(false);
          }}
        />

        <div
          className={`cs-toast ${toastVisible ? 'is-show' : ''}`}
          id="csToast"
          role="status"
          aria-live="polite"
        >
          {toastMsg}
        </div>
      </div>
    </div>
  );
}
