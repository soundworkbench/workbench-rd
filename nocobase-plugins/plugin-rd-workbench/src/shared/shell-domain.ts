export const RD_SHELL_DOMAIN = {
  id: 'rd',
  layoutMode: 'inset',
  displayTitle: '研发工作台',
  shortName: '研发',
  group: 'core-process',
  basePath: '/rd',
  legacyPaths: ['/rd-workbench'],
  requiredRoles: ['root', 'rd_builder', 'rd_pmo', 'plm_admin', 'doc_control', 'rd_member', 'rd_viewer', 'admin'],
  menus: [
    { key: 'planning', label: '规划', path: '/rd/planning' },
    { key: 'ipd', label: 'IPD', path: '/rd/ipd' },
    { key: 'plm', label: 'PLM', path: '/rd/plm' },
  ],
} as const;

interface ShellSearchResult {
  id: string;
  label: string;
  path: string;
  detail?: string;
}

interface ShellPendingSummary {
  count: number;
  items: Array<ShellSearchResult & { count: number }>;
}

type RdShellRegistration = typeof RD_SHELL_DOMAIN & {
  searchAdapter?: (query: string) => Promise<ShellSearchResult[]>;
  pendingCountAdapter?: () => Promise<ShellPendingSummary>;
};

export interface RdShellRegistry {
  register(registration: RdShellRegistration): () => void;
  getSnapshot(): readonly { id: string }[];
}
