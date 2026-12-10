import React from 'react';
import type {
  PlanningBundleData,
  RdProject,
  WorkflowData,
} from '../../shared/types.js';
import { useHorizontalGlide } from '../hooks/useGliding.js';
import type { NavKey } from './Sidebar.js';

const TECH_STATUS_OPTIONS = ['ALL', '已成熟', '需迭代', '未掌握', '规划方向'] as const;

interface TopBarProps {
  nav: NavKey;
  scrolled: boolean;
  onToggleMobileNav: () => void;
  // Flow controls
  richProjects: RdProject[];
  currentProject: RdProject | undefined;
  currentWorkflow: WorkflowData | undefined;
  roleFilter: string;
  flowMode: 'l2' | 'l3';
  refreshingProject: boolean;
  onChangeProject: (projectId: string) => void;
  onRefreshProject: () => void;
  onChangeRoleFilter: (role: string) => void;
  onChangeFlowMode: (mode: 'l2' | 'l3') => void;
  // Waist controls
  hasWaistSel: boolean;
  onClearWaist: () => void;
  // Product tree controls
  planning: PlanningBundleData | null;
  ptLine: string;
  ptFamily: string;
  ptQuery: string;
  onChangePtLine: (lineCode: string) => void;
  onChangePtFamily: (famCode: string) => void;
  onChangePtQuery: (query: string) => void;
  // Tech tree controls
  ttStatus: string;
  onChangeTtStatus: (st: string) => void;
}

export function TopBar(props: TopBarProps) {
  const {
    nav,
    scrolled,
    onToggleMobileNav,
    richProjects,
    currentProject,
    currentWorkflow,
    roleFilter,
    flowMode,
    refreshingProject,
    onChangeProject,
    onRefreshProject,
    onChangeRoleFilter,
    onChangeFlowMode,
    hasWaistSel,
    onClearWaist,
    planning,
    ptLine,
    ptFamily,
    ptQuery,
    onChangePtLine,
    onChangePtFamily,
    onChangePtQuery,
    ttStatus,
    onChangeTtStatus,
  } = props;

  const flowPill = useHorizontalGlide(
    `${nav}:${flowMode}`,
    '.cs-tab-pill[data-state="active"]',
  );
  const ptLinePill = useHorizontalGlide(
    `${nav}:${ptLine}:${planning?.lines.length ?? 0}`,
    '.cs-tab-pill[data-state="active"]',
  );
  const ttStatusPill = useHorizontalGlide(
    `${nav}:${ttStatus}`,
    '.cs-tab-pill[data-state="active"]',
  );

  const mobileNavBtn = (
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
  );

  if (nav === 'projects') {
    return (
      <header className="ops-topbar" id="topBar" data-scrolled={scrolled ? 'true' : 'false'}>
        {mobileNavBtn}
        <strong className="ops-topbar-title">研发项目</strong>
      </header>
    );
  }

  if (nav === 'flow') {
    const roles = currentWorkflow
      ? Array.from(new Set(currentWorkflow.nodes.map((n) => n.rl))).sort()
      : [];

    return (
      <header className="ops-topbar" id="topBar" data-scrolled={scrolled ? 'true' : 'false'}>
        {mobileNavBtn}
        <strong className="ops-topbar-title">开发流程</strong>
        <select
          className="cs-select cs-select--strong"
          id="projSwitcher"
          aria-label="切换项目"
          value={currentProject?.id ?? ''}
          onChange={(e) => onChangeProject(e.target.value)}
        >
          {richProjects.map((x) => (
            <option key={x.id} value={x.id}>
              {x.n}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={`ops-icon-btn ops-icon-btn--muted ${refreshingProject ? 'is-spinning' : ''}`}
          id="btnRefreshProject"
          aria-label="手动刷新当前项目流程"
          title="手动刷新当前项目流程"
          disabled={refreshingProject || !currentProject}
          onClick={onRefreshProject}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            width="15"
            height="15"
          >
            <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
            <path d="M3 3v5h5" />
            <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
            <path d="M16 16h5v5" />
          </svg>
        </button>
        <div className="ops-topbar-right">
          <select
            className="cs-select"
            id="roleFilterSel"
            aria-label="按 PDT 角色筛选"
            value={roleFilter}
            onChange={(e) => onChangeRoleFilter(e.target.value)}
          >
            <option value="ALL">全部角色</option>
            {roles.map((r) => (
              <option key={r} value={r}>
                只看 {r}
              </option>
            ))}
          </select>
          <div className="cs-tabs-pill" ref={flowPill.containerRef}>
            {flowPill.rect.ready && (
              <i
                className="cs-tab-pill-thumb"
                aria-hidden="true"
                style={{
                  width: `${flowPill.rect.width}px`,
                  transform: `translate3d(${flowPill.rect.left}px, 0, 0)`,
                }}
              />
            )}
            <button
              type="button"
              className="cs-tab-pill"
              data-fmode="l2"
              data-state={flowMode === 'l2' ? 'active' : 'inactive'}
              onClick={() => onChangeFlowMode('l2')}
            >
              二级活动
            </button>
            <button
              type="button"
              className="cs-tab-pill"
              data-fmode="l3"
              data-state={flowMode === 'l3' ? 'active' : 'inactive'}
              onClick={() => onChangeFlowMode('l3')}
            >
              三级活动
            </button>
          </div>
        </div>
      </header>
    );
  }

  if (nav === 'waist') {
    return (
      <header className="ops-topbar" id="topBar" data-scrolled={scrolled ? 'true' : 'false'}>
        {mobileNavBtn}
        <strong className="ops-topbar-title">细腰架构</strong>
        {hasWaistSel && (
          <button
            type="button"
            className="cs-btn cs-btn--secondary"
            id="btnClearWaist"
            onClick={onClearWaist}
          >
            清除选中
          </button>
        )}
      </header>
    );
  }

  if (nav === 'ptree') {
    const lines = planning?.lines ?? [];
    const curLine = lines.find((l) => l.code === ptLine) ?? lines[0];
    return (
      <header className="ops-topbar" id="topBar" data-scrolled={scrolled ? 'true' : 'false'}>
        {mobileNavBtn}
        <strong className="ops-topbar-title">产品树</strong>
        <div className="cs-tabs-pill" ref={ptLinePill.containerRef}>
          {ptLinePill.rect.ready && (
            <i
              className="cs-tab-pill-thumb"
              aria-hidden="true"
              style={{
                width: `${ptLinePill.rect.width}px`,
                transform: `translate3d(${ptLinePill.rect.left}px, 0, 0)`,
              }}
            />
          )}
          {lines.map((l) => (
            <button
              key={l.code}
              type="button"
              className="cs-tab-pill"
              data-ptline={l.code}
              data-state={ptLine === l.code ? 'active' : 'inactive'}
              onClick={() => onChangePtLine(l.code)}
            >
              {l.short}
            </button>
          ))}
        </div>
        <div className="ops-topbar-right">
          <select
            className="cs-select"
            id="ptFamSel"
            aria-label="按产品类筛选"
            value={ptFamily}
            onChange={(e) => onChangePtFamily(e.target.value)}
          >
            <option value="ALL">全部产品类</option>
            {(curLine?.families ?? []).map((f) => (
              <option key={f.code} value={f.code}>
                {f.name}
              </option>
            ))}
          </select>
          <input
            className="cs-search"
            id="ptSearch"
            type="search"
            placeholder="搜索产品或型号"
            value={ptQuery}
            onChange={(e) => onChangePtQuery(e.target.value)}
            aria-label="搜索产品或型号"
          />
        </div>
      </header>
    );
  }

  return (
    <header className="ops-topbar" id="topBar" data-scrolled={scrolled ? 'true' : 'false'}>
      {mobileNavBtn}
      <strong className="ops-topbar-title">技术树</strong>
      <div className="cs-tabs-pill" ref={ttStatusPill.containerRef}>
        {ttStatusPill.rect.ready && (
          <i
            className="cs-tab-pill-thumb"
            aria-hidden="true"
            style={{
              width: `${ttStatusPill.rect.width}px`,
              transform: `translate3d(${ttStatusPill.rect.left}px, 0, 0)`,
            }}
          />
        )}
        {TECH_STATUS_OPTIONS.map((st) => (
          <button
            key={st}
            type="button"
            className="cs-tab-pill"
            data-ttst={st}
            data-state={ttStatus === st ? 'active' : 'inactive'}
            onClick={() => onChangeTtStatus(st)}
          >
            {st === 'ALL' ? '全部' : st}
          </button>
        ))}
      </div>
    </header>
  );
}
