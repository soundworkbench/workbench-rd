import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAPIClient } from '@nocobase/client';
import type {
  PlanningBundleResponse,
  RdSnapshotResponse,
  RoadmapItem,
} from '../../shared/types';
import {
  fetchPlanningBundle,
  fetchRdSnapshot,
  setWorkbenchApiClient,
} from '../api/workbenchApi';
import type { ActivityPackage, WaistSelection } from '../lib/ipd';
import type { PlmDrawerPayload } from '../plm/PlmDetailContent';
import { PlmView } from '../plm/PlmView';
import { injectWorkbenchStyles } from '../styles/injectStyles';
import { DetailSheet } from './DetailSheet';
import { FlowView } from './FlowView';
import { ProductTreeView } from './ProductTreeView';
import { ProjectsView } from './ProjectsView';
import { RdWorkbenchApp } from './RdWorkbenchApp';
import type { NavKey } from './Sidebar';
import { TechTreeView } from './TechTreeView';
import { WaistView } from './WaistView';

function useSyncApiAndStyles(): void {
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
    if (apiClient) setWorkbenchApiClient(apiClient);
  }, [apiClient]);
}

export function RdWorkbenchBlock({ initialNav }: { initialNav?: NavKey }) {
  return <RdWorkbenchApp initialNav={initialNav} embedded />;
}

export function RdRoadmapBlock() {
  useSyncApiAndStyles();
  const [snapshot, setSnapshot] = useState<RdSnapshotResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [projTab, setProjTab] = useState<'roadmap' | 'list'>('roadmap');
  const [rmLevel, setRmLevel] = useState<'ALL' | '公司级'>('ALL');
  const [ovLine, setOvLine] = useState<string>('ALL');
  const [ovTpl, setOvTpl] = useState<'PDP' | 'ALL'>('PDP');
  const [ovStatus, setOvStatus] = useState<'open' | 'done'>('open');
  const [ovShowTest, setOvShowTest] = useState<boolean>(false);
  const [selectedRm, setSelectedRm] = useState<RoadmapItem | null>(null);

  useEffect(() => {
    let active = true;
    fetchRdSnapshot()
      .then((data) => {
        if (active) setSnapshot(data);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : '加载研发项目失败');
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="cry-rd-root cry-rd-block">
      <div className="cs-app cry-rd-block-shell">
        <div className="ops-main">
          <main className="ops-content">
            {error ? (
              <div className="cs-alert cs-alert--danger">{error}</div>
            ) : !snapshot ? (
              <div className="cs-sheet-panel" style={{ padding: '20px', color: 'var(--cs-muted)' }}>
                正在加载研发项目路线图…
              </div>
            ) : (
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
                isMobileCompact={false}
                selectedRmId={selectedRm?.id ?? null}
                onChangeProjTab={setProjTab}
                onChangeRmLevel={setRmLevel}
                onSelectRoadmapItem={setSelectedRm}
                onChangeOvTpl={setOvTpl}
                onChangeOvStatus={setOvStatus}
                onChangeOvLine={setOvLine}
                onChangeOvShowTest={setOvShowTest}
                onClickProjectRow={(proj) => {
                  const rm = snapshot.roadmap.find((r) => r.id === proj.id);
                  if (rm) setSelectedRm(rm);
                }}
              />
            )}
          </main>
        </div>
        <DetailSheet
          open={Boolean(selectedRm)}
          immediateClose={false}
          swapKey={selectedRm ? `blk-rm-${selectedRm.id}` : 'none'}
          title={selectedRm?.n ?? ''}
          subtitle={
            selectedRm
              ? `${selectedRm.ln} · ${selectedRm.lv} · ${selectedRm.st}阶段`
              : ''
          }
          body={
            selectedRm ? (
              <div className="cs-node-row">
                <div className="cs-deliv-row">
                  <span>计划发布日</span>
                  <strong>{selectedRm.rel || '未填计划'}</strong>
                </div>
                <div className="cs-deliv-row">
                  <span>PVT 试产</span>
                  <strong>{selectedRm.pvt || '未填计划'}</strong>
                </div>
              </div>
            ) : null
          }
          footer={
            <a className="cs-btn cs-btn--primary" href="/rd-workbench/flow">
              打开完整工作台 ↗
            </a>
          }
          focusNodeKey={null}
          onRequestClose={() => setSelectedRm(null)}
        />
      </div>
    </div>
  );
}

export function RdFlowBlock() {
  useSyncApiAndStyles();
  const [snapshot, setSnapshot] = useState<RdSnapshotResponse | null>(null);
  const [projectId, setProjectId] = useState<string>('');
  const [flowMode, setFlowMode] = useState<'l2' | 'l3'>('l2');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [selectedPkg, setSelectedPkg] = useState<ActivityPackage | null>(null);

  useEffect(() => {
    let active = true;
    fetchRdSnapshot()
      .then((data) => {
        if (!active) return;
        setSnapshot(data);
        const first = data.projects.find((p) => p.hasWf === 1 && data.workflows[p.id]);
        if (first) setProjectId(first.id);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const richProjects = useMemo(
    () => (snapshot ? snapshot.projects.filter((p) => p.hasWf === 1 && snapshot.workflows[p.id]) : []),
    [snapshot],
  );
  const workflow = snapshot && projectId ? snapshot.workflows[projectId] : undefined;

  return (
    <div className="cry-rd-root cry-rd-block">
      <div className="cs-app cry-rd-block-shell">
        <div className="ops-main">
          <header className="ops-topbar">
            <strong className="ops-topbar-title">IPD 开发流程</strong>
            <select
              className="cs-select cs-select--strong"
              value={projectId}
              onChange={(e) => {
                setProjectId(e.target.value);
                setSelectedPkg(null);
              }}
            >
              {richProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.n}
                </option>
              ))}
            </select>
            <div className="ops-topbar-right">
              <button
                type="button"
                className="cs-btn cs-btn--secondary"
                onClick={() => setFlowMode((m) => (m === 'l2' ? 'l3' : 'l2'))}
              >
                {flowMode === 'l2' ? '切换三级活动' : '切换二级活动'}
              </button>
              <a className="cs-btn cs-btn--primary" href="/rd-workbench/flow">
                全屏打开
              </a>
            </div>
          </header>
          <main className="ops-content">
            {workflow ? (
              <FlowView
                workflow={workflow}
                flowMode={flowMode}
                roleFilter={roleFilter}
                selectedPkgId={selectedPkg?.id ?? null}
                onSelectPkg={(pkg) => setSelectedPkg(pkg)}
              />
            ) : (
              <div className="cs-sheet-panel" style={{ padding: '20px', color: 'var(--cs-muted)' }}>
                正在加载项目开发流程…
              </div>
            )}
          </main>
        </div>
        <DetailSheet
          open={Boolean(selectedPkg)}
          immediateClose={false}
          swapKey={selectedPkg ? `blk-pkg-${selectedPkg.id}` : 'none'}
          title={selectedPkg?.title ?? ''}
          subtitle={selectedPkg ? `${selectedPkg.stage}阶段 · ${selectedPkg.nodes.length} 项活动` : ''}
          body={
            selectedPkg ? (
              <div>
                {selectedPkg.nodes.map((n) => (
                  <div className="cs-node-row" key={n.k}>
                    <div className="cs-node-name">{n.n}</div>
                    <div className="cs-node-meta">
                      {n.rl} · {n.ow.join('、') || '未指派'}
                    </div>
                  </div>
                ))}
              </div>
            ) : null
          }
          footer={null}
          focusNodeKey={null}
          onRequestClose={() => {
            setSelectedPkg(null);
            setRoleFilter('ALL');
          }}
        />
      </div>
    </div>
  );
}

export function RdPlmBlock() {
  useSyncApiAndStyles();
  const [drawer, setDrawer] = useState<PlmDrawerPayload | null>(null);
  const [toast, setToast] = useState('');

  const handleOpenDrawer = useCallback((payload: PlmDrawerPayload | null) => {
    setDrawer(payload);
  }, []);

  return (
    <div className="cry-rd-root cry-rd-block">
      <div className="cs-app cry-rd-block-shell">
        <div className="ops-main">
          <PlmView
            drawerOpen={Boolean(drawer)}
            onOpenDrawer={handleOpenDrawer}
            onToast={(msg) => setToast(msg)}
          />
        </div>
        <DetailSheet
          open={Boolean(drawer)}
          immediateClose={false}
          swapKey={drawer?.swapKey ?? 'none'}
          title={drawer?.title ?? ''}
          subtitle={drawer?.subtitle ?? ''}
          body={drawer?.body ?? null}
          footer={drawer?.footer ?? null}
          focusNodeKey={null}
          onRequestClose={() => setDrawer(null)}
        />
        {toast && <div className="cs-toast is-show">{toast}</div>}
      </div>
    </div>
  );
}

export function RdPlanningBlock() {
  useSyncApiAndStyles();
  const [planning, setPlanning] = useState<PlanningBundleResponse | null>(null);
  const [view, setView] = useState<'waist' | 'ptree' | 'ttree'>('waist');
  const [waistSel, setWaistSel] = useState<WaistSelection | null>(null);
  const [ptLine, setPtLine] = useState('L2');

  useEffect(() => {
    let active = true;
    fetchPlanningBundle()
      .then((data) => {
        if (active) setPlanning(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="cry-rd-root cry-rd-block">
      <div className="cs-app cry-rd-block-shell">
        <div className="ops-main">
          <header className="ops-topbar">
            <strong className="ops-topbar-title">规划中心视图</strong>
            <div className="ops-topbar-right">
              <button
                type="button"
                className={`cs-btn ${view === 'waist' ? 'cs-btn--primary' : 'cs-btn--secondary'}`}
                onClick={() => setView('waist')}
              >
                细腰架构
              </button>
              <button
                type="button"
                className={`cs-btn ${view === 'ptree' ? 'cs-btn--primary' : 'cs-btn--secondary'}`}
                onClick={() => setView('ptree')}
              >
                产品树
              </button>
              <button
                type="button"
                className={`cs-btn ${view === 'ttree' ? 'cs-btn--primary' : 'cs-btn--secondary'}`}
                onClick={() => setView('ttree')}
              >
                技术树
              </button>
            </div>
          </header>
          <main className="ops-content">
            {!planning ? (
              <div className="cs-sheet-panel" style={{ padding: '20px', color: 'var(--cs-muted)' }}>
                正在加载规划中心架构数据…
              </div>
            ) : view === 'waist' ? (
              <WaistView
                planning={planning}
                waistSel={waistSel}
                onSelectNode={(kind, id) => setWaistSel({ kind, id })}
              />
            ) : view === 'ptree' ? (
              <ProductTreeView
                planning={planning}
                ptLine={ptLine}
                ptFamily="ALL"
                ptQuery=""
                selectedProductId={null}
                onSelectProduct={() => setPtLine(ptLine)}
              />
            ) : (
              <TechTreeView
                planning={planning}
                ttStatus="ALL"
                ttSel={null}
                onSelectTechNode={() => {}}
              />
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
