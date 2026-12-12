// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  BulkAvlImportResponse,
  BulkCertImportResponse,
} from '../src/shared/wave2-ops/index';
import {
  AVL_SUPPLIER_CSV_TEMPLATE,
  bulkImportAvlSuppliersApi,
  COMPLIANCE_CERT_CSV_TEMPLATE,
  QualityBulkImportModal,
  setWave2OpsApiClient,
  Wave2OpsApiError,
} from '../src/client/wave2-ops/index';
import { sendError } from '../src/server/auth-helpers';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  setWave2OpsApiClient(null);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  setWave2OpsApiClient(null);
  vi.restoreAllMocks();
});

function setNativeTextareaValue(element: HTMLTextAreaElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  descriptor?.set?.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('Wave 2 Track C: QualityBulkImportModal wizard', () => {
  it('supports switching between Certs & AVL tabs, CSV template download, dryRun preview blocking errors, and clean commit', async () => {
    const createObjectURL = vi.fn(() => 'blob:mock-csv');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    const errorPreview: BulkCertImportResponse = {
      kind: 'compliance_certs',
      dryRun: true,
      totalRows: 2,
      validRows: 1,
      insertCount: 1,
      updateCount: 0,
      errorCount: 1,
      expiringSoonCount: 1,
      expiredCount: 0,
      committedCount: 0,
      processedAt: '2026-12-10T09:00:00.000Z',
      rows: [
        {
          rowIndex: 1,
          certNo: 'EX-2026-001',
          certType: '防爆Ex',
          material: '7019998265',
          productName: 'LAB7379',
          action: 'insert',
          expiryStatus: 'expiring_soon',
          daysRemaining: 45,
          expiringWithin90Days: true,
          errors: [],
        },
        {
          rowIndex: 2,
          certNo: 'BAD-002',
          action: 'error',
          errors: ['expiresAt: 日期格式须为有效 YYYY-MM-DD'],
        },
      ],
    };

    const cleanAvlPreview: BulkAvlImportResponse = {
      kind: 'avl_suppliers',
      dryRun: true,
      totalRows: 1,
      validRows: 1,
      affectedPartsCount: 1,
      insertCount: 1,
      updateCount: 0,
      errorCount: 0,
      committedPartsCount: 0,
      processedAt: '2026-12-10T09:05:00.000Z',
      rows: [
        {
          rowIndex: 1,
          sapCode: '7039999763',
          partName: 'BOARD 底板',
          vendor: '示例供应商乙',
          role: '备',
          mpn: 'HN-BOARD-ALT',
          status: 'approved',
          action: 'insert',
          errors: [],
        },
      ],
    };

    const committedAvl: BulkAvlImportResponse = {
      ...cleanAvlPreview,
      dryRun: false,
      committedPartsCount: 1,
    };

    const onImportCerts = vi.fn().mockResolvedValue(errorPreview);
    const onImportAvl = vi
      .fn()
      .mockResolvedValueOnce(cleanAvlPreview)
      .mockResolvedValueOnce(committedAvl);
    const onImported = vi.fn();
    const onClose = vi.fn();

    await act(async () => {
      root.render(
        React.createElement(QualityBulkImportModal, {
          open: true,
          onClose,
          onImportCerts,
          onImportAvl,
          onImported,
        }),
      );
    });

    // 1. Download template in certs mode
    const dlBtn = container.querySelector('[data-testid="download-template-btn"]') as HTMLButtonElement;
    await act(async () => {
      dlBtn.click();
    });
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(anchorClickSpy).toHaveBeenCalledTimes(1);

    // 2. Dry-run certs CSV with 1 error -> confirm commit MUST be disabled
    const textarea = container.querySelector('[data-testid="csv-text-input"]') as HTMLTextAreaElement;
    await act(async () => {
      setNativeTextareaValue(textarea, COMPLIANCE_CERT_CSV_TEMPLATE);
    });

    const dryBtn = container.querySelector('[data-testid="run-dry-run-btn"]') as HTMLButtonElement;
    await act(async () => {
      dryBtn.click();
    });

    expect(onImportCerts).toHaveBeenCalledWith({
      csvText: COMPLIANCE_CERT_CSV_TEMPLATE,
      dryRun: true,
    });
    expect(container.querySelector('[data-testid="preview-error"]')?.textContent).toContain('1');
    expect(container.querySelector('[data-testid="preview-expiring"]')?.textContent).toContain('1');
    const confirmBtnBlocked = container.querySelector('[data-testid="confirm-commit-btn"]') as HTMLButtonElement;
    expect(confirmBtnBlocked.disabled).toBe(true);

    // 3. Switch tab to AVL mode, dry-run clean CSV, then confirm commit
    const avlTab = container.querySelector('[data-testid="import-tab-avl_suppliers"]') as HTMLButtonElement;
    await act(async () => {
      avlTab.click();
    });
    expect(container.textContent).toContain('严禁包含价格');

    const avlTextarea = container.querySelector('[data-testid="csv-text-input"]') as HTMLTextAreaElement;
    await act(async () => {
      setNativeTextareaValue(avlTextarea, AVL_SUPPLIER_CSV_TEMPLATE);
    });
    await act(async () => {
      (container.querySelector('[data-testid="run-dry-run-btn"]') as HTMLButtonElement).click();
    });

    expect(onImportAvl).toHaveBeenNthCalledWith(1, {
      csvText: AVL_SUPPLIER_CSV_TEMPLATE,
      dryRun: true,
    });
    const confirmBtn = container.querySelector('[data-testid="confirm-commit-btn"]') as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(false);

    await act(async () => {
      confirmBtn.click();
    });

    expect(onImportAvl).toHaveBeenNthCalledWith(2, {
      csvText: AVL_SUPPLIER_CSV_TEMPLATE,
      dryRun: false,
    });
    expect(onImported).toHaveBeenCalledWith(committedAvl);
    expect(container.querySelector('[data-testid="bulk-import-done"]')?.textContent).toContain('已安全合并 1 个物料');
  });

});

describe('Wave 2 Track C: Static Hygiene Guardrails (zero antd, zero border-left, zero forbidden terms, <600 lines)', () => {
  const clientDir = path.resolve(__dirname, '../src/client/wave2-ops');
  const serverDir = path.resolve(__dirname, '../src/server/wave2-ops');
  const sharedDir = path.resolve(__dirname, '../src/shared/wave2-ops');
  const forbiddenTerm = '\u95e8\u7981';

  it('enforces zero antd imports, zero border-left vertical accent bars, and <600 lines per .tsx in src/client/wave2-ops', () => {
    const clientFiles = fs.readdirSync(clientDir).filter((f) => /\.(ts|tsx)$/.test(f));
    expect(clientFiles.length).toBeGreaterThanOrEqual(3);

    for (const file of clientFiles) {
      const content = fs.readFileSync(path.join(clientDir, file), 'utf8');
      expect(content).not.toMatch(/from\s+['"]antd['"]/);
      expect(content).not.toMatch(/require\(\s*['"]antd['"]\s*\)/);
      expect(content).not.toMatch(/border-left|borderLeft/i);
      expect(content).not.toContain(forbiddenTerm);

      if (file.endsWith('.tsx')) {
        const lineCount = content.split(/\r?\n/).length;
        expect(lineCount, `${file} exceeds 600-line ceiling (${lineCount})`).toBeLessThan(600);
      }
    }
  });

  it('enforces zero forbidden terms across src/server/wave2-ops and src/shared/wave2-ops', () => {
    for (const dir of [serverDir, sharedDir]) {
      const files = fs.readdirSync(dir).filter((f) => /\.(ts|tsx)$/.test(f));
      expect(files.length).toBeGreaterThan(0);
      for (const file of files) {
        const content = fs.readFileSync(path.join(dir, file), 'utf8');
        expect(content).not.toContain(forbiddenTerm);
      }
    }
  });
});
