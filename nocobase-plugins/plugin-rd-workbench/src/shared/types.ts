import type { PlmHubSummaryCounters } from './plm-types.js';

export type AccessMode = 'pilot' | 'all_company';

export interface AuthUser {
  unionId: string;
  name: string;
  email: string | null;
  emailVerified: boolean;
  picture: string | null;
  accessMode: AccessMode;
  devBypass?: boolean;
}

export interface AuthMeResponse {
  authenticated: boolean;
  user?: AuthUser;
  accessMode?: AccessMode;
  error?: {
    code: string;
    message: string;
  };
}

// ==================== Meegle RD Snapshot Types ====================

export interface DeliverableFile {
  name: string;
  url?: string;
}

export interface DeliverableItem {
  n: string;
  r: number; // 1 = required, 0 = optional
  f: DeliverableFile[];
}

export type WorkflowNodeStatus = 'finished' | 'doing' | 'not_started';
export type WorkflowBand = 'gate' | 'biz' | 'eng' | 'mfg';

export interface WorkflowNode {
  k: string;
  n: string;
  pk: string;
  st: string;
  bd: WorkflowBand;
  s: WorkflowNodeStatus;
  g: number; // 1 = review gate, 0 = activity
  t: string; // e.g. "DCP0", "TR1·DCP1"
  rl: string; // role name
  ow: string[]; // owner display names (internal RD view only)
  es: string | null;
  ef: string | null;
  as: string | null;
  af: string | null;
  du: number | null;
  dl: number; // delay days
  sp: number; // 1 = suspect instant-finish missing required deliverables
  rc: number; // required deliverable count
  rf: number; // uploaded required deliverable count
  dv: DeliverableItem[];
  pr: string[];
  nx: string[];
}

export interface WorkflowData {
  stages: string[];
  hidden_dummy: number;
  nodes: WorkflowNode[];
}

export interface WorkflowSummary {
  total: number;
  done: number;
  doing: number;
  delay: number;
  suspect: number;
  req_t: number;
  req_f: number;
}

export interface RoadmapItem {
  id: string;
  n: string;
  sn: string;
  ln: string;
  lv: string;
  st: string;
  rt: number;
  doing: string[];
  rel: string | null;
  pvt: string | null;
  dvt: string | null;
  dlv: string | null;
  od: number;
  left: number | null;
  hasWf: number;
}

export interface RdProject {
  source?: 'native' | 'external';
  id: string;
  n: string;
  tpl: string;
  st: string;
  fin: number;
  ln: string;
  lv: string;
  rt: number;
  up: string;
  tst: number;
  hasWf: number;
  ws: WorkflowSummary | null;
  rel: string | null;
  od: number;
}

export type SnapshotSourceStatus = 'live' | 'file-fallback' | 'dev-fallback';

export interface RdSnapshotPayload {
  today: string;
  fetchedAt: string;
  roadmap: RoadmapItem[];
  projects: RdProject[];
  workflows: Record<string, WorkflowData>;
}

export interface RdSnapshotResponse extends RdSnapshotPayload {
  sourceStatus: SnapshotSourceStatus;
}

// ==================== Single-Project Refresh Queue ====================

export type RefreshRequestStatus = 'pending' | 'running' | 'done' | 'failed';

export interface RefreshRequestRecord {
  id: string;
  workItemId: string;
  status: RefreshRequestStatus;
  requestedBy: string;
  requestedAt: string;
  completedAt: string | null;
  errorMessage: string | null;
  debounced?: boolean;
}

// ==================== Planning Center Types ====================

export interface PlanningIndustryNode {
  id: string;
  name: string;
  sids?: string[];
}

export interface PlanningIndustryGroup {
  id: string;
  name: string;
  nodes: PlanningIndustryNode[];
}

export interface PlanningApplicationNode {
  id: string;
  name: string;
}

export interface PlanningApplicationGroup {
  id: string;
  name: string;
  nodes: PlanningApplicationNode[];
}

export interface PlanningFamily {
  code: string;
  name: string;
  st: string;
  note: string;
}

export interface PlanningLine {
  code: string;
  name: string;
  short: string;
  desc: string;
  families: PlanningFamily[];
}

export interface PlanningPlatform {
  id: string;
  name: string;
  st: string;
  owner?: string;
  scope?: string;
  note?: string;
  assets?: string[];
}

export interface PlanningTechPlatform {
  id: string;
  name: string;
  scope?: string;
}

export interface PlanningTechItem {
  id: string;
  name: string;
  sourceIds?: string[];
  status: string;
  hist: string[];
  period?: string;
  note?: string;
  subs?: string[];
}

export interface PlanningTechDomain {
  id: string;
  name: string;
  techs: PlanningTechItem[];
}

export interface PlanningSeries {
  id: string;
  name: string;
  fc: string;
  ln: string;
  res: boolean;
}

export interface PlanningProduct {
  id: string;
  c: string;
  n: string;
  fc: string;
  sr: string;
  st: string;
  ns?: string;
  s?: string;
  u?: string;
  tags?: string[];
  maturity?: string;
}

export interface PlanningLinks {
  famInd: Record<string, string[]>;
  famApp: Record<string, string[]>;
  famPlat: Record<string, string[]>;
  platTp: Record<string, string[]>;
  tpTech: Record<string, string[]>;
}

export type PlanningSourceStatus = 'live' | 'cached' | 'dev-fallback' | 'degraded';

export interface PlanningBundleData {
  meta: {
    version: string;
    updatedAt: string;
    source: string;
  };
  industries: PlanningIndustryGroup[];
  applications: PlanningApplicationGroup[];
  lines: PlanningLine[];
  platforms: PlanningPlatform[];
  techPlatforms: PlanningTechPlatform[];
  techDomains: PlanningTechDomain[];
  cbbs: Array<{ id: string; name: string; note?: string }>;
  series: PlanningSeries[];
  products: PlanningProduct[];
  links: PlanningLinks;
}

export interface PlanningBundleResponse extends PlanningBundleData {
  sourceStatus: PlanningSourceStatus;
  cachedAt: string;
  revisions: Record<string, number>;
}

// ==================== Hub Zero-PII Summary ====================

export interface StageDistributionItem {
  stage: string;
  count: number;
}

export interface HubRdSummary {
  asOf: string;
  totalProjects: number;
  formalPdpInProgress: number;
  stageDistribution: StageDistributionItem[];
  overdueMilestoneCount: number;
  missingDeliverableProjects: number;
  linkUrl: string;
  plm?: PlmHubSummaryCounters;
}
