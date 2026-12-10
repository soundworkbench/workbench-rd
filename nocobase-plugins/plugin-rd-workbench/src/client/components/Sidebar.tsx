import React, { type ReactNode } from 'react';
import { Database, Layers } from 'lucide-react';
import { useVerticalNavGlide } from '../hooks/useGliding';

export type NavKey = 'projects' | 'flow' | 'waist' | 'ptree' | 'ttree' | 'plm';

interface NavItem {
  key: NavKey;
  label: string;
  icon: ReactNode;
}

const NAV_ITEMS: NavItem[] = [
  {
    key: 'projects',
    label: '研发项目',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
        <path d="M3 6h18M3 12h12M3 18h16" />
        <circle cx="15" cy="12" r="2" fill="currentColor" />
        <circle cx="19" cy="18" r="2" fill="currentColor" />
      </svg>
    ),
  },
  {
    key: 'flow',
    label: '开发流程',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
        <rect x="3" y="4" width="6" height="5" rx="1" />
        <rect x="15" y="4" width="6" height="5" rx="1" />
        <rect x="9" y="15" width="6" height="5" rx="1" />
        <path d="M9 6.5h6M12 6.5V15" />
      </svg>
    ),
  },
  {
    key: 'waist',
    label: '细腰架构',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
        <path d="M4 5h16l-4 7 4 7H4l4-7-4-7z" />
      </svg>
    ),
  },
  {
    key: 'ptree',
    label: '产品树',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
        <path d="M4 6h6M4 12h6M10 6v12M10 12h10M10 18h10" />
        <circle cx="20" cy="12" r="1.5" fill="currentColor" />
        <circle cx="20" cy="18" r="1.5" fill="currentColor" />
      </svg>
    ),
  },
  {
    key: 'ttree',
    label: '技术树',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
        <circle cx="12" cy="5" r="2.2" />
        <circle cx="6" cy="18" r="2.2" />
        <circle cx="18" cy="18" r="2.2" />
        <path d="M12 7.2V12m0 0l-5 4m5-4l5 4" />
      </svg>
    ),
  },
  {
    key: 'plm',
    label: 'PLM',
    icon: <Layers size={16} strokeWidth={1.6} aria-hidden="true" />,
  },
];

export function WorkbenchBrandMark({ className = 'ops-logo-mark' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 465 465" fill="none" aria-hidden="true">
      <path
        d="M379.52 85.275V86.35C416.72 123.825 439.71 175.425 439.71 232.395C439.71 289.365 416.72 340.97 379.52 378.44V379.515H464.795V85.27H379.52V85.275Z"
        fill="currentColor"
      />
      <path
        d="M378.445 379.52C340.97 416.72 289.37 439.71 232.4 439.71C175.425 439.71 123.825 416.72 86.355 379.52H85.28V464.795H379.525V379.52H378.445Z"
        fill="currentColor"
      />
      <path
        d="M86.355 85.275C123.83 48.075 175.43 25.085 232.4 25.085C289.37 25.085 340.975 48.075 378.445 85.275H379.52V0H85.275V85.275H86.355Z"
        fill="currentColor"
      />
      <path
        d="M85.275 378.445C48.075 340.97 25.085 289.37 25.085 232.4C25.085 175.43 48.075 123.825 85.275 86.355V85.28H0V379.52H85.275V378.445Z"
        fill="currentColor"
      />
      <path
        d="M232.4 363.25C160.13 363.25 101.545 304.665 101.545 232.395C101.545 160.125 160.13 101.54 232.4 101.54C304.67 101.54 363.255 160.125 363.255 232.395C363.255 304.665 304.67 363.25 232.4 363.25ZM378.445 85.275H86.355C85.995 85.63 85.635 85.99 85.28 86.35V378.44C85.635 378.8 85.995 379.16 86.355 379.515H378.445C378.805 379.16 379.165 378.8 379.52 378.44V86.35C379.165 85.99 378.805 85.63 378.445 85.275Z"
        fill="currentColor"
      />
    </svg>
  );
}

interface SidebarProps {
  activeNav: NavKey;
  collapsed: boolean;
  onSelectNav: (nav: NavKey) => void;
  onBrandHome: () => void;
  onToggleSide: () => void;
}

export function Sidebar({
  activeNav,
  collapsed,
  onSelectNav,
  onBrandHome,
  onToggleSide,
}: SidebarProps) {
  const { navRef, top } = useVerticalNavGlide(activeNav, collapsed);

  return (
    <aside className="ops-sidebar" aria-label="主导航">
      <div className="ops-sidebar-head">
        <a
          className="ops-logo"
          href="#projects"
          id="brandHome"
          title="研发工作台"
          onClick={(e) => {
            e.preventDefault();
            onBrandHome();
          }}
        >
          <WorkbenchBrandMark />
          <span className="ops-logo-title">研发工作台</span>
        </a>
        <button
          type="button"
          className="ops-icon-btn ops-side-toggle"
          id="btnToggleSide"
          aria-label="收起或展开侧栏"
          title="收起/展开侧栏"
          onClick={onToggleSide}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            width="16"
            height="16"
          >
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M9 4v16" />
          </svg>
        </button>
      </div>

      <nav className="ops-nav" id="sideNav" ref={navRef} aria-label="工作台视图">
        <div
          className="ops-nav-glide"
          id="navGlide"
          aria-hidden="true"
          style={{ transform: `translate3d(0, ${top}px, 0)` }}
        />
        {NAV_ITEMS.map((item) => (
          <button
            key={item.key}
            type="button"
            className="ops-nav-btn"
            data-nav={item.key}
            aria-current={activeNav === item.key ? 'page' : undefined}
            title={item.label}
            onClick={() => onSelectNav(item.key)}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      <div className="ops-sidebar-foot">
        <a
          href="/admin"
          className="ops-nav-btn ops-nb-admin-link"
          title="前往 NocoBase 底座（数据表 / 工作流 / MCP）"
        >
          <Database size={15} strokeWidth={1.6} aria-hidden="true" />
          <span>NocoBase 底座</span>
        </a>
      </div>
    </aside>
  );
}
