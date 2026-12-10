/**
 * Shared TypeScript definitions for the NocoBase 2.2.57 Native Hybrid Workbench 2.0 bootstrapper.
 * All structures strictly preserve live physical tables and existing user UI customizations.
 */

export type FieldEnumColor =
  | 'default'
  | 'blue'
  | 'geekblue'
  | 'cyan'
  | 'purple'
  | 'green'
  | 'success'
  | 'processing'
  | 'warning'
  | 'orange'
  | 'error'
  | 'red'
  | 'magenta'
  | 'gold'
  | 'lime'
  | 'volcano';

export interface FieldEnumOption {
  value: string;
  label: string;
  color: FieldEnumColor;
}

export interface FieldUiSchema {
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  title: string;
  'x-component': string;
  'x-component-props'?: Record<string, unknown>;
  enum?: FieldEnumOption[];
}

export interface CollectionFieldMetadata {
  name: string;
  type: 'string' | 'text' | 'integer' | 'double' | 'boolean' | 'date' | 'jsonb';
  interface: 'input' | 'textarea' | 'select' | 'checkbox' | 'integer' | 'number' | 'datetime' | 'url' | 'json';
  unique?: boolean;
  allowNull?: boolean;
  defaultValue?: unknown;
  sortable?: boolean;
  filterable?: boolean;
  uiSchema: FieldUiSchema;
}

export interface CollectionMetadataDefinition {
  name: string;
  title: string;
  description: string;
  primaryKey: 'id';
  createdAt: true;
  updatedAt: true;
  /** Always false so NocoBase NEVER drops/recreates/alters existing physical Postgres tables. */
  autoCreate: false;
  /** Origin tag for safe auditability in NocoBase Collection Manager. */
  origin: 'plugin-rd-workbench';
  /** Default display title field for detail drawers, kanban cards, and calendar events. */
  titleField: string;
  fields: CollectionFieldMetadata[];
}

export interface AntdThemeDefinition {
  /** Deterministic theme display name used for idempotency checks. */
  name: string;
  mode: 'light' | 'dark';
  algorithm: 'defaultAlgorithm' | 'darkAlgorithm';
  optional: boolean;
  isBuiltIn: boolean;
  config: {
    name: string;
    algorithm: 'defaultAlgorithm' | 'darkAlgorithm';
    token: Record<string, string | number | boolean>;
    components?: Record<string, Record<string, string | number | boolean>>;
  };
}

export interface NocoBaseUiSchemaNode {
  type: 'void' | 'object' | 'array' | 'string' | 'number' | 'boolean';
  name?: string;
  title?: string;
  'x-uid'?: string;
  'x-component'?: string;
  'x-component-props'?: Record<string, unknown>;
  'x-decorator'?: string;
  'x-decorator-props'?: Record<string, unknown>;
  'x-settings'?: string;
  'x-toolbar'?: string;
  'x-initializer'?: string;
  'x-collection-field'?: string;
  'x-read-pretty'?: boolean;
  'x-use-component-props'?: string;
  'x-use-decorator-props'?: string;
  'x-acl-action'?: string;
  'x-action'?: string;
  'x-action-settings'?: Record<string, unknown>;
  'x-async'?: boolean;
  'x-index'?: number;
  properties?: Record<string, NocoBaseUiSchemaNode>;
}

export interface WorkbenchTabDefinition {
  /** Deterministic tab key (e.g. 'rd-v2-projects-roadmap'). */
  key: string;
  /** Deterministic NocoBase schemaUid for this tab's Grid container. */
  schemaUid: string;
  title: string;
  icon: string;
  /** Ordered Grid.Row schema nodes inserted into this tab's Grid via uiSchemas:insertAdjacent. */
  rows: NocoBaseUiSchemaNode[];
}

export interface WorkbenchPageDefinition {
  /** Stable page slug (e.g. 'rd-v2-projects'). */
  key: string;
  /** Deterministic NocoBase route schemaUid. */
  schemaUid: string;
  /** Optional deterministic menuSchemaUid for NocoBase 2.x desktopRoutes. */
  menuSchemaUid: string;
  title: string;
  icon: string;
  description: string;
  enableTabs: boolean;
  /** For multi-tab pages (enableTabs=true), each tab becomes a child route (type='tabs'). */
  tabs?: WorkbenchTabDefinition[];
  /** For single-view pages (enableTabs=false), rows are inserted directly into the page Grid. */
  gridUid?: string;
  rows?: NocoBaseUiSchemaNode[];
}

export interface WorkbenchMenuGroupDefinition {
  key: string;
  schemaUid: string;
  title: string;
  icon: string;
  pages: WorkbenchPageDefinition[];
}

export interface DesktopRouteRecord {
  id: number | string;
  parentId?: number | string | null;
  title?: string;
  type?: 'group' | 'page' | 'tabs' | 'link' | 'flowPage';
  icon?: string;
  schemaUid?: string;
  menuSchemaUid?: string;
  enableTabs?: boolean;
  enableHeader?: boolean;
  hidden?: boolean;
  options?: Record<string, unknown>;
}

export interface ExistingCollectionRecord {
  name: string;
  title?: string;
  fields?: Array<{ name: string; type?: string; interface?: string; uiSchema?: Record<string, unknown> }>;
}

export interface ExistingThemeRecord {
  id: number | string;
  optional?: boolean;
  isBuiltIn?: boolean;
  config?: {
    name?: string;
    [key: string]: unknown;
  };
}

export interface SystemSettingsRecord {
  id?: number | string;
  title?: string;
  options?: {
    themeId?: number | string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export type BootstrapScope = 'metadata' | 'theme' | 'routes';

export interface BootstrapCliOptions {
  baseUrl: string;
  token: string;
  dryRun: boolean;
  verifyOnly: boolean;
  reset: boolean;
  only: BootstrapScope[];
  roles: string[];
  json: boolean;
}

export type StepOutcome = 'created' | 'skipped' | 'reset_recreated' | 'planned_create' | 'verified' | 'missing' | 'warning';

export interface BootstrapStepLog {
  phase: BootstrapScope | 'roles';
  target: string;
  outcome: StepOutcome;
  detail: string;
}

export interface BootstrapSummary {
  ok: boolean;
  mode: 'apply' | 'dry-run' | 'verify-only';
  reset: boolean;
  baseUrl: string;
  only: BootstrapScope[];
  roles: string[];
  counts: {
    created: number;
    skipped: number;
    resetRecreated: number;
    plannedCreate: number;
    verified: number;
    missing: number;
    warnings: number;
  };
  steps: BootstrapStepLog[];
}
