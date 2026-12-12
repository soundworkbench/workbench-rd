import React from 'react';
import {
  PARAM_VALUE_SOURCE_LABELS,
  type ParamTemplateRecord,
  type ParamValueSource,
} from '../../shared/parametric-lib/index';
import {
  BORDER_SUBTLE,
  INPUT_STYLE,
  LABEL_STYLE,
  SOURCE_DOT_COLOR,
  StatusDot,
  TEXT_MUTED,
} from './parametricLibStyles';

export interface DraftFieldState {
  value: string;
  source: ParamValueSource;
  lockVersion?: number;
}

export interface ParametricFieldGridProps {
  templates: ParamTemplateRecord[];
  drafts: Record<string, DraftFieldState>;
  siPreviews: Record<string, string | null>;
  onFieldChange: (paramKey: string, value: string) => void;
}

export const ParametricFieldGrid: React.FC<ParametricFieldGridProps> = ({
  templates,
  drafts,
  siPreviews,
  onFieldChange,
}) => (
  <div
    data-testid="dynamic-template-fields"
    style={{
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
      gap: 12,
    }}
  >
    {templates.map((tpl) => {
      const draft = drafts[tpl.param_key];
      const val = draft?.value ?? '';
      const source = draft?.source;
      const siHint = siPreviews[tpl.param_key];

      return (
        <div
          key={tpl.param_key}
          data-testid={`param-field-${tpl.param_key}`}
          style={{
            border: BORDER_SUBTLE,
            borderRadius: 8,
            padding: 10,
            backgroundColor: 'var(--cs-surface)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
              marginBottom: 4,
            }}
          >
            <label
              htmlFor={`param-input-${tpl.param_key}`}
              style={{ ...LABEL_STYLE, marginBottom: 0 }}
            >
              {tpl.param_label}
              {tpl.is_required ? <span style={{ color: 'var(--cs-danger-fg)' }}> *</span> : null}
              {tpl.base_unit ? (
                <span style={{ color: TEXT_MUTED, fontWeight: 400 }}> ({tpl.base_unit})</span>
              ) : null}
            </label>
            {source && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  fontSize: 11,
                  color: TEXT_MUTED,
                }}
              >
                <StatusDot color={SOURCE_DOT_COLOR[source]} />
                {PARAM_VALUE_SOURCE_LABELS[source]}
              </span>
            )}
          </div>

          {tpl.data_type === 'enum' && tpl.enum_options_json.length > 0 ? (
            <select
              id={`param-input-${tpl.param_key}`}
              data-testid={`param-input-${tpl.param_key}`}
              style={INPUT_STYLE}
              value={val}
              onChange={(e) => onFieldChange(tpl.param_key, e.target.value)}
            >
              <option value="">请选择…</option>
              {tpl.enum_options_json.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
              {val && !tpl.enum_options_json.includes(val) ? (
                <option value={val}>{val}</option>
              ) : null}
            </select>
          ) : tpl.data_type === 'boolean' ? (
            <select
              id={`param-input-${tpl.param_key}`}
              data-testid={`param-input-${tpl.param_key}`}
              style={INPUT_STYLE}
              value={val}
              onChange={(e) => onFieldChange(tpl.param_key, e.target.value)}
            >
              <option value="">未指定</option>
              <option value="true">是</option>
              <option value="false">否</option>
            </select>
          ) : (
            <input
              id={`param-input-${tpl.param_key}`}
              data-testid={`param-input-${tpl.param_key}`}
              style={INPUT_STYLE}
              value={val}
              onChange={(e) => onFieldChange(tpl.param_key, e.target.value)}
              placeholder={
                tpl.display_units_json.length > 0
                  ? `支持单位: ${tpl.display_units_json.join(' / ')}`
                  : `输入${tpl.param_label}`
              }
            />
          )}

          {tpl.data_type === 'number_si' && siHint && (
            <div
              data-testid={`si-preview-${tpl.param_key}`}
              style={{
                fontSize: 11,
                marginTop: 4,
                color: siHint.includes('无法识别') ? 'var(--cs-danger-fg)' : TEXT_MUTED,
              }}
            >
              SI 基准值：{siHint}
            </div>
          )}
        </div>
      );
    })}
  </div>
);
