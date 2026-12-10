// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkflowData, WorkflowNode } from '../src/shared/types.js';
import type {
  PlmBomEnrichedRow,
  PlmBomResponse,
  PlmBomSummaryCard,
  PlmPart,
  PlmVaultFile,
  PlmWhereUsedResult,
} from '../src/shared/plm/index.js';
import { Sidebar, type NavKey } from '../src/client/components/Sidebar.js';
import { readInitialRoute } from '../src/client/components/useWorkbenchRouter.js';
import { FlowView } from '../src/client/components/FlowView.js';
import { PlmBomTree } from '../src/client/plm/PlmBomTree.js';
import {
  isDrawer3dUploadStillCurrent,
  PlmPartDetailContent,
  type PlmDrawerPayload,
} from '../src/client/plm/PlmDetailContent.js';
import { PlmView } from '../src/client/plm/PlmView.js';

// Enable React 18/19 act environment flag for JSDOM
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  vi.restoreAllMocks();
});

function makePart(overrides: Partial<PlmPart> = {}): PlmPart {
  return {
    sap: 'DEMO-X1-011',
    name: 'DemoDevice-X1 前壳压铸件',
    spec: 'ADC12 铝合金 阳极氧化',
    tool: 'SolidWorks',
    category: '结构件',
    shape: 'enclosure',
    rev: 'A.2',
    lifecycle: '已发布',
    reuse: '专用件',
    lockLabel: '已检入',
    sapSyncStatus: '已同步 SAP',
    unit: 'PCS',
    baseUnit: 'PCS',
    owner: '结构工程师',
    usedIn: ['DemoDevice-X1 声暴露计'],
    hasBom: false,
    files: [
      {
        fileName: 'DemoDevice-X1-HSG.step',
        fileType: 'STEP 3D',
        category: 'deliverable',
        rev: 'A.2',
        tool: 'SolidWorks',
        lockState: 'controlled',
        checkedOutBy: null,
        checkedOutAt: null,
        updatedAt: '2026-04-01T10:00:00Z',
      },
    ],
    avl: [],
    history: [],
    updatedAt: '2026-04-01T10:00:00Z',
    ...overrides,
  };
}

function makeWhereUsed(part: PlmPart): PlmWhereUsedResult {
  return {
    sap: part.sap,
    partName: part.name,
    rev: part.rev,
    reuse: part.reuse,
    usedInProducts: [],
    bomRefs: [],
    ecnRefs: [],
    totalImpactedProducts: 0,
    sapParents: [],
    topLevelProducts: [],
  };
}

function makeVaultFile(overrides: Partial<PlmVaultFile> = {}): PlmVaultFile {
  return {
    id: 1,
    fileId: 'vf-3d-001',
    docMasterId: 'DOC-2730-HSG',
    sapCode: 'DEMO-X1-011',
    fileName: 'DemoDevice-X1-HSG.step',
    fileCategory: 'step_3d',
    cadTool: 'SolidWorks',
    version: 'A.2',
    majorRev: 'A',
    minorIter: 2,
    isLatest: true,
    supersededByFileId: null,
    ecnNo: null,
    lifecycle: '已发布',
    sizeBytes: 51200,
    mimeType: 'application/step',
    sha256: 'abc123def4567890abc123def4567890',
    uploadedBy: '结构工程师',
    uploadedByUserId: 'role-me',
    uploadedAt: '2026-04-01T10:00:00Z',
    note: '',
    ...overrides,
  };
}

function makeBomResponse(): { bomRes: PlmBomResponse; summary: PlmBomSummaryCard } {
  const topPart = makePart({
    sap: '9001-2730',
    name: 'DemoDevice-X1 声暴露计整机',
    tool: 'SolidWorks',
    hasBom: true,
  });
  const childMech = makePart({
    sap: 'DEMO-X1-011',
    name: '前壳压铸件',
    tool: 'SolidWorks',
  });
  const childPcba = makePart({
    sap: '301-2730-001',
    name: '主控 PCBA',
    tool: 'Cadence',
  });
  const rows: PlmBomEnrichedRow[] = [
    {
      lvl: 0,
      sap: topPart.sap,
      parentSap: null,
      qty: 1,
      unit: 'PCS',
      hasChildren: true,
      diff: 'same',
      part: topPart,
    },
    {
      lvl: 1,
      sap: childMech.sap,
      parentSap: topPart.sap,
      qty: 1,
      unit: 'PCS',
      hasChildren: false,
      diff: 'mod',
      diffTxt: 'A.1 → A.2',
      part: childMech,
    },
    {
      lvl: 1,
      sap: childPcba.sap,
      parentSap: topPart.sap,
      qty: 1,
      unit: 'PCS',
      hasChildren: false,
      diff: 'add',
      diffTxt: '新增降噪电容',
      part: childPcba,
    },
  ];
  const bomRes: PlmBomResponse = {
    bom: {
      id: 'DemoDevice-X1',
      productName: 'DemoDevice-X1 声暴露计',
      material: '9001-2730',
      feishuProjId: 'DEMO-PROJ-001',
      baseRev: 'A.1',
      draftRev: 'A.2',
      sapStatus: '已同步 SAP',
      rows,
      updatedAt: '2026-04-01T10:00:00Z',
    },
    rows,
    diffSummary: {
      productId: 'DemoDevice-X1',
      productName: 'DemoDevice-X1 声暴露计',
      feishuProjId: 'DEMO-PROJ-001',
      baseRev: 'A.1',
      draftRev: 'A.2',
      sapStatus: '已同步 SAP',
      counts: { total: 3, same: 1, added: 1, modified: 1, removed: 0 },
      rows,
    },
    maxDepthReached: 1,
  };
  const summary: PlmBomSummaryCard = {
    id: 'DemoDevice-X1',
    productName: 'DemoDevice-X1 声暴露计',
    baseRev: 'A.1',
    draftRev: 'A.2',
    feishuProjId: 'DEMO-PROJ-001',
    sapStatus: '已同步 SAP',
    rowCount: rows.length,
    changedCount: 2,
    openEcnCount: 0,
  };
  return { bomRes, summary };
}

function makeWorkflowNode(
  id: string,
  name: string,
  opts: Partial<WorkflowNode> = {},
): WorkflowNode {
  return {
    k: id,
    n: name,
    st: opts.st ?? '验证',
    pk: opts.pk ?? name,
    bd: opts.bd ?? 'gate',
    g: opts.g ?? 1,
    t: opts.t ?? '',
    rl: opts.rl ?? '测试负责人',
    ow: [],
    es: null,
    ef: null,
    as: null,
    af: null,
    du: null,
    s: opts.s ?? 'finished',
    dl: opts.dl ?? 0,
    rf: 1,
    rc: 1,
    sp: 0,
    dv: [],
    pr: [],
    nx: [],
    ...opts,
  };
}

describe('1. 6-menu routing & active-menu sync', () => {
  it('parses /rd-workbench/<seg> paths, hashes, and initialNav overrides accurately', () => {
    expect(readInitialRoute(undefined, { pathname: '/rd-workbench/projects', hash: '' })).toEqual({
      nav: 'projects',
      projTab: 'roadmap',
      flowMode: 'l2',
    });
    expect(readInitialRoute(undefined, { pathname: '/rd-workbench/list', hash: '' })).toEqual({
      nav: 'projects',
      projTab: 'list',
      flowMode: 'l2',
    });
    expect(readInitialRoute(undefined, { pathname: '/rd-workbench/flow-l3', hash: '' })).toEqual({
      nav: 'flow',
      projTab: 'roadmap',
      flowMode: 'l3',
    });
    expect(readInitialRoute(undefined, { pathname: '/rd-workbench/plm', hash: '' })).toEqual({
      nav: 'plm',
      projTab: 'roadmap',
      flowMode: 'l2',
    });
    expect(readInitialRoute(undefined, { pathname: '/rd-workbench', hash: '#waist' })).toEqual({
      nav: 'waist',
      projTab: 'roadmap',
      flowMode: 'l2',
    });
    expect(readInitialRoute(undefined, { pathname: '/rd-workbench', hash: '#ttree' })).toEqual({
      nav: 'ttree',
      projTab: 'roadmap',
      flowMode: 'l2',
    });
    expect(readInitialRoute('ptree', { pathname: '/rd-workbench/plm', hash: '#flow' })).toEqual({
      nav: 'ptree',
      projTab: 'roadmap',
      flowMode: 'l2',
    });
  });

  it('renders all 6 sidebar menus and synchronizes active-menu aria-current on click', () => {
    const navSequence: NavKey[] = ['projects', 'flow', 'waist', 'ptree', 'ttree', 'plm'];
    const selectedLog: NavKey[] = [];

    function Harness() {
      const [activeNav, setActiveNav] = React.useState<NavKey>('projects');
      return (
        <Sidebar
          activeNav={activeNav}
          collapsed={false}
          onSelectNav={(next) => {
            selectedLog.push(next);
            setActiveNav(next);
          }}
          onBrandHome={() => setActiveNav('projects')}
          onToggleSide={() => {}}
        />
      );
    }

    act(() => {
      root.render(<Harness />);
    });

    const buttons = container.querySelectorAll<HTMLButtonElement>('button.ops-nav-btn[data-nav]');
    expect(buttons).toHaveLength(6);
    expect(Array.from(buttons).map((b) => b.dataset.nav)).toEqual(navSequence);

    for (const key of navSequence.slice(1)) {
      const btn = container.querySelector<HTMLButtonElement>(`button[data-nav="${key}"]`)!;
      act(() => {
        btn.click();
      });
      expect(btn.getAttribute('aria-current')).toBe('page');
      const otherBtns = Array.from(
        container.querySelectorAll<HTMLButtonElement>('button.ops-nav-btn[data-nav]'),
      ).filter((b) => b.dataset.nav !== key);
      expect(otherBtns.every((b) => !b.hasAttribute('aria-current'))).toBe(true);
    }

    expect(selectedLog).toEqual(['flow', 'waist', 'ptree', 'ttree', 'plm']);
  });
});

describe('2. PlmView 5-tab state & drawer switching', () => {
  it('switches across all 5 PLM tabs, updates topbar actions, and toggles drawers', async () => {
    const { bomRes, summary } = makeBomResponse();
    const parts = bomRes.rows.map((r) => r.part!);
    const vaultFiles = [makeVaultFile()];

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      let payload: unknown = {};
      if (url.includes('plmOverview')) {
        payload = {
          bomSummaries: [summary],
          counters: { totalBomHeaders: 1, totalParts: parts.length },
        };
      } else if (url.includes('plmParts')) {
        payload = { items: parts, total: parts.length, page: 1, pageSize: 50, totalPages: 1 };
      } else if (url.includes('plmBom')) {
        payload = bomRes;
      } else if (url.includes('plmEcns')) {
        payload = { items: [] };
      } else if (url.includes('plmEcrs')) {
        payload = { items: [] };
      } else if (url.includes('plmSapSync')) {
        payload = { jobs: [], systemBoundaries: [] };
      } else if (url.includes('plmVaultFiles')) {
        payload = { items: vaultFiles };
      } else if (url.includes('plmReleasePkgs')) {
        payload = { items: [] };
      } else if (url.includes('plmSyncHealth')) {
        payload = { sources: [], generatedAt: '2026-04-01T10:00:00Z' };
      } else if (url.includes('plmQualityIssues')) {
        payload = { items: [], openCount: 0, criticalOpenCount: 0 };
      } else if (url.includes('plmRequirements')) {
        payload = { items: [], passCount: 0, failCount: 0, pendingCount: 0, passRate: 0 };
      } else if (url.includes('plmCerts')) {
        payload = { items: [], expiringSoonCount: 0, expiredCount: 0 };
      }
      return new Response(JSON.stringify({ data: payload }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const drawerPayloads: Array<PlmDrawerPayload | null> = [];
    const onOpenDrawer = vi.fn((payload: PlmDrawerPayload | null) => {
      drawerPayloads.push(payload);
    });

    await act(async () => {
      root.render(<PlmView onOpenDrawer={onOpenDrawer} />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const workspace = container.querySelector<HTMLElement>('[data-plm-workspace="true"]')!;
    expect(workspace.dataset.plmActiveTab).toBe('bom');

    // Open New ECN drawer from topbar
    const newEcnBtn = container.querySelector<HTMLButtonElement>('#btnTopNewEcn')!;
    await act(async () => {
      newEcnBtn.click();
    });
    expect(drawerPayloads.at(-1)?.swapKey).toBe('plm-new-ecn');

    // Click BOM row -> switches drawer to part detail
    const partRow = container.querySelector<HTMLTableRowElement>(
      'tr[data-plm-bom-row="DEMO-X1-011"]',
    )!;
    expect(partRow).toBeTruthy();
    await act(async () => {
      partRow.click();
    });
    expect(drawerPayloads.at(-1)?.swapKey).toBe('plm-part:DEMO-X1-011');

    // Clicking the same BOM row toggles drawer closed
    await act(async () => {
      partRow.click();
    });
    expect(drawerPayloads.at(-1)).toBeNull();

    // Switch through all remaining tabs: ecn -> cad -> quality -> sap -> bom
    for (const tabKey of ['ecn', 'cad', 'quality', 'sap', 'bom'] as const) {
      const tabBtn = container.querySelector<HTMLButtonElement>(`button[data-plm-tab="${tabKey}"]`)!;
      await act(async () => {
        tabBtn.click();
      });
      expect(workspace.dataset.plmActiveTab).toBe(tabKey);
      expect(tabBtn.getAttribute('aria-selected')).toBe('true');
    }
  });
});

describe('3. PlmBomTree view-mode, tree collapse & filter state', () => {
  it('filters EBOM by redline diff & CAD tool, collapses tree nodes, and switches to Material Master view', async () => {
    const { bomRes, summary } = makeBomResponse();
    const parts = bomRes.rows.map((r) => r.part!);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            data: { items: parts, total: parts.length, page: 1, pageSize: 50, totalPages: 1 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const onSelectPart = vi.fn();

    function BomHarness() {
      const [mode, setMode] = React.useState<'tree' | 'parts'>('tree');
      return (
        <PlmBomTree
          bomSummaries={[summary]}
          totalBomHeaders={1}
          bomSelection={{ productId: 'DemoDevice-X1' }}
          bomResponse={bomRes}
          viewMode={mode}
          searchQuery=""
          selectedSap={null}
          onChangeViewMode={setMode}
          onSelectBom={() => {}}
          onSelectPart={onSelectPart}
        />
      );
    }

    await act(async () => {
      root.render(<BomHarness />);
    });

    // Initially all 3 rows visible
    expect(container.querySelectorAll('tr[data-plm-bom-row]')).toHaveLength(3);

    // Collapse root L0 node -> only L0 stays visible
    const toggleBtn = container.querySelector<HTMLButtonElement>(
      'button[data-plm-tree-toggle="9001-2730"]',
    )!;
    act(() => {
      toggleBtn.click();
    });
    expect(container.querySelectorAll('tr[data-plm-bom-row]')).toHaveLength(1);

    // Re-expand root L0 node -> 3 rows back
    act(() => {
      toggleBtn.click();
    });
    expect(container.querySelectorAll('tr[data-plm-bom-row]')).toHaveLength(3);

    // Redline filter: only changed (mod + add = 2 rows)
    const changedBtn = container.querySelector<HTMLButtonElement>('button[data-plm-redline="changed"]')!;
    act(() => {
      changedBtn.click();
    });
    expect(container.querySelectorAll('tr[data-plm-bom-row]')).toHaveLength(2);

    // CAD tool filter: Cadence (1 row: 301-2730-001)
    const cadenceBtn = container.querySelector<HTMLButtonElement>(
      'button[data-plm-cad-tool="Cadence"]',
    )!;
    act(() => {
      cadenceBtn.click();
    });
    const filteredRows = container.querySelectorAll<HTMLTableRowElement>('tr[data-plm-bom-row]');
    expect(filteredRows).toHaveLength(1);
    expect(filteredRows[0]!.dataset.plmBomRow).toBe('301-2730-001');

    // Switch to Material Master view ('parts')
    const partsViewBtn = container.querySelector<HTMLButtonElement>('button[data-plm-view="parts"]')!;
    await act(async () => {
      partsViewBtn.click();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.querySelector('[data-plm-table="parts"]')).toBeTruthy();
    expect(container.querySelector('[data-plm-part-type-filter="true"]')).toBeTruthy();
    expect(container.querySelectorAll('tr[data-plm-part-row]')).toHaveLength(3);
  });
});

describe('4. PlmDetailContent 3D-present vs 3D-absent card & stale-part upload guard', () => {
  it('renders 3D-present card with STEP tag when matching vault file exists and opens 3D viewer on click', () => {
    const part = makePart();
    const active3d = makeVaultFile();
    const obsolete3d = makeVaultFile({
      fileId: 'vf-obs',
      fileName: 'OLD.step',
      lifecycle: '已作废',
    });
    const onOpen3dViewer = vi.fn();

    act(() => {
      root.render(
        <PlmPartDetailContent
          part={part}
          whereUsed={makeWhereUsed(part)}
          vaultFiles={[obsolete3d, active3d]}
          onToggleCadLock={() => {}}
          onOpen3dViewer={onOpen3dViewer}
        />,
      );
    });

    const card = container.querySelector<HTMLElement>('[data-plm-part-3d-card="has-model"]');
    expect(card).toBeTruthy();
    expect(card?.textContent).toContain('STEP');
    expect(card?.textContent).toContain('DemoDevice-X1-HSG.step');
    expect(card?.textContent).not.toContain('OLD.step');

    const openBtn = container.querySelector<HTMLButtonElement>(
      `button[data-plm-part-3d-open="${active3d.fileId}"]`,
    )!;
    act(() => {
      openBtn.click();
    });
    expect(onOpen3dViewer).toHaveBeenCalledTimes(1);
    expect(onOpen3dViewer).toHaveBeenCalledWith(active3d);
  });

  it('renders 3D-absent direct-upload card and blocks invalid or 0-byte files', () => {
    const part = makePart({ sap: '201-2730-999', files: [] });
    const toasts: string[] = [];

    act(() => {
      root.render(
        <PlmPartDetailContent
          part={part}
          whereUsed={makeWhereUsed(part)}
          vaultFiles={[]}
          onToggleCadLock={() => {}}
          onOpen3dViewer={() => {}}
          onToast={(m) => toasts.push(m)}
        />,
      );
    });

    expect(container.querySelector('[data-plm-part-3d-card="empty"]')).toBeTruthy();
    const input = container.querySelector<HTMLInputElement>(
      `input[data-plm-part-3d-file-input="${part.sap}"]`,
    )!;

    // 1. Non-3D extension blocked
    const badFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    Object.defineProperty(input, 'files', { value: [badFile], configurable: true });
    act(() => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('仅支持 STEP');

    // 2. Empty 0-byte STEP file blocked
    const emptyStep = new File([], 'empty.step', { type: 'application/step' });
    Object.defineProperty(input, 'files', { value: [emptyStep], configurable: true });
    act(() => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('0 字节');
    expect(toasts).toHaveLength(2);
  });

  it('enforces stale-part upload guard when switching parts mid-upload', async () => {
    // Pure guard assertions
    expect(
      isDrawer3dUploadStillCurrent({
        mounted: true,
        currentSeq: 2,
        uploadSeq: 2,
        activeSap: 'PART-A',
        targetSap: 'PART-A',
      }),
    ).toBe(true);
    expect(
      isDrawer3dUploadStillCurrent({
        mounted: false,
        currentSeq: 2,
        uploadSeq: 2,
        activeSap: 'PART-A',
        targetSap: 'PART-A',
      }),
    ).toBe(false);
    expect(
      isDrawer3dUploadStillCurrent({
        mounted: true,
        currentSeq: 3,
        uploadSeq: 2,
        activeSap: 'PART-B',
        targetSap: 'PART-A',
      }),
    ).toBe(false);

    // Interactive async race: start upload on PART-A, switch to PART-B before fetch resolves
    let resolveUpload!: (res: Response) => void;
    const uploadPromise = new Promise<Response>((resolve) => {
      resolveUpload = resolve;
    });
    vi.stubGlobal('fetch', vi.fn(() => uploadPromise));

    const partA = makePart({ sap: 'PART-A', name: '零件 A', files: [] });
    const partB = makePart({ sap: 'PART-B', name: '零件 B', files: [] });
    const onOpen3dViewer = vi.fn();

    act(() => {
      root.render(
        <PlmPartDetailContent
          part={partA}
          whereUsed={makeWhereUsed(partA)}
          vaultFiles={[]}
          onToggleCadLock={() => {}}
          onOpen3dViewer={onOpen3dViewer}
        />,
      );
    });

    const input = container.querySelector<HTMLInputElement>(
      'input[data-plm-part-3d-file-input="PART-A"]',
    )!;
    const stepFile = new File(['ISO-10303-21;END-ISO-10303-21;'], 'part-a.step', {
      type: 'application/step',
    });
    Object.defineProperty(input, 'files', { value: [stepFile], configurable: true });
    act(() => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });

    // Switch drawer to PART-B while PART-A's upload is still in flight
    act(() => {
      root.render(
        <PlmPartDetailContent
          part={partB}
          whereUsed={makeWhereUsed(partB)}
          vaultFiles={[]}
          onToggleCadLock={() => {}}
          onOpen3dViewer={onOpen3dViewer}
        />,
      );
    });

    // Now resolve PART-A's upload
    await act(async () => {
      resolveUpload(
        new Response(
          JSON.stringify({
            data: { file: makeVaultFile({ sapCode: 'PART-A', fileName: 'part-a.step' }) },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
      await Promise.resolve();
    });

    // Stale upload from PART-A must NOT pop 3D viewer on PART-B
    expect(onOpen3dViewer).not.toHaveBeenCalled();
    expect(container.querySelector('[data-plm-part-detail="PART-B"]')).toBeTruthy();
  });
});

describe('5. FlowView L2/L3 toggle & >6 cell collapse/expand state', () => {
  it('collapses >6 review items to 6, expands/collapses on click, and toggles L2 vs L3 task list', () => {
    const workflow: WorkflowData = {
      stages: ['计划', '开发', '验证'],
      hidden_dummy: 0,
      nodes: [
        // 9 review gates in 验证 stage (>6 -> collapsible with 3 hidden)
        makeWorkflowNode('g1', '中试评审', { st: '验证', bd: 'gate', g: 1, s: 'doing' }),
        ...Array.from({ length: 8 }, (_, i) =>
          makeWorkflowNode(`g_r_${i}`, `例行核验 ${i + 1}`, {
            st: '验证',
            bd: 'gate',
            g: 1,
            s: 'finished',
          }),
        ),
        // Engineering L2 package with 2 L3 subtasks in 开发 stage
        makeWorkflowNode('eng_1', '原理图设计', {
          st: '开发',
          pk: '硬件开发包',
          bd: 'eng',
          g: 0,
          rl: '硬件工程师',
          s: 'finished',
        }),
        makeWorkflowNode('eng_2', 'PCB 布局评审', {
          st: '开发',
          pk: '硬件开发包',
          bd: 'eng',
          g: 0,
          rl: '硬件工程师',
          s: 'doing',
        }),
      ],
    };

    const selectedCalls: Array<{ pkgId: string; focusKey: string | null }> = [];

    function FlowHarness({ mode }: { mode: 'l2' | 'l3' }) {
      return (
        <FlowView
          workflow={workflow}
          flowMode={mode}
          roleFilter="ALL"
          selectedPkgId={null}
          onSelectPkg={(pkg, _byId, focusKey) =>
            selectedCalls.push({ pkgId: pkg.id, focusKey })
          }
        />
      );
    }

    // L2 mode: >6 collapsed to 6 + no L3 list
    act(() => {
      root.render(<FlowHarness mode="l2" />);
    });

    expect(container.querySelector('.ipd-matrix.is-l3')).toBeNull();
    expect(container.querySelector('.ipd-l3-list')).toBeNull();

    const gateCell = container.querySelector<HTMLElement>('[data-ipd-cell="gate:验证"]')!;
    expect(gateCell.querySelectorAll('button.ipd-gate-btn')).toHaveLength(6);

    const toggleBtn = gateCell.querySelector<HTMLButtonElement>(
      'button[data-ipd-cell-toggle="gate:验证"]',
    )!;
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(toggleBtn.textContent).toContain('+ 展开其余 3 项');

    // Expand -> 9 items visible
    act(() => {
      toggleBtn.click();
    });
    expect(gateCell.querySelectorAll('button.ipd-gate-btn')).toHaveLength(9);
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
    expect(toggleBtn.textContent).toContain('收起其余 3 项');

    // Collapse back -> 6 items visible
    act(() => {
      toggleBtn.click();
    });
    expect(gateCell.querySelectorAll('button.ipd-gate-btn')).toHaveLength(6);

    // Switch to L3 mode -> renders L3 task rows and clicking a row passes focusKey
    act(() => {
      root.render(<FlowHarness mode="l3" />);
    });
    expect(container.querySelector('.ipd-matrix.is-l3')).toBeTruthy();
    const l3Rows = container.querySelectorAll<HTMLElement>('.ipd-l3-row');
    expect(l3Rows).toHaveLength(2);

    const secondRow = container.querySelector<HTMLElement>('.ipd-l3-row[data-node-k="eng_2"]')!;
    act(() => {
      secondRow.click();
    });
    expect(selectedCalls.at(-1)?.focusKey).toBe('eng_2');
  });
});
