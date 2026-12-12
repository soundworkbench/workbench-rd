import { TabList } from '../ui/TabList';
import { ScrollableTable, numericCell } from '../ui/WorkbenchDensity';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Plus, Search, Trash2 } from 'lucide-react';
import {
  IPD_TIMESHEET_CATEGORIES,
  IPD_TIMESHEET_CATEGORY_LABELS,
  IPD_TIMESHEET_ONSITE_LABELS,
  IPD_TIMESHEET_ONSITE_TYPES,
  IPD_TIMESHEET_WORK_TYPES,
  IPD_TIMESHEET_WORK_TYPE_LABELS,
  type IpdTimesheetCategory,
  type IpdTimesheetCreateInput,
  type IpdTimesheetListFilter,
  type IpdTimesheetListResponse,
  type IpdTimesheetOnsiteType,
  type IpdTimesheetRecord,
  type IpdTimesheetSummaryFilter,
  type IpdTimesheetSummaryResponse,
  type IpdTimesheetWorkType,
} from '../../shared/ipd-ops/index';
import {
  createIpdTimesheetApi,
  deleteIpdTimesheetApi,
  fetchIpdTimesheets,
  fetchIpdTimesheetSummary,
} from './ipdOpsApi';
import {
  CARD_STYLE,
  CONTAINER_STYLE,
  INPUT_STYLE,
  IPD_OPS_TOKENS,
  NEUTRAL_BORDER,
  PRIMARY_BTN_STYLE,
  SECONDARY_BTN_STYLE,
  SemanticPill,
  TD_STYLE,
  TH_STYLE,
} from './sharedStyles';
import { TimesheetSummaryStrip } from './TimesheetSummaryStrip';

export interface ProjectOption {
  projectId: string;
  projectName: string;
}

export interface TimesheetViewProps {
  currentUserId?: string;
  isAdmin?: boolean;
  defaultDepartment?: string;
  projectOptions?: ProjectOption[];
  initialList?: IpdTimesheetListResponse;
  initialSummary?: IpdTimesheetSummaryResponse;
  onFetchTimesheets?: (filter: IpdTimesheetListFilter) => Promise<IpdTimesheetListResponse>;
  onFetchSummary?: (filter: IpdTimesheetSummaryFilter) => Promise<IpdTimesheetSummaryResponse>;
  onCreateTimesheet?: (input: IpdTimesheetCreateInput) => Promise<IpdTimesheetRecord>;
  onDeleteTimesheet?: (id: number) => Promise<{ deletedId: number }>;
}

/**
 * P2-8: Format today's date in user's local timezone (avoids UTC yesterday bug before 08:00 UTC+8).
 */
export function localTodayIsoDate(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function TimesheetView({
  currentUserId,
  isAdmin = false,
  defaultDepartment = '',
  projectOptions,
  initialList,
  initialSummary,
  onFetchTimesheets = fetchIpdTimesheets,
  onFetchSummary = fetchIpdTimesheetSummary,
  onCreateTimesheet = createIpdTimesheetApi,
  onDeleteTimesheet = deleteIpdTimesheetApi,
}: TimesheetViewProps) {
  const [listData, setListData] = useState<IpdTimesheetListResponse | null>(initialList ?? null);
  const [summaryData, setSummaryData] = useState<IpdTimesheetSummaryResponse | null>(
    initialSummary ?? null,
  );
  const [period, setPeriod] = useState<'week' | 'month'>('week');
  const [loading, setLoading] = useState(!initialList);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const requestIdRef = useRef(0);

  const derivedProjects = useMemo<ProjectOption[]>(() => {
    const map = new Map<string, ProjectOption>();
    for (const opt of projectOptions ?? []) {
      if (opt.projectId.trim()) map.set(opt.projectId.trim(), opt);
    }
    for (const item of listData?.items ?? []) {
      if (item.projectId && !map.has(item.projectId)) {
        map.set(item.projectId, {
          projectId: item.projectId,
          projectName: item.projectName || item.projectId,
        });
      }
    }
    return Array.from(map.values());
  }, [listData, projectOptions]);

  const [entryDate, setEntryDate] = useState(() => localTodayIsoDate());
  const [projectId, setProjectId] = useState(() => projectOptions?.[0]?.projectId ?? '');
  const [customProjectName, setCustomProjectName] = useState('');
  const [department, setDepartment] = useState(defaultDepartment);
  const [workType, setWorkType] = useState<IpdTimesheetWorkType>('design');
  const [category, setCategory] = useState<IpdTimesheetCategory>('normal');
  const [hours, setHours] = useState('8');
  const [onsiteType, setOnsiteType] = useState<IpdTimesheetOnsiteType>('none');
  const [transitHours, setTransitHours] = useState('0');
  const [onsiteAllowanceEligible, setOnsiteAllowanceEligible] = useState(false);
  const [summaryText, setSummaryText] = useState('');

  useEffect(() => {
    if (!projectId && derivedProjects.length > 0) {
      setProjectId(derivedProjects[0]!.projectId);
    }
  }, [derivedProjects, projectId]);

  useEffect(() => {
    if (!department && listData?.items[0]?.department) {
      setDepartment(listData.items[0].department);
    }
  }, [department, listData]);

  const selectedProjectName = useMemo(() => {
    const match = derivedProjects.find((p) => p.projectId === projectId);
    if (match) return match.projectName;
    return customProjectName.trim() || projectId.trim();
  }, [customProjectName, derivedProjects, projectId]);

  const computedTotalHours = useMemo(() => {
    const h = Number.parseFloat(hours);
    const t = Number.parseFloat(transitHours);
    return round2((Number.isFinite(h) ? h : 0) + (Number.isFinite(t) ? t : 0));
  }, [hours, transitHours]);

  // P2-9: Single guarded fetch source with request-id check (no duplicate fetches on period switch).
  const loadAll = useCallback(
    async (targetPeriod: 'week' | 'month') => {
      const reqId = ++requestIdRef.current;
      setLoading(true);
      setErrorMsg(null);
      try {
        const anchorDate = localTodayIsoDate();
        const [listRes, summaryRes] = await Promise.all([
          onFetchTimesheets({ submittedByUserId: currentUserId }),
          onFetchSummary({ period: targetPeriod, anchorDate, submittedByUserId: currentUserId }),
        ]);
        if (reqId !== requestIdRef.current) return;
        setListData(listRes);
        setSummaryData(summaryRes);
      } catch (err: any) {
        if (reqId !== requestIdRef.current) return;
        setErrorMsg(err?.message || '加载工时台账失败');
      } finally {
        if (reqId === requestIdRef.current) setLoading(false);
      }
    },
    [currentUserId, onFetchSummary, onFetchTimesheets],
  );

  useEffect(() => {
    if (!initialList || !initialSummary) {
      void loadAll(period);
    }
  }, [initialList, initialSummary, loadAll, period]);

  const handlePeriodChange = (nextPeriod: 'week' | 'month') => {
    if (nextPeriod === period) return;
    setPeriod(nextPeriod);
    if (initialList && initialSummary) {
      const reqId = ++requestIdRef.current;
      void onFetchSummary({
        period: nextPeriod,
        anchorDate: localTodayIsoDate(),
        submittedByUserId: currentUserId,
      })
        .then((res) => {
          if (reqId === requestIdRef.current) setSummaryData(res);
        })
        .catch(() => {
          // keep current summary if external summary mock is not wired
        });
    }
  };

  const handleOnsiteChange = (next: IpdTimesheetOnsiteType) => {
    setOnsiteType(next);
    if (next === 'none') {
      setOnsiteAllowanceEligible(false);
      setTransitHours('0');
    } else {
      setOnsiteAllowanceEligible(true);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!summaryText.trim()) return;
    if (!projectId.trim()) {
      setErrorMsg('请选择或填写关联研发项目');
      return;
    }
    if (!department.trim()) {
      setErrorMsg('请填写所属部门');
      return;
    }
    const numericHours = Number.parseFloat(hours);
    const numericTransit = Number.parseFloat(transitHours || '0');
    if (!Number.isFinite(numericHours) || numericHours < 0.5) {
      setErrorMsg('实际工时不能小于 0.5 小时');
      return;
    }
    if (!Number.isFinite(numericTransit) || numericTransit < 0) {
      setErrorMsg('在途时长不能为负数');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const created = await onCreateTimesheet({
        entryDate,
        projectId: projectId.trim(),
        projectName: selectedProjectName,
        department: department.trim(),
        workType,
        category,
        hours: numericHours,
        onsiteType,
        transitHours: numericTransit,
        onsiteAllowanceEligible: onsiteType === 'none' ? false : onsiteAllowanceEligible,
        summary: summaryText.trim(),
      });
      setSummaryText('');
      if (initialList) {
        setListData((prev) => {
          const items = [created, ...(prev?.items ?? [])];
          const workHours = round2(items.reduce((s, x) => s + x.hours, 0));
          const transit = round2(items.reduce((s, x) => s + x.transitHours, 0));
          return {
            total: items.length,
            workHours,
            transitHours: transit,
            totalHours: round2(workHours + transit),
            onsiteEligibleCount: items.filter((x) => x.onsiteAllowanceEligible).length,
            items,
          };
        });
      } else {
        await loadAll(period);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || '提交工时记录失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async (entry: IpdTimesheetRecord) => {
    setErrorMsg(null);
    try {
      await onDeleteTimesheet(entry.id);
      setConfirmDeleteId(null);
      if (initialList) {
        setListData((prev) => {
          if (!prev) return prev;
          const items = prev.items.filter((i) => i.id !== entry.id);
          const workHours = round2(items.reduce((s, x) => s + x.hours, 0));
          const transit = round2(items.reduce((s, x) => s + x.transitHours, 0));
          return {
            total: items.length,
            workHours,
            transitHours: transit,
            totalHours: round2(workHours + transit),
            onsiteEligibleCount: items.filter((x) => x.onsiteAllowanceEligible).length,
            items,
          };
        });
      } else {
        await loadAll(period);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || '删除工时记录失败');
    }
  };

  const filteredItems = useMemo(() => {
    const items = listData?.items ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.projectName.toLowerCase().includes(q) ||
        item.projectId.toLowerCase().includes(q) ||
        item.department.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.entryDate.includes(q),
    );
  }, [listData, query]);

  return (
    <section style={CONTAINER_STYLE} data-ipd-ops-view="timesheet">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>轻量研发日工时填报</h2>
          <div style={{ fontSize: 12, color: IPD_OPS_TOKENS.textSecondary, marginTop: 2 }}>
            支持项目成本归集与驻场出差补贴申报，单日个人累计上限 24 小时
          </div>
        </div>

        <TabList aria-label="工时周期" style={{ display: 'flex', gap: 6 }}>
          {(['week', 'month'] as const).map((p) => {
            const active = period === p;
            return (
              <button
                key={p}
                type="button"
                role="tab" aria-selected={active} data-period-tab={p}
                onClick={() => handlePeriodChange(p)}
                style={{
                  ...SECONDARY_BTN_STYLE,
                  height: 32,
                  background: active ? IPD_OPS_TOKENS.brand : IPD_OPS_TOKENS.surface,
                  color: active ? 'var(--cs-on-brand)' : IPD_OPS_TOKENS.textPrimary,
                  border: active ? `1px solid ${IPD_OPS_TOKENS.brand}` : NEUTRAL_BORDER,
                }}
              >
                {p === 'week' ? '本周汇总' : '本月汇总'}
              </button>
            );
          })}
        </TabList>
      </div>

      {/* Weekly / Monthly Project Summary Strip */}
      <TimesheetSummaryStrip period={period} summaryData={summaryData} listData={listData} />

      {errorMsg ? (
        <div
          role="alert"
          style={{
            padding: '10px 12px',
            border: NEUTRAL_BORDER,
            borderRadius: 8,
            background: 'var(--cs-danger-bg)',
            color: IPD_OPS_TOKENS.danger,
            fontSize: 12.5,
          }}
        >
          {errorMsg}
        </div>
      ) : null}

      {/* Fast Daily Timesheet Logger */}
      <form
        onSubmit={handleSubmit}
        data-ipd-ops-form="timesheet-logger"
        style={{
          ...CARD_STYLE,
          padding: 16,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
            <Clock size={14} />
            快捷日工时打卡
          </span>
          <span
            data-computed-total-hours="true"
            style={{
              fontSize: 12.5,
              color:
                computedTotalHours > 24 ? IPD_OPS_TOKENS.danger : IPD_OPS_TOKENS.textSecondary,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            本次合计：<strong>{computedTotalHours} h</strong>（上限 24h/日）
          </span>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
            gap: 10,
          }}
        >
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, color: IPD_OPS_TOKENS.textSecondary }}>发生日期</span>
            <input
              type="date"
              aria-label="工时发生日期"
              value={entryDate}
              onChange={(e) => setEntryDate(e.target.value)}
              style={{ ...INPUT_STYLE, width: '100%' }}
              required
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, color: IPD_OPS_TOKENS.textSecondary }}>关联研发项目</span>
            {derivedProjects.length > 0 ? (
              <select
                aria-label="关联研发项目"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                style={{ ...INPUT_STYLE, width: '100%' }}
                required
              >
                <option value="">请选择项目</option>
                {derivedProjects.map((p) => (
                  <option key={p.projectId} value={p.projectId}>
                    {p.projectName}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                aria-label="关联研发项目"
                placeholder="输入项目 ID…"
                value={projectId}
                onChange={(e) => {
                  setProjectId(e.target.value);
                  setCustomProjectName(e.target.value);
                }}
                style={{ ...INPUT_STYLE, width: '100%' }}
                required
              />
            )}
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, color: IPD_OPS_TOKENS.textSecondary }}>所属部门</span>
            <input
              type="text"
              aria-label="所属部门"
              placeholder="如 硬件研发部"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              style={{ ...INPUT_STYLE, width: '100%' }}
              required
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, color: IPD_OPS_TOKENS.textSecondary }}>工作类型</span>
            <select
              aria-label="工作类型"
              value={workType}
              onChange={(e) => setWorkType(e.target.value as IpdTimesheetWorkType)}
              style={{ ...INPUT_STYLE, width: '100%' }}
            >
              {IPD_TIMESHEET_WORK_TYPES.map((w) => (
                <option key={w} value={w}>
                  {IPD_TIMESHEET_WORK_TYPE_LABELS[w]}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, color: IPD_OPS_TOKENS.textSecondary }}>工时类别</span>
            <select
              aria-label="工时类别"
              value={category}
              onChange={(e) => setCategory(e.target.value as IpdTimesheetCategory)}
              style={{ ...INPUT_STYLE, width: '100%' }}
            >
              {IPD_TIMESHEET_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {IPD_TIMESHEET_CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, color: IPD_OPS_TOKENS.textSecondary }}>实际工时 (h)</span>
            <input
              type="number"
              aria-label="实际工时"
              min={0.5}
              max={24}
              step={0.5}
              value={hours}
              onChange={(e) => setHours(e.target.value)}
              style={{ ...INPUT_STYLE, width: '100%', fontVariantNumeric: 'tabular-nums' }}
              required
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, color: IPD_OPS_TOKENS.textSecondary }}>驻场出差类型</span>
            <select
              aria-label="驻场出差类型"
              value={onsiteType}
              onChange={(e) => handleOnsiteChange(e.target.value as IpdTimesheetOnsiteType)}
              style={{ ...INPUT_STYLE, width: '100%' }}
            >
              {IPD_TIMESHEET_ONSITE_TYPES.map((o) => (
                <option key={o} value={o}>
                  {IPD_TIMESHEET_ONSITE_LABELS[o]}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, color: IPD_OPS_TOKENS.textSecondary }}>在途时长 (h)</span>
            <input
              type="number"
              aria-label="在途时长"
              min={0}
              max={24}
              step={0.5}
              value={transitHours}
              onChange={(e) => setTransitHours(e.target.value)}
              style={{ ...INPUT_STYLE, width: '100%', fontVariantNumeric: 'tabular-nums' }}
            />
          </label>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <input
            type="text"
            aria-label="工作内容摘要"
            placeholder="简述当日研发产出（如：完成主板电源纹波复测与波形归档）…"
            value={summaryText}
            onChange={(e) => setSummaryText(e.target.value)}
            style={{ ...INPUT_STYLE, flex: '1 1 280px' }}
            required
          />

          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12.5,
              color:
                onsiteType === 'none' ? IPD_OPS_TOKENS.textSecondary : IPD_OPS_TOKENS.textPrimary,
              cursor: onsiteType === 'none' ? 'not-allowed' : 'pointer',
              userSelect: 'none',
            }}
          >
            <input
              type="checkbox"
              aria-label="驻场补贴资格"
              checked={onsiteType !== 'none' && onsiteAllowanceEligible}
              disabled={onsiteType === 'none'}
              onChange={(e) => setOnsiteAllowanceEligible(e.target.checked)}
            />
            申报驻场补贴（待复核）
          </label>

          <button type="submit" disabled={submitting} style={PRIMARY_BTN_STYLE}>
            <Plus size={14} />
            {submitting ? '提交中…' : '提交工时'}
          </button>
        </div>
      </form>

      {/* Personal History Table */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <span style={{ fontWeight: 600, fontSize: 14 }}>近期工时填报明细</span>
        <div style={{ position: 'relative', width: 280 }}>
          <Search
            size={14}
            style={{
              position: 'absolute',
              left: 10,
              top: '50%',
              transform: 'translateY(-50%)',
              color: IPD_OPS_TOKENS.textSecondary,
              pointerEvents: 'none',
            }}
          />
          <input
            type="search"
            aria-label="搜索工时记录"
            placeholder="搜索项目、部门、日期或摘要…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ ...INPUT_STYLE, width: '100%', paddingLeft: 30 }}
          />
        </div>
      </div>

      <ScrollableTable label="工时明细表" style={{ ...CARD_STYLE }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }} data-ipd-ops-table="timesheets">
          <thead>
            <tr>
              <th style={TH_STYLE}>日期</th>
              <th style={TH_STYLE}>关联项目 / 部门</th>
              <th style={TH_STYLE}>工作类型 / 类别</th>
              <th style={{ ...TH_STYLE, ...numericCell }}>实际 / 在途 / 总计</th>
              <th style={TH_STYLE}>驻场补贴</th>
              <th style={TH_STYLE}>工作摘要</th>
              <th style={TH_STYLE}>操作</th>
            </tr>
          </thead>
          <tbody>
            {loading && filteredItems.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ ...TD_STYLE, textAlign: 'center', color: IPD_OPS_TOKENS.textSecondary }}>
                  正在加载工时明细…
                </td>
              </tr>
            ) : filteredItems.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ ...TD_STYLE, textAlign: 'center', color: IPD_OPS_TOKENS.textSecondary }}>
                  暂无工时填报记录
                </td>
              </tr>
            ) : (
              filteredItems.map((entry) => {
                // P2-10: Fail-closed — hide delete unless admin or verified owner.
                const canDelete =
                  isAdmin || (Boolean(currentUserId) && entry.submittedByUserId === currentUserId);
                const confirming = confirmDeleteId === entry.id;
                return (
                  <tr key={entry.id} data-timesheet-row={entry.id}>
                    <td style={{ ...TD_STYLE, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                      {entry.entryDate}
                    </td>
                    <td style={TD_STYLE}>
                      <div style={{ fontWeight: 500 }}>{entry.projectName}</div>
                      <div style={{ fontSize: 11.5, color: IPD_OPS_TOKENS.textSecondary }}>
                        {entry.department}
                      </div>
                    </td>
                    <td style={TD_STYLE}>
                      <div>{IPD_TIMESHEET_WORK_TYPE_LABELS[entry.workType]}</div>
                      <div style={{ fontSize: 11.5, color: IPD_OPS_TOKENS.textSecondary }}>
                        {IPD_TIMESHEET_CATEGORY_LABELS[entry.category]}
                      </div>
                    </td>
                    <td style={{ ...TD_STYLE, ...numericCell, whiteSpace: 'nowrap' }}>
                      <strong>{entry.totalHours}h</strong>
                      <div style={{ fontSize: 11.5, color: IPD_OPS_TOKENS.textSecondary }}>
                        工时 {entry.hours}h · 在途 {entry.transitHours}h
                      </div>
                    </td>
                    <td style={TD_STYLE}>
                      {entry.onsiteAllowanceEligible ? (
                        <SemanticPill
                          label={`${IPD_TIMESHEET_ONSITE_LABELS[entry.onsiteType]} · 补贴`}
                          tone="success"
                        />
                      ) : (
                        <span style={{ fontSize: 12, color: IPD_OPS_TOKENS.textSecondary }}>
                          {IPD_TIMESHEET_ONSITE_LABELS[entry.onsiteType]}
                        </span>
                      )}
                    </td>
                    <td style={{ ...TD_STYLE, maxWidth: 280 }}>{entry.summary}</td>
                    <td style={TD_STYLE}>
                      {canDelete ? (
                        confirming ? (
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button
                              type="button"
                              data-confirm-delete-timesheet={entry.id}
                              onClick={() => void handleConfirmDelete(entry)}
                              style={{
                                ...SECONDARY_BTN_STYLE,
                                height: 28,
                                padding: '0 8px',
                                fontSize: 12,
                                color: IPD_OPS_TOKENS.danger,
                              }}
                            >
                              确认删除
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              style={{ ...SECONDARY_BTN_STYLE, height: 28, padding: '0 8px', fontSize: 12 }}
                            >
                              取消
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            aria-label={`删除工时记录 ${entry.id}`}
                            data-delete-timesheet={entry.id}
                            onClick={() => setConfirmDeleteId(entry.id)}
                            style={{ ...SECONDARY_BTN_STYLE, height: 28, padding: '0 8px' }}
                          >
                            <Trash2 size={13} />
                          </button>
                        )
                      ) : (
                        <span style={{ fontSize: 12, color: IPD_OPS_TOKENS.textSecondary }}>只读</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </ScrollableTable>
    </section>
  );
}
