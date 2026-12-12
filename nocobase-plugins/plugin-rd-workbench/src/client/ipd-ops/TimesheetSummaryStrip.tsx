import React from 'react';
import type {
  IpdTimesheetListResponse,
  IpdTimesheetSummaryResponse,
} from '../../shared/ipd-ops/index';
import { CARD_STYLE, IPD_OPS_TOKENS, NEUTRAL_BORDER, StatMetric } from './sharedStyles';

export interface TimesheetSummaryStripProps {
  period: 'week' | 'month';
  summaryData: IpdTimesheetSummaryResponse | null;
  listData: IpdTimesheetListResponse | null;
}

export function TimesheetSummaryStrip({
  period,
  summaryData,
  listData,
}: TimesheetSummaryStripProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <StatMetric
          label={period === 'week' ? '本周总计工时' : '本月总计工时'}
          value={`${summaryData?.totalHours ?? listData?.totalHours ?? 0} h`}
          tone="info"
        />
        <StatMetric
          label="实际研发工时"
          value={`${summaryData?.workHours ?? listData?.workHours ?? 0} h`}
        />
        <StatMetric
          label="出差在途时长"
          value={`${summaryData?.transitHours ?? listData?.transitHours ?? 0} h`}
        />
        <StatMetric
          label="驻场补贴申报人天"
          value={`${summaryData?.onsiteEligibleDays ?? listData?.onsiteEligibleCount ?? 0} 天`}
          tone="success"
        />
      </div>

      {summaryData && summaryData.byProject.length > 0 ? (
        <div
          data-timesheet-project-strip="true"
          style={{
            ...CARD_STYLE,
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <span style={{ fontSize: 12, color: IPD_OPS_TOKENS.textSecondary, fontWeight: 500 }}>
            项目归集（{summaryData.startDate} ~ {summaryData.endDate}）
          </span>
          {summaryData.byProject.map((proj) => (
            <span
              key={proj.projectId}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '3px 9px',
                border: NEUTRAL_BORDER,
                borderRadius: 999,
                fontSize: 12,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              <span>{proj.projectName}</span>
              <strong>{proj.totalHours}h</strong>
              {proj.allowanceEligibleDays > 0 ? (
                <span style={{ color: IPD_OPS_TOKENS.success }}>
                  · 补贴 {proj.allowanceEligibleDays} 天
                </span>
              ) : null}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
