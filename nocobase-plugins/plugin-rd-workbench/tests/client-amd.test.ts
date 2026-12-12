import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import * as React from 'react';
import { describe, expect, it } from 'vitest';

const PLUGIN_ROOT = path.resolve(__dirname, '..');
const CLIENT_BUNDLE_PATH = path.join(PLUGIN_ROOT, 'dist/client/index.js');
const EXTERNAL_VERSION_PATH = path.join(PLUGIN_ROOT, 'dist/externalVersion.js');
const OCCT_JS_ASSET_PATH = path.join(PLUGIN_ROOT, 'dist/client/assets/occt-import-js.js');
const OCCT_WASM_ASSET_PATH = path.join(PLUGIN_ROOT, 'dist/client/assets/occt-import-js.wasm');
const SAMPLE_STEP_PATH = path.join(PLUGIN_ROOT, 'dist/server/data/sample-demo-x1.step');
const SAMPLE_DEMODAQ_STEP_PATH = path.join(PLUGIN_ROOT, 'dist/server/data/sample-demo-daq.step');
const SAMPLE_DEMO_A1_STEP_PATH = path.join(PLUGIN_ROOT, 'dist/server/data/sample-demo-a1.step');
const PACKAGE_JSON_PATH = path.join(PLUGIN_ROOT, 'package.json');

describe('@soundworkbench/plugin-rd-workbench Client UMD + Named AMD Bundle', () => {
  it('exposes exact dist/externalVersion.js matching NocoBase 2.2.57 container', () => {
    const extVer = require(EXTERNAL_VERSION_PATH);
    expect(extVer).toEqual({
      react: '18.2.0',
      'react-dom': '18.2.0',
      antd: '5.24.2',
      '@nocobase/client': '2.2.57',
    });
  });

  it('loads via real AMD define(id, deps, factory) with zero bundled React and registers routes/blocks', async () => {
    const bundleCode = readFileSync(CLIENT_BUNDLE_PATH, 'utf8');

    // Confirm ZERO bundled React runtime internals or unregistered react/jsx-runtime
    expect(bundleCode).not.toContain('REACT_ELEMENT_TYPE');
    expect(bundleCode).not.toContain('SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED');
    expect(bundleCode).not.toContain('react/jsx-runtime');

    // Confirm CSS scoping under .cry-rd-root (no global html, body or :root leaks)
    expect(bundleCode).toContain('.cry-rd-root');
    expect(bundleCode).toContain('swb-rd-workbench-styles');

    let capturedId: string | null = null;
    let capturedDeps: string[] | null = null;
    let exportedModule: any = null;

    class MockNocoBaseClientPlugin {
      app: any;
      options: any;
      constructor(options: any, app: any) {
        this.options = options;
        this.app = app;
      }
    }

    const mockDeps: Record<string, any> = {
      react: React,
      'react-dom': {
        createPortal: (n: any) => n,
      },
      antd: {
        Button: () => null,
        Tooltip: () => null,
      },
      '@nocobase/client': {
        Plugin: MockNocoBaseClientPlugin,
        useAPIClient: () => ({ request: async () => ({ data: {} }) }),
      },
    };

    const defineStub = Object.assign(
      (id: string, deps: string[], factory: (...args: any[]) => any) => {
        capturedId = id;
        capturedDeps = deps;
        const resolved = deps.map((depId) => {
          if (!(depId in mockDeps)) {
            throw new Error(`Unexpected external dependency requested by AMD bundle: ${depId}`);
          }
          return mockDeps[depId];
        });
        exportedModule = factory(...resolved);
      },
      { amd: true },
    );

    const sandbox: Record<string, any> = {
      define: defineStub,
      self: {},
      window: {},
      console,
    };
    vm.runInNewContext(bundleCode, sandbox, { filename: 'dist/client/index.js' });

    expect(capturedId).toBe('@soundworkbench/plugin-rd-workbench');
    expect(capturedDeps).toEqual(['react', 'react-dom', 'antd', '@nocobase/client']);
    expect(exportedModule).toBeTruthy();

    const PluginClass = exportedModule.default ?? exportedModule;
    expect(typeof PluginClass).toBe('function');

    const routes: Array<{ name: string; path: string }> = [];
    const components: Record<string, any> = {};
    const initializerGroups: Array<{ name: string; item: any }> = [];
    const pinnedPlugins: any[] = [];
    const settingsPages: Array<{ name: string; options: any }> = [];

    const mockApp = {
      router: {
        add(name: string, route: any) {
          routes.push({ name, path: route.path });
        },
      },
      addComponents(map: Record<string, any>) {
        Object.assign(components, map);
      },
      schemaInitializerManager: {
        get(name: string) {
          if (name === 'page:addBlock') {
            return {
              add(groupName: string, item: any) {
                initializerGroups.push({ name: groupName, item });
              },
            };
          }
          return undefined;
        },
      },
      addPinnedPlugin(item: any) {
        pinnedPlugins.push(item);
      },
      pluginSettingsManager: {
        add(name: string, options: any) {
          settingsPages.push({ name, options });
        },
      },
    };

    const pluginInstance = new PluginClass({}, mockApp);
    await pluginInstance.load();

    expect(routes).toEqual([
      { name: 'rd-workbench', path: '/rd-workbench' },
      { name: 'rd-workbench-tab', path: '/rd-workbench/:tab' },
    ]);
    expect(Object.keys(components).sort()).toEqual([
      'RdCreateProjectWizard', 'RdTrGatePanel', 'RdEditableNodeDrawer', 'RdIntelIntakePanel',
      'RdDualSourceSelectorPanel', 'RdPartDetailPage', 'RdInsightRecommendationsPanel', 'RdGtmHubView',
      'RdBomRollupPanel',
      'RdBomSubstitutePanel',
      'RdCapacityBaselinePanel',
      'RdEscalationCenterPanel',
      'RdCommercialLoopPanel',
      'RdDraftEbomEditorView',
      'RdDrawingDiffWorkbench',
      'RdEcnImpactPanel',
      'RdTasksWbsView',
      'RdCommandPaletteModal',
      'RdWorkboxView',
      'RdParametricSearchPanel',
      'RdDfmeaSection',
      'RdFirmwareBomPanel',
      'RdDocRmaPilotPanel',
      'RdDrawingPackagesView',
      'RdPartEngineeringEditor',
      'RdLabMetricsSection',
      'RdTimesheetView',
      'RdFlowBlock',
      'RdCbbTrlScorePanel',
      'RdQualityBulkImportModal',
      'RdPlanningBlock',
      'RdPlmBlock',
      'RdRoadmapBlock',
      'RdWorkbenchBlock',
    ].sort());
    for (const component of Object.values(components)) expect(component).toBeDefined();
    expect(initializerGroups.length).toBe(1);
    expect(initializerGroups[0]!.item.children.length).toBe(5);
    expect(pinnedPlugins.length).toBe(1);
    expect(settingsPages.length).toBe(1);
  });

  it('excludes native assets while checking pinned test dependencies, all 3 generated STEP samples, package version, and zero external CDN URLs', () => {
    const pkgJson = JSON.parse(readFileSync(PACKAGE_JSON_PATH, 'utf8'));
    expect(pkgJson.version).toBe('2.2.60');

    expect(existsSync(OCCT_JS_ASSET_PATH)).toBe(false);
    expect(existsSync(OCCT_WASM_ASSET_PATH)).toBe(false);
    expect(statSync(path.join(PLUGIN_ROOT, 'node_modules/occt-import-js/dist/occt-import-js.js')).size).toBeGreaterThan(20_000);
    expect(statSync(path.join(PLUGIN_ROOT, 'node_modules/occt-import-js/dist/occt-import-js.wasm')).size).toBeGreaterThan(1_000_000);

    expect(existsSync(SAMPLE_STEP_PATH)).toBe(true);
    const stepText = readFileSync(SAMPLE_STEP_PATH, 'utf8');
    expect(stepText).toContain('ISO-10303-21;');
    expect(stepText).toContain('Block_x1_0');
    expect(stepText).toContain('Block_x1_1');

    expect(existsSync(SAMPLE_DEMODAQ_STEP_PATH)).toBe(true);
    const demoDaqText = readFileSync(SAMPLE_DEMODAQ_STEP_PATH, 'utf8');
    expect(demoDaqText).toContain('ISO-10303-21;');
    expect(demoDaqText).toContain('Block_daq_0');
    expect(demoDaqText).toContain('Block_daq_1');
    expect(demoDaqText).toContain('Block_daq_2');

    expect(existsSync(SAMPLE_DEMO_A1_STEP_PATH)).toBe(true);
    const demoA1Text = readFileSync(SAMPLE_DEMO_A1_STEP_PATH, 'utf8');
    expect(demoA1Text).toContain('ISO-10303-21;');
    expect(demoA1Text).toContain('Block_a1_0');
    expect(demoA1Text).toContain('Block_a1_1');
    expect(demoA1Text).toContain('Block_a1_2');

    const bundleCode = readFileSync(CLIENT_BUNDLE_PATH, 'utf8');
    expect(bundleCode).toContain('/static/plugins/@soundworkbench/plugin-rd-workbench/dist/client/assets/');
    expect(bundleCode).toContain('plm-drawer-3d-card');
    expect(bundleCode).toContain('plm-drawer-3d-empty');
    expect(bundleCode).toContain('ipd-cell-toggle-btn');
    expect(bundleCode).not.toContain('data-plm-schematic');
    expect(bundleCode).not.toContain('cdn.jsdelivr.net');
    expect(bundleCode).not.toContain('unpkg.com');
  });
});
