import type { AntdThemeDefinition } from './types.js';

export const WORKBENCH_FONT_FAMILY =
  "'PingFang SC', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', 'Microsoft YaHei', sans-serif";

export const WORKBENCH_CODE_FONT_FAMILY =
  "'SFMono-Regular', ui-monospace, Menlo, Monaco, Consolas, 'Liberation Mono', monospace";

/**
 * SoundWorkbench 2.0 Light — Clean industrial-precision Ant Design v5 theme for NocoBase 2.2.57.
 */
export const WORKBENCH_LIGHT_THEME: AntdThemeDefinition = {
  name: 'SoundWorkbench 2.0 Light',
  mode: 'light',
  algorithm: 'defaultAlgorithm',
  optional: true,
  isBuiltIn: false,
  config: {
    name: 'SoundWorkbench 2.0 Light',
    algorithm: 'defaultAlgorithm',
    token: {
      colorPrimary: '#170057',
      colorInfo: '#170057',
      colorSuccess: '#15803d',
      colorWarning: '#b45309',
      colorError: '#dc2626',
      colorBgLayout: '#f9f9f9',
      colorBgContainer: '#ffffff',
      colorBgElevated: '#ffffff',
      colorText: '#111827',
      colorTextSecondary: '#4b5563',
      colorTextTertiary: '#6b7280',
      colorBorder: '#d1d5db',
      colorBorderSecondary: '#e5e7eb',
      borderRadius: 4,
      borderRadiusSM: 4,
      borderRadiusLG: 6,
      fontFamily: WORKBENCH_FONT_FAMILY,
      fontFamilyCode: WORKBENCH_CODE_FONT_FAMILY,
      fontSize: 13,
      controlHeight: 32,
      wireframe: false,
      colorBgHeader: '#170057',
      colorBgHeaderMenuHover: 'rgba(255, 255, 255, 0.12)',
      colorBgHeaderMenuActive: 'rgba(255, 255, 255, 0.2)',
      colorTextHeaderMenu: 'rgba(255, 255, 255, 0.86)',
      colorTextHeaderMenuHover: '#ffffff',
      colorTextHeaderMenuActive: '#ffffff',
    },
    components: {
      Layout: {
        headerBg: '#170057',
        siderBg: '#ffffff',
        bodyBg: '#f9f9f9',
      },
      Card: {
        borderRadiusLG: 6,
        paddingLG: 16,
      },
      Table: {
        headerBg: '#f8fafc',
        headerColor: '#374151',
        borderColor: '#e5e7eb',
        rowHoverBg: '#f5f3ff',
      },
      Tabs: {
        inkBarColor: '#170057',
        itemActiveColor: '#170057',
        itemSelectedColor: '#170057',
      },
    },
  },
};

/**
 * SoundWorkbench 2.0 Dark — High-contrast dark Ant Design v5 theme for NocoBase 2.2.57.
 */
export const WORKBENCH_DARK_THEME: AntdThemeDefinition = {
  name: 'SoundWorkbench 2.0 Dark',
  mode: 'dark',
  algorithm: 'darkAlgorithm',
  optional: true,
  isBuiltIn: false,
  config: {
    name: 'SoundWorkbench 2.0 Dark',
    algorithm: 'darkAlgorithm',
    token: {
      colorPrimary: '#c4b5fd',
      colorInfo: '#a78bfa',
      colorSuccess: '#4ade80',
      colorWarning: '#fbbf24',
      colorError: '#f87171',
      colorBgLayout: '#111216',
      colorBgContainer: '#181a20',
      colorBgElevated: '#1f222a',
      colorText: '#f3f4f6',
      colorTextSecondary: '#9ca3af',
      colorTextTertiary: '#6b7280',
      colorBorder: '#2d313d',
      colorBorderSecondary: '#232630',
      borderRadius: 4,
      borderRadiusSM: 4,
      borderRadiusLG: 6,
      fontFamily: WORKBENCH_FONT_FAMILY,
      fontFamilyCode: WORKBENCH_CODE_FONT_FAMILY,
      fontSize: 13,
      controlHeight: 32,
      wireframe: false,
      colorBgHeader: '#141126',
      colorBgHeaderMenuHover: 'rgba(196, 181, 253, 0.14)',
      colorBgHeaderMenuActive: 'rgba(196, 181, 253, 0.24)',
      colorTextHeaderMenu: 'rgba(243, 244, 246, 0.82)',
      colorTextHeaderMenuHover: '#ffffff',
      colorTextHeaderMenuActive: '#ffffff',
    },
    components: {
      Layout: {
        headerBg: '#141126',
        siderBg: '#181a20',
        bodyBg: '#111216',
      },
      Card: {
        borderRadiusLG: 6,
        paddingLG: 16,
      },
      Table: {
        headerBg: '#1d2028',
        headerColor: '#d1d5db',
        borderColor: '#232630',
        rowHoverBg: 'rgba(196, 181, 253, 0.08)',
      },
      Tabs: {
        inkBarColor: '#c4b5fd',
        itemActiveColor: '#c4b5fd',
        itemSelectedColor: '#c4b5fd',
      },
    },
  },
};

export const WORKBENCH_THEMES: readonly AntdThemeDefinition[] = [
  WORKBENCH_LIGHT_THEME,
  WORKBENCH_DARK_THEME,
] as const;

export function buildThemeCreatePayload(theme: AntdThemeDefinition): Record<string, unknown> {
  return {
    config: theme.config,
    optional: theme.optional,
    isBuiltIn: theme.isBuiltIn,
  };
}
