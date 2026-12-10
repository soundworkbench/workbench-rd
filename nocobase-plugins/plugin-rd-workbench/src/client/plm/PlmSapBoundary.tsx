import React from 'react';
import { useMemo, useState } from 'react';
import type {
  PlmBomSummaryCard,
  PlmEcn,
  PlmSapSyncJob,
  PlmSapSyncMode,
  PlmSapSyncTargetType,
  PlmSyncHealthResponse,
  PlmSyncSourceHealth,
  PlmSystemBoundaryItem,
} from '../../shared/plm/index.js';

export interface PlmSapBoundaryProps {
  bomSummaries: PlmBomSummaryCard[];
  ecns: PlmEcn[];
  jobs: PlmSapSyncJob[];
  systemBoundaries: PlmSystemBoundaryItem[];
  syncHealth?: PlmSyncHealthResponse | null;
  latestJob: PlmSapSyncJob | null;
  runningSync: boolean;
  onRunSapSync: (
    targetType: PlmSapSyncTargetType,
    targetId: string,
    mode: PlmSapSyncMode,
  ) => Promise<void>;
}

function formatAgeLabel(src: PlmSyncSourceHealth): string {
  if (src.ageMinutes === null || src.ageMinutes === undefined) {
    return src.status === 'fresh' ? '实时' : src.detail || '已就绪';
  }
  if (src.ageMinutes < 1) return '刚刚';
  if (src.ageMinutes < 60) return `${Math.round(src.ageMinutes)}m 前`;
  const hrs = Math.round(src.ageMinutes / 60);
  if (hrs < 48) return `${hrs}h 前`;
  return `${Math.round(hrs / 24)}d 前`;
}

function getFreshnessDotClass(status: PlmSyncSourceHealth['status']): string {
  if (status === 'fresh') return 'plm-health-dot plm-health-dot--fresh';
  if (status === 'stale' || status === 'seed_only') return 'plm-health-dot plm-health-dot--warn';
  return 'plm-health-dot plm-health-dot--alert';
}

function formatTimeShort(iso: string | null): string {
  if (!iso) return '—';
  return iso.replace('T', ' ').slice(0, 16);
}

function renderJobStatusBadge(status: PlmSapSyncJob['status']) {
  if (status === 'synced') {
    return (
      <span className="cs-badge cs-badge--success">
        <i className="cs-dot" />
        已同步 SAP
      </span>
    );
  }
  if (status === 'queued') {
    return (
      <span className="cs-badge cs-badge--info">
        <i className="cs-dot" />
        已入抛转队列
      </span>
    );
  }
  if (status === 'dry_run_ok') {
    return (
      <span className="cs-badge cs-badge--success">
        <i className="cs-dot" />
        预检通过
      </span>
    );
  }
  return (
    <span className="cs-badge cs-badge--danger">
      <i className="cs-dot" />
      校验未通过
    </span>
  );
}

export function PlmSapBoundary({
  bomSummaries,
  ecns,
  jobs,
  systemBoundaries,
  syncHealth,
  latestJob,
  runningSync,
  onRunSapSync,
}: PlmSapBoundaryProps) {
  const targetOptions = useMemo(() => {
    const list: Array<{ value: string; type: PlmSapSyncTargetType; id: string; label: string }> = [];
    for (const b of bomSummaries) {
      list.push({
        value: `bom:${b.id}`,
        type: 'bom',
        id: b.id,
        label: `EBOM · ${b.productName} (${b.baseRev})`,
      });
    }
    for (const e of ecns) {
      list.push({
        value: `ecn:${e.id}`,
        type: 'ecn',
        id: e.id,
        label: `ECN · ${e.id} ${e.title}`,
      });
    }
    if (list.length === 0) {
      list.push({
        value: 'bom:DemoDevice-X1',
        type: 'bom',
        id: 'DemoDevice-X1',
        label: 'EBOM · DemoDevice-X1 声暴露计',
      });
    }
    return list;
  }, [bomSummaries, ecns]);

  const [selectedKey, setSelectedKey] = useState<string>(() => targetOptions[0]?.value ?? 'bom:DemoDevice-X1');

  const currentTarget = useMemo(() => {
    return targetOptions.find((t) => t.value === selectedKey) ?? targetOptions[0]!;
  }, [targetOptions, selectedKey]);

  const activePreviewJob = latestJob ?? jobs[0] ?? null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} data-plm-panel="sap">
      {/* Crisp 1-Row Sync Freshness Strip */}
      <div className="plm-sync-health-strip" data-plm-sync-health="true">
        {syncHealth && syncHealth.sources.length > 0 ? (
          <>
            {syncHealth.sources.map((src) => (
              <div className="plm-sync-health-item" key={src.key} title={src.detail}>
                <i className={getFreshnessDotClass(src.status)} />
                <span className="plm-sync-health-label">{src.label}</span>
                <strong className="plm-sync-health-val">{formatAgeLabel(src)}</strong>
                <span className="plm-muted">({src.recordCount.toLocaleString('zh-CN')})</span>
              </div>
            ))}
            <div className="plm-sync-health-item plm-sync-health-item--end">
              <i className="plm-health-dot plm-health-dot--fresh" />
              <span className="plm-sync-health-label">NocoBase 原生表</span>
              <strong className="plm-sync-health-val">{syncHealth.collectionCount || 17} 张</strong>
            </div>
          </>
        ) : (
          <>
            <div className="plm-sync-health-item">
              <i className="plm-health-dot plm-health-dot--fresh" />
              <span className="plm-sync-health-label">飞书项目</span>
              <strong className="plm-sync-health-val">15m 周期</strong>
            </div>
            <div className="plm-sync-health-item">
              <i className="plm-health-dot plm-health-dot--fresh" />
              <span className="plm-sync-health-label">SAP S/4HANA</span>
              <strong className="plm-sync-health-val">2h 周期</strong>
            </div>
            <div className="plm-sync-health-item">
              <i className="plm-health-dot plm-health-dot--fresh" />
              <span className="plm-sync-health-label">规划中心</span>
              <strong className="plm-sync-health-val">实时</strong>
            </div>
            <div className="plm-sync-health-item plm-sync-health-item--end">
              <i className="plm-health-dot plm-health-dot--fresh" />
              <span className="plm-sync-health-label">NocoBase 原生表</span>
              <strong className="plm-sync-health-val">17 张</strong>
            </div>
          </>
        )}
      </div>

      {/* Section 1: Interactive SAP ERP Dry-Run & Release Queue */}
      <section className="cs-sheet-panel cs-enter">
        <div className="plm-sap-section-head">
          <div className="plm-sap-section-title">SAP ERP 预检与抛转队列</div>
          <div className="plm-sap-controls">
            <select
              className="cs-select"
              id="plmSapTargetSelect"
              aria-label="选择校验或抛转对象"
              value={currentTarget.value}
              onChange={(e) => setSelectedKey(e.target.value)}
            >
              {targetOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="cs-btn cs-btn--secondary"
              id="btnPlmSapDryRun"
              data-plm-sap-action="dry_run"
              disabled={runningSync}
              onClick={() => onRunSapSync(currentTarget.type, currentTarget.id, 'dry_run')}
            >
              {runningSync ? '校验中…' : '运行预检'}
            </button>
            <button
              type="button"
              className="cs-btn cs-btn--primary"
              id="btnPlmSapQueue"
              data-plm-sap-action="queue"
              disabled={runningSync}
              onClick={() => onRunSapSync(currentTarget.type, currentTarget.id, 'queue')}
            >
              {runningSync ? '提交中…' : '加入抛转队列'}
            </button>
          </div>
        </div>

        {/* Live Validation Check Strip */}
        {activePreviewJob && (
          <div className="plm-dryrun-banner" data-plm-sap-latest-job={activePreviewJob.id}>
            <div className="plm-dryrun-top">
              <div className="plm-meta-line">
                <span>
                  最近校验：<strong>{activePreviewJob.targetLabel}</strong>
                </span>
                <span>·</span>
                <span>{activePreviewJob.message}</span>
              </div>
              {renderJobStatusBadge(activePreviewJob.status)}
            </div>
            <div className="plm-checks-row">
              {activePreviewJob.checks.map((chk) => (
                <span
                  key={chk.code}
                  className={`plm-check-pill ${
                    chk.passed
                      ? 'plm-check-pill--pass'
                      : chk.severity === 'warning'
                        ? 'plm-check-pill--warn'
                        : 'plm-check-pill--fail'
                  }`}
                  title={chk.detail}
                >
                  {chk.passed ? '✓' : '✕'} {chk.label}：{chk.detail}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="cs-table-wrap">
          <table className="cs-table" data-plm-table="sap-queue">
            <thead>
              <tr>
                <th>任务单号</th>
                <th>抛转对象</th>
                <th>模式</th>
                <th>合规校验项</th>
                <th>状态</th>
                <th>SAP 凭证 / 时间</th>
              </tr>
            </thead>
            <tbody>
              {jobs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="plm-empty">
                    暂无 SAP 校验或抛转记录
                  </td>
                </tr>
              ) : (
                jobs.map((job) => (
                  <tr key={job.id} data-plm-sap-job={job.id}>
                    <td>
                      <span className="plm-code">{job.id}</span>
                    </td>
                    <td>
                      <strong>{job.targetLabel}</strong>
                      <small>{job.message}</small>
                    </td>
                    <td className="plm-muted">
                      {job.mode === 'dry_run' ? '预检' : '正式抛转'}
                    </td>
                    <td>
                      <div className="plm-checks-row">
                        {job.checks.map((c) => (
                          <span
                            key={c.code}
                            className={`plm-check-pill ${
                              c.passed
                                ? 'plm-check-pill--pass'
                                : c.severity === 'warning'
                                  ? 'plm-check-pill--warn'
                                  : 'plm-check-pill--fail'
                            }`}
                            title={c.detail}
                          >
                            {c.passed ? '✓' : '✕'} {c.label}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td>{renderJobStatusBadge(job.status)}</td>
                    <td>
                      <span className="plm-code">{job.sapDocNo ?? '待回执'}</span>
                      <small>{formatTimeShort(job.requestedAt)}</small>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 2: Compact 4-System Boundary Architecture Grid */}
      <section className="cs-sheet-panel cs-enter" data-plm-boundaries="true">
        <div className="plm-sap-section-head">
          <div className="plm-sap-section-title">四系统单一数据源边界（飞书项目 · PLM · SAP ERP · 鼎捷 MES）</div>
        </div>

        <div className="plm-arch-grid">
          {systemBoundaries.map((sys) => (
            <div
              key={sys.key}
              className={`plm-arch-col ${sys.isCore ? 'is-core' : ''}`}
              data-plm-system={sys.key}
            >
              <div className="plm-arch-head">
                <strong>{sys.name}</strong>
                <span>{sys.domainLabel}</span>
              </div>
              <div className="plm-arch-count">
                <span>{sys.linkedMetricLabel}</span>
                <strong>{sys.linkedCount}</strong>
              </div>
              <ul className="plm-arch-list">
                {sys.responsibilities.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="plm-cad-strip">
          <div className="plm-cad-card">
            <strong>MCAD 接入：SolidWorks & UG（NX）</strong>
            <p>
              设计阶段轻量检出锁定，评审冻结时自动提取结构 EBOM 并派生受控 STEP 与工程图 PDF，避免原生大装配体在项目流中失控复制。
            </p>
          </div>
          <div className="plm-cad-card">
            <strong>ECAD 接入：Cadence & Altium Designer</strong>
            <p>
              优选元器件库（AVL）直接对齐 SAP 料号，一键校验原理图 BOM、Gerber 与替代料合规性，审批通过后统一抛转 SAP。
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
