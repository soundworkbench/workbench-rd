// Re-export canonical PLM domain types from the single source of truth
export * from '../../shared/plm/index.js';

import { DEFAULT_PRODUCT_TYPE_LABELS } from '../../shared/plm/index.js';

// ==================== Client-Only UI View-State Types ====================

export interface ClientPlmBomSelection {
  productId: string;
  plant?: string;
  bomKey?: string;
  label?: string;
}

// ==================== SAP Material Type UI Badge Helper ====================

export function getSapTypeMeta(productType?: string): {
  code: string;
  shortLabel: string;
  label: string;
  className: string;
} | null {
  const code = (productType ?? '').trim().toUpperCase();
  if (!code) return null;
  if (code === 'FERT') {
    return {
      code,
      shortLabel: '成品',
      label: '成品 FERT',
      className: 'plm-sap-type plm-sap-type--fert',
    };
  }
  if (code === 'HALB') {
    return {
      code,
      shortLabel: '半成品',
      label: '半成品 HALB',
      className: 'plm-sap-type plm-sap-type--halb',
    };
  }
  if (code === 'ROH') {
    return {
      code,
      shortLabel: '原材料',
      label: '原材料 ROH',
      className: 'plm-sap-type plm-sap-type--roh',
    };
  }
  if (code === 'HAWA') {
    return {
      code,
      shortLabel: '贸易件',
      label: '贸易件 HAWA',
      className: 'plm-sap-type plm-sap-type--hawa',
    };
  }
  return {
    code,
    shortLabel: DEFAULT_PRODUCT_TYPE_LABELS[code] ?? code,
    label: DEFAULT_PRODUCT_TYPE_LABELS[code]
      ? `${code} ${DEFAULT_PRODUCT_TYPE_LABELS[code]}`
      : code,
    className: 'plm-sap-type plm-sap-type--other',
  };
}
