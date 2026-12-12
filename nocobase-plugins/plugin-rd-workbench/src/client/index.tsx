import { CreateProjectWizard, TrGatePanel, EditableNodeDrawer } from './ipd';
import { IntelIntakePanel } from './intel-intake';
import { DualSourceSelectorPanel, PartDetailPage } from './part-selector';
import { InsightRecommendationsPanel } from './insight-actions';
import { GtmHubView } from './gtm';
import { BomRollupPanel } from './bom-rollup';
import { BomSubstitutePanel } from './bom-substitute';
import { CapacityBaselinePanel } from './capacity-baseline';
import { EscalationCenterPanel } from './collab-ops';
import { CommercialLoopPanel } from './commercial-loop';
import { DraftEbomEditorView } from './draft-ebom';
import { DrawingDiffWorkbench } from './drawing-diff';
import { EcnImpactPanel } from './ecn-impact';
import { TasksWbsView } from './ipd-ops';
import { CommandPaletteModal } from './power-ux';
import { WorkboxView } from './workbox';
import { ParametricSearchPanel } from './parametric-lib';
import { DfmeaSection } from './dfmea-lab';
import { FirmwareBomPanel } from './firmware-bom';
import { DocRmaPilotPanel } from './doc-rma-pilot';
import { DrawingPackagesView } from './drawing-pkg';
import { PartEngineeringEditor } from './part-master';
import { LabMetricsSection } from './dfmea-lab';
import { TimesheetView } from './ipd-ops';
import { CbbTrlScorePanel } from './cbb-trl-score';
import { QualityBulkImportModal } from './wave2-ops';
import React from 'react';
import { Plugin } from '@nocobase/client';
import { Button, Tooltip } from 'antd';
import { Layers } from 'lucide-react';
import {
  RdFlowBlock,
  RdPlanningBlock,
  RdPlmBlock,
  RdRoadmapBlock,
  RdWorkbenchBlock,
} from './components/Blocks';
import { RdWorkbenchApp } from './components/RdWorkbenchApp';

function WorkbenchPinnedShortcut() {
  return (
    <Tooltip title="打开SoundWorkbench 研发工作台（IPD + PLM）">
      <Button
        type="text"
        size="small"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          color: 'inherit',
        }}
        onClick={() => {
          if (typeof window !== 'undefined') {
            window.location.href = '/rd-workbench';
          }
        }}
      >
        <Layers size={15} strokeWidth={1.75} />
        <span>研发工作台</span>
      </Button>
    </Tooltip>
  );
}

function WorkbenchPluginSettingsPage() {
  return (
    <div style={{ padding: 24, maxWidth: 720 }}>
      <h2 style={{ marginTop: 0, color: '#170057' }}>SoundWorkbench 研发工作台（IPD + PLM）</h2>
      <p style={{ color: '#475569', lineHeight: 1.6 }}>
        本插件已注册 8 张原生 NocoBase 数据表（<code>rd_projects</code>、
        <code>rd_workflow_nodes</code>、<code>rd_refresh_requests</code>、
        <code>rd_plm_parts</code>、<code>rd_plm_bom_rows</code>、<code>rd_plm_ecns</code>、
        <code>rd_plm_cad_files</code>、<code>rd_plm_sap_jobs</code>）及全量{' '}
        <code>/api/rdWorkbench:*</code> 业务接口，可直接用于 NocoBase 原生表格、看板、工作流与 MCP。
      </p>
      <Button
        type="primary"
        style={{ background: '#170057', borderColor: '#170057' }}
        onClick={() => {
          if (typeof window !== 'undefined') {
            window.location.href = '/rd-workbench';
          }
        }}
      >
        进入SoundWorkbench 研发工作台 →
      </Button>
    </div>
  );
}

function createBlockSchema(componentName: string, title: string): Record<string, unknown> {
  return {
    type: 'void',
    'x-decorator': 'CardItem',
    'x-decorator-props': { title },
    'x-component': componentName,
  };
}

export class PluginRdWorkbenchClient extends Plugin {
  async afterAdd(): Promise<void> {}

  async beforeLoad(): Promise<void> {}

  async load(): Promise<void> {
    // 1. Register dedicated /rd-workbench and /rd-workbench/:tab routes
    if (this.app?.router && typeof this.app.router.add === 'function') {
      this.app.router.add('rd-workbench', {
        path: '/rd-workbench',
        Component: RdWorkbenchApp,
      });
      this.app.router.add('rd-workbench-tab', {
        path: '/rd-workbench/:tab',
        Component: RdWorkbenchApp,
      });
    }

    // 2. Register embeddable NocoBase UI components
    if (this.app && typeof this.app.addComponents === 'function') {
      this.app.addComponents({
        RdCreateProjectWizard: CreateProjectWizard,
        RdTrGatePanel: TrGatePanel,
        RdEditableNodeDrawer: EditableNodeDrawer,
        RdIntelIntakePanel: IntelIntakePanel,
        RdDualSourceSelectorPanel: DualSourceSelectorPanel,
        RdPartDetailPage: PartDetailPage,
        RdInsightRecommendationsPanel: InsightRecommendationsPanel,
        RdGtmHubView: GtmHubView,
        RdCbbTrlScorePanel: CbbTrlScorePanel,
        RdQualityBulkImportModal: QualityBulkImportModal,
        RdBomRollupPanel: BomRollupPanel,
        RdBomSubstitutePanel: BomSubstitutePanel,
        RdCapacityBaselinePanel: CapacityBaselinePanel,
        RdEscalationCenterPanel: EscalationCenterPanel,
        RdCommercialLoopPanel: CommercialLoopPanel,
        RdDraftEbomEditorView: DraftEbomEditorView,
        RdDrawingDiffWorkbench: DrawingDiffWorkbench,
        RdEcnImpactPanel: EcnImpactPanel,
        RdTasksWbsView: TasksWbsView,
        RdCommandPaletteModal: CommandPaletteModal,
        RdWorkboxView: WorkboxView,
        RdParametricSearchPanel: ParametricSearchPanel,
        RdDfmeaSection: DfmeaSection,
        RdFirmwareBomPanel: FirmwareBomPanel,
        RdDocRmaPilotPanel: DocRmaPilotPanel,
        RdDrawingPackagesView: DrawingPackagesView,
        RdPartEngineeringEditor: PartEngineeringEditor,
        RdLabMetricsSection: LabMetricsSection,
        RdTimesheetView: TimesheetView,
        RdWorkbenchBlock,
        RdRoadmapBlock,
        RdFlowBlock,
        RdPlmBlock,
        RdPlanningBlock,
      });
    }

    // 3. Defensively register embeddable blocks into NocoBase page:addBlock schema initializer
    try {
      const manager = this.app?.schemaInitializerManager ?? this.schemaInitializerManager;
      const blockItems = [
        {
          name: 'rdWorkbenchFull',
          title: 'SoundWorkbench 研发工作台（完整 6 菜单）',
          Component: 'BlockItem',
          schema: createBlockSchema('RdWorkbenchBlock', 'SoundWorkbench 研发工作台'),
        },
        {
          name: 'rdRoadmap',
          title: '研发项目路线图（IPD）',
          Component: 'BlockItem',
          schema: createBlockSchema('RdRoadmapBlock', '研发项目路线图'),
        },
        {
          name: 'rdFlow',
          title: '开发流程泳道（IPD）',
          Component: 'BlockItem',
          schema: createBlockSchema('RdFlowBlock', 'IPD 开发流程'),
        },
        {
          name: 'rdPlm',
          title: 'PLM 物料与工程变更',
          Component: 'BlockItem',
          schema: createBlockSchema('RdPlmBlock', 'PLM 物料 / EBOM / ECN'),
        },
        {
          name: 'rdPlanning',
          title: '规划中心（细腰 / 产品树 / 技术树）',
          Component: 'BlockItem',
          schema: createBlockSchema('RdPlanningBlock', '规划中心架构视图'),
        },
      ];

      if (manager) {
        const pageAddBlock =
          typeof manager.get === 'function' ? manager.get('page:addBlock') : undefined;
        if (pageAddBlock && typeof pageAddBlock.add === 'function') {
          pageAddBlock.add('swbRdWorkbench', {
            type: 'itemGroup',
            title: 'SoundWorkbench 研发工作台',
            children: blockItems,
          });
        } else if (typeof manager.addItem === 'function') {
          for (const item of blockItems) {
            manager.addItem('page:addBlock', `swbRdWorkbench.${item.name}`, item);
          }
        }
      }
    } catch {
      // Defensive: never crash NocoBase startup across minor initializer schema changes
    }

    // 4. Register top-bar pinned shortcut and plugin settings entry leading to /rd-workbench
    try {
      if (typeof this.app?.addPinnedPlugin === 'function') {
        this.app.addPinnedPlugin({
          name: 'swb-rd-workbench',
          Component: WorkbenchPinnedShortcut,
        });
      }
    } catch {
      // Optional across minor versions
    }

    try {
      const settingsMgr = this.app?.pluginSettingsManager ?? this.pluginSettingsManager;
      if (settingsMgr && typeof settingsMgr.add === 'function') {
        settingsMgr.add('swb-rd-workbench', {
          title: 'SoundWorkbench 研发工作台（IPD + PLM）',
          icon: 'AppstoreOutlined',
          Component: WorkbenchPluginSettingsPage,
        });
      }
    } catch {
      // Optional across minor versions
    }
  }
}

export {
  RdWorkbenchApp,
  RdWorkbenchBlock,
  RdRoadmapBlock,
  RdFlowBlock,
  RdPlmBlock,
  RdPlanningBlock,
};

export default PluginRdWorkbenchClient;
