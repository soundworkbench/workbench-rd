import type { PlmAvlSupplier, PlmCertStatus, PlmCertType } from '../plm/index.js';

// ==================== Quality Compliance & Procurement AVL Bulk Import Types ====================

export type BulkImportKind = 'compliance_certs' | 'avl_suppliers';

export type BulkImportRowAction = 'insert' | 'update' | 'error';

export interface BulkCertImportRowInput {
  certNo: string;
  certType: PlmCertType;
  material: string;
  productName: string;
  authority: string;
  issuedAt: string;
  expiresAt: string;
  safetyCritical?: boolean;
  fileId?: string | null;
  note?: string;
}

export interface BulkCertImportRowPreview {
  rowIndex: number;
  certNo: string;
  certType?: PlmCertType;
  material?: string;
  productName?: string;
  authority?: string;
  issuedAt?: string;
  expiresAt?: string;
  safetyCritical?: boolean;
  action: BulkImportRowAction;
  expiryStatus?: PlmCertStatus;
  daysRemaining?: number;
  expiringWithin90Days?: boolean;
  errors: string[];
}

export interface BulkCertImportRequest {
  rows?: Record<string, unknown>[];
  csvText?: string;
  dryRun?: boolean;
}

export interface BulkCertImportResponse {
  kind: 'compliance_certs';
  dryRun: boolean;
  totalRows: number;
  validRows: number;
  insertCount: number;
  updateCount: number;
  errorCount: number;
  expiringSoonCount: number;
  expiredCount: number;
  committedCount: number;
  processedAt: string;
  rows: BulkCertImportRowPreview[];
}

export type AvlSupplierRole = PlmAvlSupplier['role'];
export type AvlSupplierStatus = PlmAvlSupplier['status'];

export interface BulkAvlImportRowInput {
  sapCode: string;
  vendor: string;
  role: AvlSupplierRole;
  mpn?: string;
  status: AvlSupplierStatus;
  note?: string;
}

export interface BulkAvlImportRowPreview {
  rowIndex: number;
  sapCode: string;
  partName?: string;
  vendor: string;
  role?: AvlSupplierRole;
  mpn?: string;
  status?: AvlSupplierStatus;
  action: BulkImportRowAction;
  errors: string[];
}

export interface BulkAvlImportRequest {
  rows?: Record<string, unknown>[];
  csvText?: string;
  dryRun?: boolean;
}

export interface BulkAvlImportResponse {
  kind: 'avl_suppliers';
  dryRun: boolean;
  totalRows: number;
  validRows: number;
  affectedPartsCount: number;
  insertCount: number;
  updateCount: number;
  errorCount: number;
  committedPartsCount: number;
  processedAt: string;
  rows: BulkAvlImportRowPreview[];
}
