import React from 'react';
import { useEffect, useRef } from 'react';
import type { RdProject, RoadmapItem } from '../../shared/types.js';
import { useHorizontalGlide } from '../hooks/useGliding.js';
import { attachDragPan, dateToPct, LINES, PDP_STAGES } from '../lib/ipd.js';

const MONTHS = ['26/05', '06', '07', '08', '09', '10', '11', '12 今', '27/01', '02', '03', '04', '05'];

interface ProjectsViewProps {
  today: string;
  roadmap: RoadmapItem[];
  projects: RdProject[];
  projTab: 'roadmap' | 'list';
  rmLevel: 'ALL' | '公司级';
  ovLine: string;
  ovTpl: 'PDP' | 'ALL';
  ovStatus: 'open' | 'done';
  ovShowTest: boolean;
  isMobileCompact: boolean;
  selectedRmId: string | null;
  onChangeProjTab: (tab: 'roadmap' | 'list') => void;
  onChangeRmLevel: (level: 'ALL' | '公司级') => void;
  onSelectRoadmapItem: (item: RoadmapItem) => void;
  onChangeOvTpl: (tpl: 'PDP' | 'ALL') => void;
  onChangeOvStatus: (st: 'open' | 'done') => void;
  onChangeOvLine: (line: string) => void;
  onChangeOvShowTest: (show: boolean) => void;
  onClickProjectRow: (project: RdProject) => void;
}

export function ProjectsView(props: ProjectsViewProps) {
  const {
    today,
    roadmap,
    projects,
    projTab,
    rmLevel,
    ovLine,
    ovTpl,
    ovStatus,
    ovShowTest,
    isMobileCompact,
    selectedRmId,
    onChangeProjTab,
    onChangeRmLevel,
    onSelectRoadmapItem,
    onChangeOvTpl,
    onChangeOvStatus,
    onChangeOvLine,
    onChangeOvShowTest,
    onClickProjectRow,
  } = props;

  const rmScrollRef = useRef<HTMLDivElement | null>(null);
  const lineTabs = useHorizontalGlide(projTab, '.cs-tab-line[data-state="active"]');
  const rmPill = useHorizontalGlide(`${projTab}:${rmLevel}`, '.cs-tab-pill[data-state="active"]');
  const ovTplPill = useHorizontalGlide(`${projTab}:${ovTpl}`, '.cs-tab-pill[data-state="active"]');
  const ovStPill = useHorizontalGlide(`${projTab}:${ovStatus}`, '.cs-tab-pill[data-state="active"]');

  useEffect(() => {
    const el = rmScrollRef.current;
    if (!el || projTab !== 'roadmap' || isMobileCompact) return;
    if (el.scrollWidth > el.clientWidth + 20) {
      el.scrollLeft = Math.max(0, el.scrollWidth - el.clientWidth);
    }
    return attachDragPan(el);
  }, [projTab, rmLevel, isMobileCompact, roadmap.length]);

  const items = roadmap.filter((x) => rmLevel === 'ALL' || x.lv === '公司级');
  const dated = items
    .filter((x): x is RoadmapItem & { rel: string } => Boolean(x.rel))
    .sort((a, b) => a.rel.localeCompare(b.rel));
  const undated = items.filter((x) => !x.rel);
  const todayPct = dateToPct(today);
  const todayLabel = today.length >= 10 ? `今天 ${today.slice(5).replace('-', '/')}` : '今天';

  // Project list grouping
  const filteredList = projects.filter((p) => {
    if (!ovShowTest && p.tst) return false;
    if (ovStatus === 'open' && p.fin) return false;
    if (ovStatus === 'done' && !p.fin) return false;
    if (ovTpl === 'PDP' && p.tpl !== '产品开发流程') return false;
    if (ovLine !== 'ALL' && p.ln !== ovLine) return false;
    return true;
  });

  const groups: Record<string, RdProject[]> = {};
  for (const p of filteredList) {
    const key = p.ln || '未分线';
    (groups[key] = groups[key] ?? []).push(p);
  }
  const orderedGroups = [
    ...LINES.filter((l) => Boolean(groups[l])),
    ...Object.keys(groups).filter((l) => !(LINES as readonly string[]).includes(l)),
  ];

  return (
    <section className="cs-sheet-panel">
      <div className="cs-tabs-bar">
        <div className="cs-tabs-line" role="tablist" ref={lineTabs.containerRef}>
          <button
            type="button"
            className="cs-tab-line"
            role="tab"
            data-ptab="roadmap"
            data-state={projTab === 'roadmap' ? 'active' : 'inactive'}
            onClick={() => onChangeProjTab('roadmap')}
          >
            发布路线图
          </button>
          <button
            type="button"
            className="cs-tab-line"
            role="tab"
            data-ptab="list"
            data-state={projTab === 'list' ? 'active' : 'inactive'}
            onClick={() => onChangeProjTab('list')}
          >
            项目清单
          </button>
          {lineTabs.rect.ready && (
            <i
              className="cs-tab-line-ink"
              aria-hidden="true"
              style={{
                width: `${lineTabs.rect.width}px`,
                transform: `translate3d(${lineTabs.rect.left}px, 0, 0)`,
              }}
            />
          )}
        </div>

        {projTab === 'roadmap' && (
          <div className="cs-tabs-pill" ref={rmPill.containerRef}>
            {rmPill.rect.ready && (
              <i
                className="cs-tab-pill-thumb"
                aria-hidden="true"
                style={{
                  width: `${rmPill.rect.width}px`,
                  transform: `translate3d(${rmPill.rect.left}px, 0, 0)`,
                }}
              />
            )}
            <button
              type="button"
              className="cs-tab-pill"
              data-rmlv="ALL"
              data-state={rmLevel === 'ALL' ? 'active' : 'inactive'}
              onClick={() => onChangeRmLevel('ALL')}
            >
              全部 {roadmap.length} 款
            </button>
            <button
              type="button"
              className="cs-tab-pill"
              data-rmlv="公司级"
              data-state={rmLevel === '公司级' ? 'active' : 'inactive'}
              onClick={() => onChangeRmLevel('公司级')}
            >
              公司级重点
            </button>
          </div>
        )}
      </div>

      {projTab === 'roadmap' ? (
        isMobileCompact ? (
          <div className="rm-m-wrap cs-enter">
            {(() => {
              const up = dated.filter((x) => x.od === 0);
              const od = dated.filter((x) => x.od > 0).sort((a, b) => b.od - a.od);
              const renderCard = (x: RoadmapItem, kind: 'up' | 'od' | 'un') => (
                <button
                  key={x.id}
                  type="button"
                  className={`rm-m-card ${kind === 'od' ? 'is-overdue' : ''}`}
                  data-rm-id={x.id}
                  onClick={() => onSelectRoadmapItem(x)}
                >
                  <div>
                    <span className="rm-m-name" title={x.n}>
                      {x.lv === '公司级' && <span className="rm-star">★</span>}
                      {x.sn}
                    </span>
                    <span className="rm-m-sub" title={x.n}>
                      {x.ln} · {x.st}阶段{x.pvt ? ` · PVT ${x.pvt.slice(5)}` : ''}
                    </span>
                  </div>
                  <div className="rm-m-right">
                    {kind === 'un' ? (
                      <span className="rm-m-delta">未填发布日</span>
                    ) : kind === 'od' ? (
                      <>
                        <span className="rm-m-date">超 {x.od} 天</span>
                        <span className="rm-m-delta">原定 {x.rel?.slice(5)}</span>
                      </>
                    ) : (
                      <>
                        <span className="rm-m-date">{x.rel?.slice(5)}</span>
                        <span className="rm-m-delta">{x.left ?? 0} 天后拟发</span>
                      </>
                    )}
                  </div>
                </button>
              );
              return (
                <>
                  <div className="rm-m-gtitle">即将发布（{up.length} 款）</div>
                  {up.map((x) => renderCard(x, 'up'))}
                  <div className="rm-m-gtitle is-danger">已超期未发（{od.length} 款）</div>
                  {od.map((x) => renderCard(x, 'od'))}
                  {undated.length > 0 && (
                    <>
                      <div className="rm-m-gtitle">未排发布日期（{undated.length} 款）</div>
                      {undated.map((x) => renderCard(x, 'un'))}
                    </>
                  )}
                </>
              );
            })()}
          </div>
        ) : (
          <div className="cs-enter">
            <div className="rm-scroll" id="rmScroll" ref={rmScrollRef}>
              <div className="rm-canvas">
                <div className="rm-axis-row">
                  <div className="rm-axis-corner">产研线</div>
                  <div className="rm-axis-months">
                    {MONTHS.map((m, i) => (
                      <div key={m} className={`rm-month ${i === 7 ? 'is-now' : ''}`}>
                        {m}
                      </div>
                    ))}
                  </div>
                </div>

                {LINES.map((lineName, lIdx) => {
                  const lItems = dated.filter((x) => x.ln === lineName);
                  const rowEnds: number[] = [];
                  const placed = lItems.map((x) => {
                    const leftPct = dateToPct(x.rel);
                    const labelLen = x.sn.length + (x.lv === '公司级' ? 2 : 0);
                    const estW = Math.min(28, Math.max(16, labelLen * 1.18 + 9.2));
                    let row = 0;
                    while (row < rowEnds.length && (rowEnds[row] ?? 0) > leftPct - 0.8) {
                      row++;
                    }
                    rowEnds[row] = leftPct + estW;
                    return { item: x, leftPct, row };
                  });
                  const rows = Math.max(1, rowEnds.length);
                  const laneH = Math.max(70, 20 + rows * 46 + (lIdx === 0 ? 14 : 0));
                  const topBase = lIdx === 0 ? 24 : 13;

                  return (
                    <div className="rm-lane" key={lineName}>
                      <div className="rm-lane-lbl">
                        <span className="rm-lane-name">{lineName}</span>
                      </div>
                      <div className="rm-track" style={{ height: `${laneH}px` }}>
                        <div className="rm-today-line" style={{ left: `${todayPct.toFixed(2)}%` }} />
                        {lIdx === 0 && (
                          <div className="rm-today-tag" style={{ left: `${todayPct.toFixed(2)}%` }}>
                            {todayLabel}
                          </div>
                        )}
                        {placed.map(({ item: x, leftPct, row }) => {
                          const cls = ['rm-item', x.od > 0 ? 'is-overdue' : 'is-upcoming'];
                          if (selectedRmId === x.id) cls.push('is-selected');
                          const dateLbl = x.od > 0 ? `超 ${x.od} 天` : x.rel.slice(5);
                          const subTxt = `${x.st}阶段${x.pvt ? ` · PVT ${x.pvt.slice(5)}` : ''}`;
                          return (
                            <button
                              key={x.id}
                              type="button"
                              className={cls.join(' ')}
                              data-rm-id={x.id}
                              style={{
                                left: `${leftPct.toFixed(2)}%`,
                                top: `${topBase + row * 46}px`,
                              }}
                              title={`${x.n} · 计划发布 ${x.rel}`}
                              onClick={() => onSelectRoadmapItem(x)}
                            >
                              <div className="rm-item-main">
                                <span className="rm-item-name" title={x.n}>
                                  {x.lv === '公司级' && <span className="rm-star">★</span>}
                                  {x.sn}
                                </span>
                                <span className="rm-item-sub" title={subTxt}>
                                  {subTxt}
                                </span>
                              </div>
                              <span className="rm-item-date rm-item-tag">
                                <i className="cs-dot" />
                                {dateLbl}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {undated.length > 0 && (
              <div className="rm-unsched">
                <span className="rm-unsched-title">未排发布日期（{undated.length} 款）</span>
                <div className="rm-unsched-list">
                  {undated.map((x) => (
                    <button
                      key={x.id}
                      type="button"
                      className="rm-unsched-btn"
                      data-rm-id={x.id}
                      onClick={() => onSelectRoadmapItem(x)}
                    >
                      {x.lv === '公司级' && <span className="rm-star">★</span>}
                      {x.n}
                      <span>
                        {x.ln} · {x.st}阶段
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )
      ) : (
        <>
          <div className="list-filter-bar cs-enter">
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              <div className="cs-tabs-pill" ref={ovTplPill.containerRef}>
                {ovTplPill.rect.ready && (
                  <i
                    className="cs-tab-pill-thumb"
                    aria-hidden="true"
                    style={{
                      width: `${ovTplPill.rect.width}px`,
                      transform: `translate3d(${ovTplPill.rect.left}px, 0, 0)`,
                    }}
                  />
                )}
                <button
                  type="button"
                  className="cs-tab-pill"
                  data-ovtpl="PDP"
                  data-state={ovTpl === 'PDP' ? 'active' : 'inactive'}
                  onClick={() => onChangeOvTpl('PDP')}
                >
                  产品开发流程
                </button>
                <button
                  type="button"
                  className="cs-tab-pill"
                  data-ovtpl="ALL"
                  data-state={ovTpl === 'ALL' ? 'active' : 'inactive'}
                  onClick={() => onChangeOvTpl('ALL')}
                >
                  全部 8 类
                </button>
              </div>

              <div className="cs-tabs-pill" ref={ovStPill.containerRef}>
                {ovStPill.rect.ready && (
                  <i
                    className="cs-tab-pill-thumb"
                    aria-hidden="true"
                    style={{
                      width: `${ovStPill.rect.width}px`,
                      transform: `translate3d(${ovStPill.rect.left}px, 0, 0)`,
                    }}
                  />
                )}
                <button
                  type="button"
                  className="cs-tab-pill"
                  data-ovst="open"
                  data-state={ovStatus === 'open' ? 'active' : 'inactive'}
                  onClick={() => onChangeOvStatus('open')}
                >
                  在研中
                </button>
                <button
                  type="button"
                  className="cs-tab-pill"
                  data-ovst="done"
                  data-state={ovStatus === 'done' ? 'active' : 'inactive'}
                  onClick={() => onChangeOvStatus('done')}
                >
                  已完结
                </button>
              </div>

              <select
                className="cs-select"
                id="ovLineSel"
                aria-label="按产研线筛选"
                value={ovLine}
                onChange={(e) => onChangeOvLine(e.target.value)}
              >
                <option value="ALL">全部产研线</option>
                {LINES.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>

            <label className="cs-switch-wrap">
              <input
                type="checkbox"
                id="chkShowTest"
                checked={ovShowTest}
                onChange={(e) => onChangeOvShowTest(e.target.checked)}
              />
              <span>显示测试项目</span>
            </label>
          </div>

          <div className="cs-table-wrap cs-enter">
            <table className="cs-table">
              <thead>
                <tr>
                  <th>项目名称</th>
                  <th>当前阶段</th>
                  <th>IPD 六阶段</th>
                  <th>计划发布日</th>
                  <th>完成率</th>
                  <th>过程诊断</th>
                </tr>
              </thead>
              <tbody>
                {orderedGroups.map((g) => {
                  const rows = [...(groups[g] ?? [])].sort(
                    (a, b) => b.hasWf - a.hasWf || b.rt - a.rt,
                  );
                  return [
                    <tr className="list-group-row" key={`grp-${g}`}>
                      <td colSpan={6}>
                        {g}（{rows.length} 个）
                      </td>
                    </tr>,
                    ...rows.map((p) => {
                      const stIdx = (PDP_STAGES as readonly string[]).indexOf(p.st);
                      return (
                        <tr
                          key={p.id}
                          className="is-click"
                          data-open-proj={p.id}
                          onClick={() => onClickProjectRow(p)}
                        >
                          <td>
                            <strong>
                              {p.lv === '公司级' && <span className="rm-star">★</span>}
                              {p.n}
                            </strong>
                            {ovTpl === 'ALL' && <small>{p.tpl}</small>}
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>{p.st}阶段</td>
                          <td>
                            {p.tpl === '产品开发流程' ? (
                              <span className="cs-mini-steps">
                                {PDP_STAGES.map((stName, i) => (
                                  <i
                                    key={stName}
                                    className={`cs-mini-step ${
                                      p.fin || i < stIdx
                                        ? 'is-done'
                                        : i === stIdx
                                          ? 'is-cur'
                                          : ''
                                    }`}
                                  />
                                ))}
                              </span>
                            ) : (
                              <span style={{ color: 'var(--cs-muted)', fontSize: 'var(--t-sm)' }}>
                                {p.tpl}
                              </span>
                            )}
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            {!p.rel ? (
                              <span style={{ color: 'var(--cs-muted)' }}>未填</span>
                            ) : p.od > 0 ? (
                              <span className="cs-badge cs-badge--danger">
                                <i className="cs-dot" />超 {p.od} 天（{p.rel.slice(5)}）
                              </span>
                            ) : (
                              <span style={{ fontWeight: 500 }}>{p.rel}</span>
                            )}
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>{p.rt}%</td>
                          <td>
                            {p.ws ? (
                              p.ws.delay > 0 ? (
                                <span className="cs-badge cs-badge--danger">
                                  <i className="cs-dot" />延 {p.ws.delay} · 缺交付件{' '}
                                  {p.ws.req_t - p.ws.req_f}
                                </span>
                              ) : (
                                <span className="cs-badge cs-badge--success">
                                  <i className="cs-dot" />正常
                                </span>
                              )
                            ) : p.st === '立项' && p.rt >= 70 ? (
                              <span className="cs-badge cs-badge--warning">
                                <i className="cs-dot" />阶段与进度偏差
                              </span>
                            ) : (
                              <span style={{ color: 'var(--cs-muted)', fontSize: 'var(--t-sm)' }}>
                                —
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    }),
                  ];
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
