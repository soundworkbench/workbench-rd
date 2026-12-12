export type CadToolName = 'SolidWorks' | 'UG' | 'Cadence' | 'Altium';

export type VaultFileCategory =
  | 'native_cad'
  | 'step_3d'
  | 'pdf_2d'
  | 'gerber'
  | 'spec'
  | 'cert'
  | 'avl_report';

export interface AgentConfig {
  baseUrl: string;
  apiToken: string;
  workspaceDir: string;
  defaultTool: CadToolName;
  uiPort: number;
}

export interface WorkspaceConfigFile {
  schema: 'soundworkbench.cad_workspace_config.v1';
  baseUrl: string;
  defaultTool: CadToolName;
  createdAt: string;
}

export interface PlmVaultFile {
  id?: number;
  fileId: string;
  sapCode: string;
  fileName: string;
  fileCategory: VaultFileCategory;
  cadTool: string;
  version: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  lifecycle: string;
  uploadedBy?: string;
  uploadedAt?: string;
  note?: string;
}

export interface PlmVaultFilesListResponse {
  total: number;
  totalAll?: number;
  page?: number;
  pageSize?: number;
  totalPages?: number;
  items: PlmVaultFile[];
  files?: PlmVaultFile[];
}

export interface PlmCadFileLockMeta {
  fileName: string;
  fileType?: string;
  category?: string;
  rev: string;
  tool?: string;
  lockState: 'controlled' | 'checked_out';
  checkedOutBy: string | null;
  lockedByUnionId?: string | null;
  checkedOutAt: string | null;
  updatedAt?: string;
  note?: string;
}

export interface PlmCadLockResponse {
  ok: true;
  part: {
    sap: string;
    name: string;
    rev: string;
    lifecycle: string;
    lockLabel?: string;
  };
  file: PlmCadFileLockMeta;
}

export interface PlmCadBomImportRowInput {
  sapCode: string;
  name?: string;
  qty: number;
  unit?: string;
  designator?: string;
  note?: string;
}

export interface PlmCadBomImportAnalyzedRow {
  lineNo: number;
  sapCode: string;
  inputName: string;
  sapName: string | null;
  sapLifecycle: string | null;
  qty: number;
  unit: string;
  designator?: string;
  matchedInSap: boolean;
  bomDiff: 'matched' | 'added' | 'qty_changed' | 'unmatched_sap';
  currentBomQty: number | null;
  detail: string;
}

export interface PlmCadBomImportResponse {
  tool: string;
  parentMaterial: string;
  totalRows: number;
  matchedCount: number;
  unmatchedCount: number;
  addedCount: number;
  qtyChangedCount: number;
  removedFromCurrentBom: Array<{
    sapCode: string;
    name: string;
    currentBomQty: number;
    unit: string;
  }>;
  rows: PlmCadBomImportAnalyzedRow[];
}

export interface PlmCadBridgeExportResponse {
  format: 'orcad_cis' | 'altium_dblib' | 'solidworks_props';
  fileName: string;
  mimeType: string;
  rowCount: number;
  generatedAt: string;
  content: string;
}

export interface PlmPartSummary {
  sap: string;
  name: string;
  rev: string;
  tool: string;
  category: string;
  reuse: string;
  lifecycle: string;
  spec: string;
  unit: string;
  files?: PlmCadFileLockMeta[];
}

export interface PlmPartsListResponse {
  total: number;
  page: number;
  pageSize: number;
  items: PlmPartSummary[];
}

export interface TrackedWorkspaceFile {
  sapCode: string;
  fileName: string;
  relativePath: string;
  fileId: string;
  fileCategory: VaultFileCategory;
  cadTool: string;
  version: string;
  baseSha256: string;
  sizeBytes: number;
  lockState: 'controlled' | 'checked_out';
  checkedOutBy: string | null;
  checkedOutAt: string | null;
  pulledAt: string;
  lastSyncedAt: string;
}

export interface WorkspaceStateFile {
  schema: 'soundworkbench.cad_workspace_state.v1';
  updatedAt: string;
  files: Record<string, TrackedWorkspaceFile>;
}

export interface WorkspaceFileStatus extends TrackedWorkspaceFile {
  existsOnDisk: boolean;
  readOnlyOnDisk: boolean;
  currentSha256: string | null;
  dirty: boolean;
}

export interface WorkspaceStatusSummary {
  workspaceDir: string;
  baseUrl: string;
  totalFiles: number;
  checkedOutCount: number;
  dirtyCount: number;
  missingCount: number;
  readOnlyCount: number;
  files: WorkspaceFileStatus[];
}

export interface CadBomManifestV1 {
  schema: 'soundworkbench.cad.bom_manifest.v1';
  sourceTool: 'SolidWorks' | 'UG' | string;
  parentSapCode?: string;
  parentName?: string;
  assemblyFile?: string;
  extractedAt?: string;
  properties?: Record<string, string>;
  neutralFiles?: {
    step?: string;
    pdf?: string;
  };
  items: Array<{
    itemNo?: string;
    level?: number;
    sapCode: string;
    name?: string;
    qty: number;
    unit?: string;
    material?: string;
    revision?: string;
    designator?: string;
    note?: string;
  }>;
}
