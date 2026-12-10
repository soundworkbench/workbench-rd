import React from 'react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  fetchPlmBaselineDiff,
  fetchPlmBaselines,
  freezePlmBaseline,
} from './plmApi.js';
import type {
  PlmBaselineDiffResponse,
  PlmBaselineDiffRow,
  PlmBaselineStageTag,
  PlmBomBaseline,
} from '../../shared/plm/index.js';

export interface PlmBaselineDiffDrawerProps {
  productId: string;
  productName: string;
  bomKey?: string;
  plant?: string;
  initialMode: 'freeze' | 'diff';
  onToast?: (msg: string) => void;
}

const STAGE_TAGS: PlmBaselineStageTag[] = ['EVT', 'DVT', 'PVT', 'MP'];

function renderDiffStatusBadge(status: PlmBaselineDiffRow['status']) {
  if (status === 'added') {
    return <span className="plm-diff-pill plm-diff-pill--add">+ 新增</span>;
  }
  if (status === 'removed') {
    return <span className="plm-diff-pill plm-diff-pill--del">- 删除</span>;
  }
  if (status === 'qty_changed') {
    return <span className="plm-diff-pill plm-diff-pill--mod">~ 用量</span>;
  }
  if (status === 'rev_changed') {
    return <span className="plm-diff-pill plm-diff-pill--mod">↑ 升版</span>;
  }
  return <span className="plm-muted">一致</span>;
}

export function PlmBaselineDiffDrawer({
  productId,
  productName,
  bomKey,
  plant,
  initialMode,
  onToast,
}: PlmBaselineDiffDrawerProps) {
  const [mode, setMode] = useState<'diff' | 'freeze'>(initialMode);
  const [baselines, setBaselines] = useState<PlmBomBaseline[]>([]);
  const [loadingList, setLoadingList] = useState(false);

  // Freeze form
  const [stageTag, setStageTag] = useState<PlmBaselineStageTag>('DVT');
  const [name, setName] = useState(`${productName} DVT 冻结基线`);
  const [note, setNote] = useState('');
  const [freezing, setFreezing] = useState(false);
  const [freezeError, setFreezeError] = useState<string | null>(null);

  // Diff state
  const [fromBaseline, setFromBaseline] = useState<string>('');
  const [toBaseline, setToBaseline] = useState<string>('current');
  const [onlyChanged, setOnlyChanged] = useState<boolean>(true);
  const [diffResult, setDiffResult] = useState<PlmBaselineDiffResponse | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    setName(`${productName} ${stageTag} 冻结基线`);
  }, [productName, stageTag]);

  const loadBaselines = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetchPlmBaselines({ productId });
      let list = res.items ?? [];
      if (list.length === 0) {
        const allRes = await fetchPlmBaselines();
        list = allRes.items ?? [];
      }
      setBaselines(list);
      if (list.length > 0) {
        setFromBaseline((prev) =>
          prev && list.some((b) => b.baselineNo === prev) ? prev : list[0]!.baselineNo,
        );
      }
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : '加载基线列表失败');
    } finally {
      setLoadingList(false);
    }
  }, [productId, onToast]);

  useEffect(() => {
    void loadBaselines();
  }, [loadBaselines]);

  const runDiff = useCallback(async () => {
    if (!fromBaseline) {
      setDiffResult(null);
      return;
    }
    setDiffLoading(true);
    setDiffError(null);
    try {
      const res = await fetchPlmBaselineDiff(fromBaseline, toBaseline || 'current');
      setDiffResult(res);
    } catch (err) {
      setDiffError(err instanceof Error ? err.message : '基线对比失败');
      setDiffResult(null);
    } finally {
      setDiffLoading(false);
    }
  }, [fromBaseline, toBaseline]);

  useEffect(() => {
    if (mode !== 'diff' || !fromBaseline) return;
    void runDiff();
  }, [mode, fromBaseline, toBaseline, runDiff]);

  const handleFreeze = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFreezeError('请填写基线名称');
      return;
    }
    setFreezeError(null);
    setFreezing(true);
    try {
      const res = await freezePlmBaseline({
        productId,
        bomKey,
        plant,
        stageTag,
        name: name.trim(),
        note: note.trim() || undefined,
      });
      setBaselines((prev) => [res.baseline, ...prev]);
      setFromBaseline(res.baseline.baselineNo);
      setToBaseline('current');
      setNote('');
      setMode('diff');
      onToast?.(`已冻结基线 ${res.baseline.baselineNo}（${res.baseline.rowCount} 项）`);
    } catch (err) {
      setFreezeError(err instanceof Error ? err.message : '冻结基线失败');
    } finally {
      setFreezing(false);
    }
  };

  const visibleDiffRows = useMemo(() => {
    const rows = diffResult?.rows ?? [];
    if (!onlyChanged) return rows;
    return rows.filter((r) => r.status !== 'same');
  }, [diffResult, onlyChanged]);

  return (
    <div className="plm-drawer-stack" data-plm-baseline-drawer="true">
      <div className="plm-seg-row">
        <button
          type="button"
          className={`plm-seg-btn ${mode === 'diff' ? 'is-active' : ''}`}
          onClick={() => setMode('diff')}
        >
          基线红线对比
        </button>
        <button
          type="button"
          className={`plm-seg-btn ${mode === 'freeze' ? 'is-active' : ''}`}
          onClick={() => setMode('freeze')}
        >
          冻结当前基线
        </button>
      </div>

      {mode === 'freeze' ? (
        <form className="plm-form" onSubmit={handleFreeze}>
          {freezeError && <div className="cs-alert cs-alert--danger">{freezeError}</div>}

          <div className="cs-node-row">
            <div className="cs-deliv-row">
              <span className="plm-muted">当前父件</span>
              <strong className="plm-code">{productId}</strong>
            </div>
            <div className="cs-deliv-row">
              <span className="plm-muted">产品名称</span>
              <span>{productName}</span>
            </div>
            {plant && (
              <div className="cs-deliv-row">
                <span className="plm-muted">工厂</span>
                <strong className="plm-code">{plant}</strong>
              </div>
            )}
          </div>

          <div className="plm-field">
            <label htmlFor="plmBlStage">阶段标签</label>
            <div className="plm-chip-group">
              {STAGE_TAGS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className={`plm-choice-chip ${stageTag === tag ? 'is-active' : ''}`}
                  onClick={() => setStageTag(tag)}
                >
                  {tag}
                </button>
              ))}
            </div>
          </div>

          <div className="plm-field">
            <label htmlFor="plmBlName">基线名称</label>
            <input
              id="plmBlName"
              className="plm-input"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="plm-field">
            <label htmlFor="plmBlNote">冻结说明（可选）</label>
            <textarea
              id="plmBlNote"
              className="plm-textarea"
              placeholder="例如：TR4 评审通过，锁定 DVT 试产 BOM"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          <div className="plm-detail-actions">
            <button
              type="submit"
              className="cs-btn cs-btn--primary"
              disabled={freezing}
              data-plm-submit-freeze="true"
            >
              {freezing ? '冻结中…' : '立即冻结 BOM 基线'}
            </button>
          </div>
        </form>
      ) : (
        <div className="plm-drawer-stack">
          {loadingList && baselines.length === 0 ? (
            <div className="plm-empty">正在加载已冻结基线…</div>
          ) : baselines.length === 0 ? (
            <div className="cs-node-row">
              <div className="cs-node-meta">当前产品暂无已冻结基线，可先冻结一份 EVT/DVT 基线。</div>
              <div className="plm-detail-actions" style={{ marginTop: 8 }}>
                <button
                  type="button"
                  className="cs-btn cs-btn--primary plm-btn-sm"
                  onClick={() => setMode('freeze')}
                >
                  冻结首份基线
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="plm-grid-2">
                <div className="plm-field">
                  <label htmlFor="plmDiffFrom">基准基线 (From)</label>
                  <select
                    id="plmDiffFrom"
                    className="cs-select"
                    style={{ width: '100%' }}
                    value={fromBaseline}
                    onChange={(e) => setFromBaseline(e.target.value)}
                  >
                    {baselines.map((b) => (
                      <option key={b.baselineNo} value={b.baselineNo}>
                        [{b.stageTag}] {b.baselineNo} · {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="plm-field">
                  <label htmlFor="plmDiffTo">对比目标 (To)</label>
                  <select
                    id="plmDiffTo"
                    className="cs-select"
                    style={{ width: '100%' }}
                    value={toBaseline}
                    onChange={(e) => setToBaseline(e.target.value)}
                  >
                    <option value="current">当前实时 BOM</option>
                    {baselines.map((b) => (
                      <option key={b.baselineNo} value={b.baselineNo}>
                        [{b.stageTag}] {b.baselineNo} · {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {diffError && <div className="cs-alert cs-alert--danger">{diffError}</div>}

              {diffLoading ? (
                <div className="plm-empty">正在计算双版本红线差异…</div>
              ) : diffResult ? (
                <>
                  <div className="plm-diff-summary-bar">
                    <span className="plm-diff-pill plm-diff-pill--add">
                      +{diffResult.counts.added} 新增
                    </span>
                    <span className="plm-diff-pill plm-diff-pill--del">
                      -{diffResult.counts.removed} 删除
                    </span>
                    <span className="plm-diff-pill plm-diff-pill--mod">
                      ~{diffResult.counts.qtyChanged} 用量
                    </span>
                    <span className="plm-diff-pill plm-diff-pill--mod">
                      ↑{diffResult.counts.revChanged} 升版
                    </span>
                    <label className="plm-inline-check">
                      <input
                        type="checkbox"
                        checked={onlyChanged}
                        onChange={(e) => setOnlyChanged(e.target.checked)}
                      />
                      <span>仅看差异</span>
                    </label>
                  </div>

                  <div className="plm-wu-table-wrap">
                    <table className="plm-wu-table" data-plm-baseline-diff-table="true">
                      <thead>
                        <tr>
                          <th>差异</th>
                          <th>料号 / 名称</th>
                          <th>用量</th>
                          <th>版本</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleDiffRows.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="plm-empty">
                              两份基线完全一致，无差异项
                            </td>
                          </tr>
                        ) : (
                          visibleDiffRows.map((r, idx) => (
                            <tr key={`${r.sap}-${idx}`}>
                              <td>{renderDiffStatusBadge(r.status)}</td>
                              <td>
                                <span className="plm-wu-parent-name" title={r.name}>
                                  {r.name || r.sap}
                                </span>
                                <span className="plm-code" style={{ fontSize: 11 }}>
                                  {r.sap}
                                </span>
                              </td>
                              <td className="plm-qty">
                                {r.fromQty !== r.toQty
                                  ? `${r.fromQty ?? '—'} → ${r.toQty ?? '—'}`
                                  : `${r.toQty ?? r.fromQty ?? '—'} ${r.unit}`}
                              </td>
                              <td className="plm-muted">
                                {r.fromRev !== r.toRev
                                  ? `${r.fromRev ?? '—'} → ${r.toRev ?? '—'}`
                                  : (r.toRev ?? r.fromRev ?? '—')}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : null}
            </>
          )}
        </div>
      )}
    </div>
  );
}
