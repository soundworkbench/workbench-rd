import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  approvePlmAvlQual,
  fetchPlmCerts,
  fetchPlmQualityIssues,
  fetchPlmRequirements,
  PlmApiError,
  updatePlmRequirement,
} from '../plmApi.js';
import type {
  PlmComplianceCert,
  PlmEcr,
  PlmQualityIssue,
  PlmQualitySeverity,
  PlmQualityStatus,
  PlmRequirementRecord,
  PlmRequirementRecordType,
  PlmRequirementTestResult,
} from '../../../shared/plm/index.js';
import type { PlmDrawerPayload } from '../PlmDetailContent.js';
import {
  QUALITY_SUBTABS,
  TEST_RESULT_LABELS,
  type PlmQualitySubTab,
} from './qualityShared.js';
import {
  PlmCertFormDrawer,
  PlmQualityCreateDrawer,
  PlmQualityDetailDrawer,
  PlmRequirementFormDrawer,
} from './QualityFormDrawers.js';
import { QualityIssuesTab } from './QualityIssuesTab.js';
import { RtmTab } from './RtmTab.js';
import { CertsAvlTab, type AvlGovernancePromptState } from './CertsAvlTab.js';

export type { PlmQualitySubTab };

export interface PlmQualityComplianceViewProps {
  subTab: PlmQualitySubTab;
  defaultMaterial: string;
  searchQuery: string;
  onChangeSubTab: (next: PlmQualitySubTab) => void;
  onOpenDrawer: (payload: PlmDrawerPayload | null) => void;
  onEcrCreatedFromQuality?: (ecr: PlmEcr) => void;
  onJumpToEcr?: (ecrNo: string) => void;
  onToast?: (msg: string) => void;
}

export function PlmQualityComplianceView({
  subTab,
  defaultMaterial,
  searchQuery,
  onChangeSubTab,
  onOpenDrawer,
  onEcrCreatedFromQuality,
  onJumpToEcr,
  onToast,
}: PlmQualityComplianceViewProps) {
  const [issues, setIssues] = useState<PlmQualityIssue[]>([]);
  const [openCount, setOpenCount] = useState(0);
  const [criticalOpenCount, setCriticalOpenCount] = useState(0);
  const [sevFilter, setSevFilter] = useState<'ALL' | PlmQualitySeverity>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | PlmQualityStatus>('ALL');

  const [rtmItems, setRtmItems] = useState<PlmRequirementRecord[]>([]);
  const [rtmStats, setRtmStats] = useState({
    passCount: 0,
    failCount: 0,
    pendingCount: 0,
    passRate: 0,
  });
  const [avlItems, setAvlItems] = useState<PlmRequirementRecord[]>([]);

  const [certs, setCerts] = useState<PlmComplianceCert[]>([]);
  const [certStatusFilter, setCertStatusFilter] = useState<
    'ALL' | 'expiring_soon' | 'expired' | 'valid'
  >('ALL');
  const [certStats, setCertStats] = useState({ expiringSoonCount: 0, expiredCount: 0 });

  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [avlGovernancePrompt, setAvlGovernancePrompt] = useState<AvlGovernancePromptState | null>(
    null,
  );
  const [avlEcnNo, setAvlEcnNo] = useState('');
  const [avlOverrideReason, setAvlOverrideReason] = useState('');

  const subPillRef = useRef<HTMLDivElement | null>(null);
  const [subThumb, setSubThumb] = useState({ left: 0, width: 0, ready: false });

  useLayoutEffect(() => {
    const sync = () => {
      const box = subPillRef.current;
      if (!box) return;
      const active = box.querySelector<HTMLElement>('.cs-tab-pill[data-state="active"]');
      if (!active) return;
      setSubThumb({ left: active.offsetLeft, width: active.offsetWidth, ready: true });
    };
    sync();
    const raf = requestAnimationFrame(sync);
    window.addEventListener('resize', sync);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', sync);
    };
  }, [subTab, criticalOpenCount, certStats.expiringSoonCount, certStats.expiredCount]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [qRes, rtmRes, avlRes, cRes] = await Promise.all([
        fetchPlmQualityIssues(),
        fetchPlmRequirements({ recordType: 'rtm' }),
        fetchPlmRequirements({ recordType: 'avl_qual' }),
        fetchPlmCerts(),
      ]);
      setIssues(qRes.items ?? []);
      setOpenCount(qRes.openCount ?? 0);
      setCriticalOpenCount(qRes.criticalOpenCount ?? 0);

      setRtmItems(rtmRes.items ?? []);
      setRtmStats({
        passCount: rtmRes.passCount ?? 0,
        failCount: rtmRes.failCount ?? 0,
        pendingCount: rtmRes.pendingCount ?? 0,
        passRate: rtmRes.passRate ?? 0,
      });

      setAvlItems(avlRes.items ?? []);
      setCerts(cRes.items ?? []);
      setCertStats({
        expiringSoonCount: cRes.expiringSoonCount ?? 0,
        expiredCount: cRes.expiredCount ?? 0,
      });
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : '加载质量与合规数据失败');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const query = searchQuery.trim().toLowerCase();

  const filteredIssues = useMemo(
    () =>
      issues.filter((it) => {
        if (sevFilter !== 'ALL' && it.severity !== sevFilter) return false;
        if (statusFilter !== 'ALL' && it.status !== statusFilter) return false;
        if (query) {
          const hay =
            `${it.issueNo} ${it.title} ${it.material} ${it.ownerName} ${it.linkedEcrNo ?? ''}`.toLowerCase();
          if (!hay.includes(query)) return false;
        }
        return true;
      }),
    [issues, sevFilter, statusFilter, query],
  );

  const filteredRtm = useMemo(() => {
    if (!query) return rtmItems;
    return rtmItems.filter((r) =>
      `${r.reqNo} ${r.title} ${r.material} ${r.specTarget} ${r.designRef} ${r.testCaseRef}`
        .toLowerCase()
        .includes(query),
    );
  }, [rtmItems, query]);

  const filteredCerts = useMemo(
    () =>
      certs.filter((c) => {
        if (certStatusFilter !== 'ALL' && c.status !== certStatusFilter) return false;
        if (query) {
          const hay =
            `${c.certNo} ${c.certType} ${c.material} ${c.productName} ${c.authority}`.toLowerCase();
          if (!hay.includes(query)) return false;
        }
        return true;
      }),
    [certs, certStatusFilter, query],
  );

  const filteredAvl = useMemo(() => {
    if (!query) return avlItems;
    return avlItems.filter((r) =>
      `${r.reqNo} ${r.material} ${r.title} ${r.supplierName} ${r.mpn}`
        .toLowerCase()
        .includes(query),
    );
  }, [avlItems, query]);

  const openQualityDetail = (issue: PlmQualityIssue) => {
    onOpenDrawer({
      swapKey: `plm-quality:${issue.issueNo}`,
      title: issue.issueNo,
      subtitle: issue.title,
      body: (
        <PlmQualityDetailDrawer
          issue={issue}
          onUpdated={(updated) => {
            setIssues((prev) => prev.map((x) => (x.issueNo === updated.issueNo ? updated : x)));
            void loadAll();
          }}
          onConvertedEcr={(updated, ecr) => {
            setIssues((prev) => prev.map((x) => (x.issueNo === updated.issueNo ? updated : x)));
            onEcrCreatedFromQuality?.(ecr);
            openQualityDetail(updated);
          }}
          onJumpToEcr={(ecrNo) => {
            onOpenDrawer(null);
            onJumpToEcr?.(ecrNo);
          }}
          onToast={onToast}
        />
      ),
      footer: null,
    });
  };

  const openNewQualityDrawer = () => {
    onOpenDrawer({
      swapKey: 'plm-quality-create',
      title: '登记 DVT 质量缺陷',
      subtitle: '支持 8D 根因追踪与一键转工程变更 ECR',
      body: (
        <PlmQualityCreateDrawer
          defaultMaterial={defaultMaterial}
          onCreated={(created) => {
            setIssues((prev) => [created, ...prev]);
            void loadAll();
            onOpenDrawer(null);
          }}
          onCancel={() => onOpenDrawer(null)}
          onToast={onToast}
        />
      ),
      footer: null,
    });
  };

  const openCertDrawer = (existing?: PlmComplianceCert | null) => {
    onOpenDrawer({
      swapKey: existing ? `plm-cert:${existing.certNo}` : 'plm-cert-create',
      title: existing ? existing.certNo : '登记合规认证证书',
      subtitle: existing
        ? `${existing.certType} · ${existing.productName}`
        : 'Ex 防爆 / CE / FCC / 计量 / EMC / RoHS',
      body: (
        <PlmCertFormDrawer
          existing={existing}
          defaultMaterial={defaultMaterial}
          onSaved={(saved, isNew) => {
            setCerts((prev) =>
              isNew ? [saved, ...prev] : prev.map((c) => (c.certNo === saved.certNo ? saved : c)),
            );
            void loadAll();
            onOpenDrawer(null);
          }}
          onCancel={() => onOpenDrawer(null)}
          onToast={onToast}
        />
      ),
      footer: null,
    });
  };

  const openReqDrawer = (
    recordType: PlmRequirementRecordType,
    existing?: PlmRequirementRecord | null,
  ) => {
    onOpenDrawer({
      swapKey: existing ? `plm-req:${existing.reqNo}` : `plm-req-create:${recordType}`,
      title: existing
        ? existing.reqNo
        : recordType === 'avl_qual'
          ? '登记二供 AVL 认证'
          : '新增需求追踪条目（RTM）',
      subtitle: existing
        ? existing.title
        : recordType === 'avl_qual'
          ? '验证通过后可一键批准入库物料 AVL'
          : '需求规格 → 设计交付 → 测试验证',
      body: (
        <PlmRequirementFormDrawer
          recordType={recordType}
          existing={existing}
          defaultMaterial={defaultMaterial}
          onSaved={() => {
            void loadAll();
            onOpenDrawer(null);
          }}
          onCancel={() => onOpenDrawer(null)}
          onToast={onToast}
        />
      ),
      footer: null,
    });
  };

  const handleQuickRtmResult = async (
    rec: PlmRequirementRecord,
    nextResult: PlmRequirementTestResult,
  ) => {
    setBusyKey(rec.reqNo);
    try {
      await updatePlmRequirement({ reqNo: rec.reqNo, testResult: nextResult });
      await loadAll();
      onToast?.(`${rec.reqNo} 验证状态已更新为「${TEST_RESULT_LABELS[nextResult]}」`);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : '更新状态失败');
    } finally {
      setBusyKey(null);
    }
  };

  const handleApproveAvl = async (
    rec: PlmRequirementRecord,
    opts?: { ecnNo?: string; overrideReason?: string },
  ) => {
    setBusyKey(rec.reqNo);
    try {
      const res = await approvePlmAvlQual({
        reqNo: rec.reqNo,
        role: '备',
        ecnNo: opts?.ecnNo?.trim() || undefined,
        overrideReason: opts?.overrideReason?.trim() || undefined,
      });
      setAvlGovernancePrompt(null);
      setAvlEcnNo('');
      setAvlOverrideReason('');
      await loadAll();
      onToast?.(`已批准 ${rec.supplierName} 入库 ${res.record.material} 的正式 AVL 列表`);
    } catch (err) {
      if (
        err instanceof PlmApiError &&
        ((err.status === 403 && err.code === 'SOD_VIOLATION') ||
          (err.status === 409 && err.code === 'LIFECYCLE_LOCKED'))
      ) {
        setAvlGovernancePrompt({
          rec,
          code: err.code as 'SOD_VIOLATION' | 'LIFECYCLE_LOCKED',
          message: err.message,
        });
      } else {
        onToast?.(err instanceof Error ? err.message : '批准入库 AVL 失败');
      }
    } finally {
      setBusyKey(null);
    }
  };

  const certAlertTotal = certStats.expiringSoonCount + certStats.expiredCount;

  return (
    <section className="cs-sheet-panel cs-enter" data-plm-panel="quality">
      {/* 3-Way Sub-Pill */}
      <div className="plm-bar plm-bar--subhead">
        <div className="plm-bar-left">
          <div className="cs-tabs-pill" ref={subPillRef} data-plm-quality-subtab="true">
            {subThumb.ready && (
              <i
                className="cs-tab-pill-thumb"
                aria-hidden="true"
                style={{
                  width: `${subThumb.width}px`,
                  transform: `translate3d(${subThumb.left}px, 0, 0)`,
                }}
              />
            )}
            {QUALITY_SUBTABS.map((t) => (
              <button
                key={t.key}
                type="button"
                className="cs-tab-pill"
                data-plm-subtab={t.key}
                data-state={subTab === t.key ? 'active' : 'inactive'}
                onClick={() => onChangeSubTab(t.key)}
              >
                {t.label}
                {t.key === 'quality' && criticalOpenCount > 0 && (
                  <span className="plm-facet-cnt plm-facet-cnt--danger">{criticalOpenCount}</span>
                )}
                {t.key === 'certs' && certAlertTotal > 0 && (
                  <span className="plm-facet-cnt plm-facet-cnt--warn">{certAlertTotal}</span>
                )}
              </button>
            ))}
          </div>
        </div>
      </div>

      {subTab === 'quality' && (
        <QualityIssuesTab
          loading={loading}
          filteredIssues={filteredIssues}
          openCount={openCount}
          criticalOpenCount={criticalOpenCount}
          sevFilter={sevFilter}
          statusFilter={statusFilter}
          onSevFilterChange={setSevFilter}
          onStatusFilterChange={setStatusFilter}
          onOpenNewQuality={openNewQualityDrawer}
          onOpenQualityDetail={openQualityDetail}
        />
      )}

      {subTab === 'rtm' && (
        <RtmTab
          loading={loading}
          filteredRtm={filteredRtm}
          rtmStats={rtmStats}
          busyKey={busyKey}
          onOpenCreateRtm={() => openReqDrawer('rtm', null)}
          onOpenEditRtm={(r) => openReqDrawer('rtm', r)}
          onQuickResultChange={(r, nextResult) => void handleQuickRtmResult(r, nextResult)}
        />
      )}

      {subTab === 'certs' && (
        <CertsAvlTab
          filteredCerts={filteredCerts}
          filteredAvl={filteredAvl}
          certStatusFilter={certStatusFilter}
          certStats={certStats}
          certAlertTotal={certAlertTotal}
          busyKey={busyKey}
          avlGovernancePrompt={avlGovernancePrompt}
          avlEcnNo={avlEcnNo}
          avlOverrideReason={avlOverrideReason}
          onCertStatusFilterChange={setCertStatusFilter}
          onOpenCertDrawer={openCertDrawer}
          onOpenAvlDrawer={(r) => openReqDrawer('avl_qual', r)}
          onAvlEcnNoChange={setAvlEcnNo}
          onAvlOverrideReasonChange={setAvlOverrideReason}
          onApproveAvl={(r, opts) => void handleApproveAvl(r, opts)}
          onCancelAvlPrompt={() => {
            setAvlGovernancePrompt(null);
            setAvlEcnNo('');
            setAvlOverrideReason('');
          }}
        />
      )}
    </section>
  );
}
