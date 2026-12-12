import React from 'react';
import {
  IPD_TASK_PRIORITIES,
  IPD_TASK_PRIORITY_LABELS,
  IPD_TASK_TYPES,
  IPD_TASK_TYPE_LABELS,
  type IpdTaskPriority,
  type IpdTaskRecord,
  type IpdTaskType,
} from '../../shared/ipd-ops/index';
import {
  CARD_STYLE,
  INPUT_STYLE,
  IPD_OPS_TOKENS,
  PRIMARY_BTN_STYLE,
  SECONDARY_BTN_STYLE,
} from './sharedStyles';

export interface TaskInlineCreateFormProps {
  projectId?: string;
  availableProjects: Array<{ projectId: string; projectName?: string }>;
  inlineParentTask: IpdTaskRecord | null;
  inlineProjectId: string;
  inlineTitle: string;
  inlineType: IpdTaskType;
  inlinePriority: IpdTaskPriority;
  inlinePhase: string;
  inlineOwnerRole: string;
  submitting: boolean;
  onProjectIdChange: (val: string) => void;
  onTitleChange: (val: string) => void;
  onTypeChange: (val: IpdTaskType) => void;
  onPriorityChange: (val: IpdTaskPriority) => void;
  onPhaseChange: (val: string) => void;
  onOwnerRoleChange: (val: string) => void;
  onCancel: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function TaskInlineCreateForm({
  projectId,
  availableProjects,
  inlineParentTask,
  inlineProjectId,
  inlineTitle,
  inlineType,
  inlinePriority,
  inlinePhase,
  inlineOwnerRole,
  submitting,
  onProjectIdChange,
  onTitleChange,
  onTypeChange,
  onPriorityChange,
  onPhaseChange,
  onOwnerRoleChange,
  onCancel,
  onSubmit,
}: TaskInlineCreateFormProps) {
  return (
    <form
      onSubmit={onSubmit}
      data-ipd-ops-inline-create="task"
      style={{ ...CARD_STYLE, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        {inlineParentTask ? (
          <span
            data-inherited-project={inlineParentTask.projectId}
            style={{ fontSize: 12, color: IPD_OPS_TOKENS.textSecondary }}
          >
            为父任务 <strong>{inlineParentTask.taskCode}</strong> 添加子任务（继承项目：
            <strong>{inlineParentTask.projectId}</strong>）
          </span>
        ) : !projectId ? (
          availableProjects.length > 0 ? (
            <select
              aria-label="新任务所属项目"
              value={inlineProjectId}
              onChange={(e) => onProjectIdChange(e.target.value)}
              style={INPUT_STYLE}
              required
            >
              <option value="">请选择所属项目</option>
              {availableProjects.map((p) => (
                <option key={p.projectId} value={p.projectId}>
                  {p.projectName && p.projectName !== p.projectId
                    ? `${p.projectName} (${p.projectId})`
                    : p.projectId}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              aria-label="新任务所属项目"
              placeholder="输入所属项目 ID…"
              value={inlineProjectId}
              onChange={(e) => onProjectIdChange(e.target.value)}
              style={INPUT_STYLE}
              required
            />
          )
        ) : null}
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(180px, 2fr) repeat(4, minmax(110px, 1fr)) auto',
          gap: 10,
          alignItems: 'center',
        }}
      >
        <input
          type="text"
          aria-label="新任务标题"
          placeholder={
            inlineParentTask
              ? `为 ${inlineParentTask.taskCode} 添加子任务标题…`
              : '输入新研发任务标题…'
          }
          value={inlineTitle}
          onChange={(e) => onTitleChange(e.target.value)}
          style={{ ...INPUT_STYLE, width: '100%' }}
          required
        />
        <select
          aria-label="新任务类型"
          value={inlineType}
          onChange={(e) => onTypeChange(e.target.value as IpdTaskType)}
          style={INPUT_STYLE}
        >
          {IPD_TASK_TYPES.map((t) => (
            <option key={t} value={t}>
              {IPD_TASK_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
        <select
          aria-label="新任务优先级"
          value={inlinePriority}
          onChange={(e) => onPriorityChange(e.target.value as IpdTaskPriority)}
          style={INPUT_STYLE}
        >
          {IPD_TASK_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {IPD_TASK_PRIORITY_LABELS[p]}
            </option>
          ))}
        </select>
        <input
          type="text"
          aria-label="新任务阶段"
          placeholder="阶段（如 DVT）"
          value={inlinePhase}
          onChange={(e) => onPhaseChange(e.target.value)}
          style={INPUT_STYLE}
        />
        <input
          type="text"
          aria-label="负责角色"
          placeholder="负责角色"
          value={inlineOwnerRole}
          onChange={(e) => onOwnerRoleChange(e.target.value)}
          style={INPUT_STYLE}
        />
        <div style={{ display: 'flex', gap: 6 }}>
          <button type="submit" disabled={submitting} style={PRIMARY_BTN_STYLE}>
            {submitting ? '创建中…' : '创建'}
          </button>
          <button type="button" style={SECONDARY_BTN_STYLE} onClick={onCancel}>
            取消
          </button>
        </div>
      </div>
    </form>
  );
}
