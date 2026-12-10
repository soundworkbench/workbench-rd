import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  PlmBomEnrichedRow,
  PlmBomResponse,
  PlmBomSummaryCard,
  PlmPart,
  PlmPartsFilter,
  PlmPartsListResponse,
} from '../../shared/plm/index.js';
import { fetchPlmParts } from './plmApi.js';
import { getSapTypeMeta, type ClientPlmBomSelection } from './plmClientTypes.js';
import { formatCount, PlmBomPicker } from './PlmBomPicker.js';
import {
  csvCell,
  downloadCsv,
  PlmEbomGridTable,
  PlmPartsMasterTable,
} from './PlmBomTables.js';

export { csvCell };

export type PlmBomViewMode = 'tree' | 'parts';
export type PlmRedlineFilter = 'all' | 'changed';
export type PlmPartFilterKey = 'ALL' | '9001' | '9006' | '9003' | '9004' | 'HAS_BOM' | 'SEED';

const CAD_FILTER_OPTIONS = ['ALL', 'SolidWorks', 'UG', 'Cadence', 'Altium'] as const;

const PART_FILTER_OPTIONS: Array<{ key: PlmPartFilterKey; label: string }> = [
  { key: 'ALL', label: '全部' },
  { key: '9001', label: '9001 整机成品' },
  { key: '9006', label: '9006 自制半成品' },
  { key: '9003', label: '9003 外购组件' },
  { key: '9004', label: '9004 原料器件' },
  { key: 'HAS_BOM', label: '含 BOM' },
  { key: 'SEED', label: 'PLM 样机' },
];

const PARTS_PAGE_SIZE = 50;

export interface PlmBomTreeProps {
  bomSummaries: PlmBomSummaryCard[];
  totalBomHeaders?: number;
  bomSelection: ClientPlmBomSelection;
  bomResponse: PlmBomResponse | null;
  bomLoading?: boolean;
  viewMode: PlmBomViewMode;
  searchQuery: string;
  selectedSap: string | null;
  loading?: boolean;
  onChangeViewMode: (mode: PlmBomViewMode) => void;
  onSelectBom: (selection: ClientPlmBomSelection) => void;
  onSelectPart: (part: PlmPart, opts?: { hasSubBom?: boolean }) => void;
  onSelectPartSap?: (sap: string, opts?: { hasSubBom?: boolean }) => void;
  onOpenPartRequest?: () => void;
  onOpenBaselineFreeze?: () => void;
  onOpenBaselineDiff?: () => void;
  onOpenCadImport?: () => void;
  onToast?: (msg: string) => void;
}

function usePillThumb(depKey: string) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [rect, setRect] = useState({ left: 0, width: 0, ready: false });

  useLayoutEffect(() => {
    const sync = () => {
      const box = containerRef.current;
      if (!box) return;
      const active = box.querySelector<HTMLElement>('.cs-tab-pill[data-state="active"]');
      if (!active) return;
      setRect({ left: active.offsetLeft, width: active.offsetWidth, ready: true });
    };
    sync();
    const raf = requestAnimationFrame(sync);
    window.addEventListener('resize', sync);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', sync);
    };
  }, [depKey]);

  return { containerRef, rect };
}

export function PlmBomTree({
  bomSummaries,
  totalBomHeaders,
  bomSelection,
  bomResponse,
  bomLoading = false,
  viewMode,
  searchQuery,
  selectedSap,
  loading = false,
  onChangeViewMode,
  onSelectBom,
  onSelectPart,
  onSelectPartSap,
  onOpenPartRequest,
  onOpenBaselineFreeze,
  onOpenBaselineDiff,
  onOpenCadImport,
  onToast,
}: PlmBomTreeProps) {
  // Tree state
  const [redlineFilter, setRedlineFilter] = useState<PlmRedlineFilter>('all');
  const [cadTool, setCadTool] = useState<(typeof CAD_FILTER_OPTIONS)[number]>('ALL');
  const [collapsedMap, setCollapsedMap] = useState<Record<string, boolean>>({});

  // Scalable Material Master server-paginated state
  const [partsInputQuery, setPartsInputQuery] = useState<string>('');
  const [debouncedPartsQuery, setDebouncedPartsQuery] = useState<string>('');
  const [partFilter, setPartFilter] = useState<PlmPartFilterKey>('ALL');
  const [partsPage, setPartsPage] = useState<number>(1);
  const [partsData, setPartsData] = useState<PlmPartsListResponse | null>(null);
  const [partsLoading, setPartsLoading] = useState<boolean>(false);
  const [partsError, setPartsError] = useState<string | null>(null);
  const partsReqSeqRef = useRef(0);

  const viewPill = usePillThumb(`bom-view:${viewMode}`);
  const redlinePill = usePillThumb(`bom-redline:${redlineFilter}`);
  const cadPill = usePillThumb(`bom-cad:${cadTool}`);
  const partFilterPill = usePillThumb(
    `parts-filter:${partFilter}:${viewMode}:${partsData?.facets?.sapLiveParts ?? 0}`,
  );

  const bom = bomResponse?.bom ?? null;
  const bomDiff = bomResponse?.diffSummary ?? null;
  const isSapLiveBom = bom?.dataSource === 'sap_live' || Boolean(bom?.bomKey);

  const bomResetKey = `${bomSelection.productId}|${bomSelection.bomKey ?? ''}|${bomSelection.plant ?? ''}`;
  useEffect(() => {
    setCollapsedMap({});
    setRedlineFilter('all');
    setCadTool('ALL');
  }, [bomResetKey]);

  const effectiveRawPartsQuery = (partsInputQuery || searchQuery).trim();
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedPartsQuery(effectiveRawPartsQuery);
      setPartsPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [effectiveRawPartsQuery]);

  const loadPartsPage = useCallback(async () => {
    const seq = ++partsReqSeqRef.current;
    setPartsLoading(true);
    setPartsError(null);
    const filter: PlmPartsFilter = {
      page: partsPage,
      pageSize: PARTS_PAGE_SIZE,
    };
    if (debouncedPartsQuery) filter.q = debouncedPartsQuery;
    if (
      partFilter === '9001' ||
      partFilter === '9006' ||
      partFilter === '9003' ||
      partFilter === '9004'
    ) {
      filter.productType = partFilter;
    } else if (partFilter === 'HAS_BOM') {
      filter.hasBom = true;
    } else if (partFilter === 'SEED') {
      filter.dataSource = 'seed';
    }
    try {
      const res = await fetchPlmParts(filter);
      if (seq !== partsReqSeqRef.current) return;
      setPartsData(res);
    } catch (err) {
      if (seq !== partsReqSeqRef.current) return;
      setPartsError(err instanceof Error ? err.message : '物料主数据加载失败');
    } finally {
      if (seq === partsReqSeqRef.current) {
        setPartsLoading(false);
      }
    }
  }, [debouncedPartsQuery, partFilter, partsPage]);

  useEffect(() => {
    if (viewMode !== 'parts') return;
    void loadPartsPage();
  }, [viewMode, loadPartsPage]);

  const query = searchQuery.trim().toLowerCase();
  const rawBomRows = bomDiff?.rows ?? bomResponse?.rows ?? [];

  const diffCounts = bomDiff?.counts;
  const changedCount = diffCounts ? diffCounts.added + diffCounts.modified + diffCounts.removed : 0;

  const expandableKeys = useMemo(() => {
    const keys: string[] = [];
    for (let idx = 0; idx < rawBomRows.length; idx++) {
      const r = rawBomRows[idx]!;
      if (r.hasChildren) {
        keys.push(`${idx}:${r.lvl}:${r.sap}:${r.itemNo ?? ''}`);
      }
    }
    return keys;
  }, [rawBomRows]);

  const anyExpanded = useMemo(
    () => expandableKeys.some((k) => !collapsedMap[k]),
    [expandableKeys, collapsedMap],
  );

  const visibleBomRows = useMemo(() => {
    const isFiltering = redlineFilter === 'changed' || cadTool !== 'ALL' || query.length > 0;
    const out: Array<{ row: PlmBomEnrichedRow; rowKey: string }> = [];

    if (isFiltering) {
      for (let idx = 0; idx < rawBomRows.length; idx++) {
        const r = rawBomRows[idx]!;
        if (redlineFilter === 'changed' && r.diff === 'same') continue;
        if (cadTool !== 'ALL' && r.part?.tool !== cadTool) continue;
        if (query) {
          const hay =
            `${r.sap} ${r.part?.name ?? ''} ${r.part?.spec ?? ''} ${r.diffTxt ?? ''} ${r.plant ?? ''}`.toLowerCase();
          if (!hay.includes(query)) continue;
        }
        out.push({ row: r, rowKey: `${idx}:${r.lvl}:${r.sap}:${r.itemNo ?? ''}` });
      }
      return out;
    }

    let hideUnderLvl: number | null = null;
    for (let idx = 0; idx < rawBomRows.length; idx++) {
      const r = rawBomRows[idx]!;
      const rowKey = `${idx}:${r.lvl}:${r.sap}:${r.itemNo ?? ''}`;
      if (hideUnderLvl !== null) {
        if (r.lvl > hideUnderLvl) continue;
        hideUnderLvl = null;
      }
      if (r.hasChildren && collapsedMap[rowKey]) {
        hideUnderLvl = r.lvl;
      }
      out.push({ row: r, rowKey });
    }
    return out;
  }, [rawBomRows, redlineFilter, cadTool, query, collapsedMap]);

  const toggleNode = (rowKey: string) => {
    setCollapsedMap((prev) => ({ ...prev, [rowKey]: !prev[rowKey] }));
  };

  const handleToggleExpandAll = () => {
    if (anyExpanded) {
      const next: Record<string, boolean> = {};
      for (let idx = 0; idx < rawBomRows.length; idx++) {
        const r = rawBomRows[idx]!;
        if (r.hasChildren && r.lvl >= 1) {
          next[`${idx}:${r.lvl}:${r.sap}:${r.itemNo ?? ''}`] = true;
        }
      }
      setCollapsedMap(next);
    } else {
      setCollapsedMap({});
    }
  };

  const partItems = partsData?.items ?? [];
  const totalParts = partsData?.total ?? 0;
  const currentPage = partsData?.page ?? partsPage;
  const totalPages = Math.max(1, partsData?.totalPages ?? Math.ceil(totalParts / PARTS_PAGE_SIZE));
  const pageStart = totalParts === 0 ? 0 : (currentPage - 1) * PARTS_PAGE_SIZE + 1;
  const pageEnd = Math.min(totalParts, (currentPage - 1) * PARTS_PAGE_SIZE + partItems.length);

  const facetCounts = useMemo(() => {
    const map: Record<string, number> = {};
    const facets = partsData?.facets;
    if (facets) {
      for (const ft of facets.productTypes ?? []) {
        map[ft.code.toUpperCase()] = ft.count;
      }
      map.HAS_BOM = facets.totalBomHeaders;
      map.SEED = facets.seedParts;
      map.ALL = (facets.sapLiveParts ?? 0) + (facets.seedParts ?? 0);
    }
    return map;
  }, [partsData]);

  const handleExportCsv = () => {
    if (viewMode === 'tree') {
      const rows = visibleBomRows.map(({ row: r }) => [
        `L${r.lvl}`,
        r.sap,
        r.part?.name ?? '',
        r.part?.productType ?? '',
        r.part?.rev ?? '',
        r.plant ?? r.part?.plants?.[0] ?? r.part?.tool ?? '',
        `${r.qty} ${r.unit}`,
        r.diff === 'add' ? '新增' : r.diff === 'mod' ? '升版' : r.diff === 'del' ? '删除' : '无变化',
        r.diffTxt ?? '',
        r.part?.sapSyncStatus ?? '',
      ]);
      downloadCsv(
        `EBOM_${bomSelection.productId}_${new Date().toISOString().slice(0, 10)}.csv`,
        ['层级', 'SAP 料号', '物料名称', 'SAP 类型', '版本', '工厂 / 工具', '用量', '红线状态', '变更说明', 'SAP 同步'],
        rows,
      );
      onToast?.(`已导出 ${bomSelection.productId} EBOM（${rows.length} 行）`);
      return;
    }

    const rows = partItems.map((p) => [
      p.sap,
      p.name,
      p.productType ?? '',
      p.productGroup ?? '',
      p.baseUnit || p.unit,
      p.plants?.join('/') ?? '',
      p.hasBom ? '有 BOM' : '',
      p.sapSyncStatus,
    ]);
    downloadCsv(
      `SAP_Materials_P${currentPage}_${new Date().toISOString().slice(0, 10)}.csv`,
      ['SAP 料号', '物料名称', 'SAP 类型', '物料组', '基本单位', '工厂', 'BOM 标记', 'SAP 同步'],
      rows,
    );
    onToast?.(`已导出当前页物料主数据（${rows.length} 条）`);
  };

  const activeBomTitle = bom?.productName || bomSelection.label || bomSelection.productId;
  const activeBomType = getSapTypeMeta(bom?.productType);
  const canToggleTreeNodes = redlineFilter === 'all' && !query && cadTool === 'ALL';

  return (
    <section className="cs-sheet-panel cs-enter" data-plm-panel="bom">
      {/* Row 1: BOM picker / Parts search + view toggle + actions */}
      <div className="plm-bar">
        <div className="plm-bar-left">
          {viewMode === 'tree' && (
            <PlmBomPicker
              bomSummaries={bomSummaries}
              totalBomHeaders={totalBomHeaders}
              bomSelection={bomSelection}
              activeBomTitle={activeBomTitle}
              activeBomPlant={bom?.plant || bomSelection.plant}
              onSelect={(sel) => {
                setCollapsedMap({});
                onSelectBom(sel);
              }}
            />
          )}

          <div className="cs-tabs-pill" ref={viewPill.containerRef} data-plm-bom-view-toggle="true">
            {viewPill.rect.ready && (
              <i
                className="cs-tab-pill-thumb"
                aria-hidden="true"
                style={{
                  width: `${viewPill.rect.width}px`,
                  transform: `translate3d(${viewPill.rect.left}px, 0, 0)`,
                }}
              />
            )}
            <button
              type="button"
              className="cs-tab-pill"
              data-plm-view="tree"
              data-state={viewMode === 'tree' ? 'active' : 'inactive'}
              onClick={() => onChangeViewMode('tree')}
            >
              EBOM 结构树
            </button>
            <button
              type="button"
              className="cs-tab-pill"
              data-plm-view="parts"
              data-state={viewMode === 'parts' ? 'active' : 'inactive'}
              onClick={() => onChangeViewMode('parts')}
            >
              物料主数据表
            </button>
          </div>

          {viewMode === 'parts' && (
            <input
              id="plmPartsSearch"
              type="search"
              className="plm-inline-search"
              placeholder="搜索 SAP 料号 / 名称 / 规格…"
              aria-label="搜索物料主数据"
              value={partsInputQuery}
              onChange={(e) => setPartsInputQuery(e.target.value)}
            />
          )}
        </div>

        <div className="plm-bar-right">
          {viewMode === 'tree' && changedCount > 0 && (
            <div className="cs-tabs-pill" ref={redlinePill.containerRef} data-plm-redline-filter="true">
              {redlinePill.rect.ready && (
                <i
                  className="cs-tab-pill-thumb"
                  aria-hidden="true"
                  style={{
                    width: `${redlinePill.rect.width}px`,
                    transform: `translate3d(${redlinePill.rect.left}px, 0, 0)`,
                  }}
                />
              )}
              <button
                type="button"
                className="cs-tab-pill"
                data-plm-redline="all"
                data-state={redlineFilter === 'all' ? 'active' : 'inactive'}
                onClick={() => setRedlineFilter('all')}
              >
                全部
              </button>
              <button
                type="button"
                className="cs-tab-pill"
                data-plm-redline="changed"
                data-state={redlineFilter === 'changed' ? 'active' : 'inactive'}
                onClick={() => setRedlineFilter('changed')}
              >
                仅看变更红线 ({changedCount})
              </button>
            </div>
          )}

          {viewMode === 'tree' && expandableKeys.length > 1 && !query && redlineFilter === 'all' && (
            <button
              type="button"
              className="cs-btn cs-btn--secondary"
              onClick={handleToggleExpandAll}
            >
              {anyExpanded ? '折叠子级' : '展开全部'}
            </button>
          )}

          {viewMode === 'parts' && onOpenPartRequest && (
            <button
              type="button"
              className="cs-btn cs-btn--primary"
              data-plm-drawer-trigger="true"
              data-plm-open-part-request="true"
              onClick={onOpenPartRequest}
            >
              新料查重申请
            </button>
          )}

          {viewMode === 'tree' && onOpenBaselineFreeze && (
            <button
              type="button"
              className="cs-btn cs-btn--secondary"
              data-plm-drawer-trigger="true"
              data-plm-open-baseline-freeze="true"
              onClick={onOpenBaselineFreeze}
            >
              冻结基线
            </button>
          )}

          {viewMode === 'tree' && onOpenBaselineDiff && (
            <button
              type="button"
              className="cs-btn cs-btn--secondary"
              data-plm-drawer-trigger="true"
              data-plm-open-baseline-diff="true"
              onClick={onOpenBaselineDiff}
            >
              基线对比
            </button>
          )}

          {onOpenCadImport && (
            <button
              type="button"
              className="cs-btn cs-btn--secondary"
              data-plm-drawer-trigger="true"
              data-plm-open-cad-import="true"
              onClick={onOpenCadImport}
            >
              导入 CAD BOM
            </button>
          )}

          {viewMode === 'tree' && onOpenPartRequest && (
            <button
              type="button"
              className="cs-btn cs-btn--secondary"
              data-plm-drawer-trigger="true"
              data-plm-open-part-request="true"
              onClick={onOpenPartRequest}
            >
              新料查重
            </button>
          )}

          <button
            type="button"
            className="cs-btn cs-btn--secondary"
            id="btnPlmExportCsv"
            onClick={handleExportCsv}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              width="14"
              height="14"
            >
              <path d="M12 3v12m0 0l-4-4m4 4l4-4" />
              <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
            </svg>
            导出 CSV
          </button>
        </div>
      </div>

      {/* Row 2: Context-aware filter & metadata strip */}
      {viewMode === 'tree' ? (
        <div className="plm-bar" data-plm-bom-meta="true">
          <div className="plm-bar-left">
            {isSapLiveBom && bom ? (
              <div className="plm-meta-line">
                <strong className="plm-code">{bom.material || bom.id}</strong>
                {activeBomType && (
                  <span className={activeBomType.className}>{activeBomType.code}</span>
                )}
                {bom.plant && (
                  <>
                    <span>·</span>
                    <span>
                      工厂 <strong>{bom.plant}</strong>
                    </span>
                  </>
                )}
                {bom.bomUsage && (
                  <>
                    <span>·</span>
                    <span>用途 {bom.bomUsage}</span>
                  </>
                )}
                <span>·</span>
                <span>{bom.bomVersionStatus || bom.sapStatus}</span>
              </div>
            ) : (
              <div className="cs-tabs-pill" ref={cadPill.containerRef} data-plm-cad-filter="true">
                {cadPill.rect.ready && (
                  <i
                    className="cs-tab-pill-thumb"
                    aria-hidden="true"
                    style={{
                      width: `${cadPill.rect.width}px`,
                      transform: `translate3d(${cadPill.rect.left}px, 0, 0)`,
                    }}
                  />
                )}
                {CAD_FILTER_OPTIONS.map((tool) => (
                  <button
                    key={tool}
                    type="button"
                    className="cs-tab-pill"
                    data-plm-cad-tool={tool}
                    data-state={cadTool === tool ? 'active' : 'inactive'}
                    onClick={() => setCadTool(tool)}
                  >
                    {tool === 'ALL' ? '全部' : tool}
                  </button>
                ))}
              </div>
            )}
          </div>

          {bom && (
            <div className="plm-meta-line">
              {!isSapLiveBom && bomDiff && (
                <>
                  <span>
                    基线 <strong>{bomDiff.baseRev}</strong>
                  </span>
                  <span>→</span>
                  <span className="plm-meta-accent">{bomDiff.draftRev}</span>
                  <span>·</span>
                  <span>{bomDiff.sapStatus}</span>
                  <span>·</span>
                </>
              )}
              <span>
                组件 <strong>{formatCount(rawBomRows.length)}</strong> 项
              </span>
              {typeof bomResponse?.maxDepthReached === 'number' && bomResponse.maxDepthReached > 0 && (
                <>
                  <span>·</span>
                  <span>展开至 L{bomResponse.maxDepthReached}</span>
                </>
              )}
              {bomResponse?.truncated && (
                <span className="cs-badge cs-badge--warning">已截断</span>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="plm-bar" data-plm-parts-filter-bar="true">
          <div className="plm-bar-left">
            <div className="cs-tabs-pill" ref={partFilterPill.containerRef} data-plm-part-type-filter="true">
              {partFilterPill.rect.ready && (
                <i
                  className="cs-tab-pill-thumb"
                  aria-hidden="true"
                  style={{
                    width: `${partFilterPill.rect.width}px`,
                    transform: `translate3d(${partFilterPill.rect.left}px, 0, 0)`,
                  }}
                />
              )}
              {PART_FILTER_OPTIONS.map((opt) => {
                const cnt = facetCounts[opt.key];
                return (
                  <button
                    key={opt.key}
                    type="button"
                    className="cs-tab-pill"
                    data-plm-part-filter={opt.key}
                    data-state={partFilter === opt.key ? 'active' : 'inactive'}
                    onClick={() => {
                      setPartFilter(opt.key);
                      setPartsPage(1);
                    }}
                  >
                    {opt.label}
                    {typeof cnt === 'number' && cnt > 0 && opt.key !== 'ALL' ? (
                      <span className="plm-facet-cnt">{formatCount(cnt)}</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="plm-meta-line" data-plm-parts-total="true">
            {partsLoading && <span>检索中…</span>}
            <span>
              共 <strong>{formatCount(totalParts)}</strong> 条物料
            </span>
          </div>
        </div>
      )}

      {viewMode === 'tree' ? (
        <PlmEbomGridTable
          loading={loading}
          bomLoading={bomLoading}
          rawRowCount={rawBomRows.length}
          visibleRows={visibleBomRows}
          collapsedMap={collapsedMap}
          selectedSap={selectedSap}
          canToggleTreeNodes={canToggleTreeNodes}
          onToggleNode={toggleNode}
          onSelectPart={onSelectPart}
          onSelectPartSap={onSelectPartSap}
        />
      ) : (
        <PlmPartsMasterTable
          partItems={partItems}
          partsLoading={partsLoading}
          partsError={partsError}
          selectedSap={selectedSap}
          totalParts={totalParts}
          currentPage={currentPage}
          totalPages={totalPages}
          pageStart={pageStart}
          pageEnd={pageEnd}
          onRetry={() => void loadPartsPage()}
          onSelectPart={onSelectPart}
          onJumpToBom={(sel) => {
            onSelectBom(sel);
            onChangeViewMode('tree');
          }}
          onPrevPage={() => setPartsPage((prev) => Math.max(1, prev - 1))}
          onNextPage={() => setPartsPage((prev) => Math.min(totalPages, prev + 1))}
        />
      )}
    </section>
  );
}
