import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildSafeCollectionCreatePayload,
  WORKBENCH_COLLECTION_MAP,
  WORKBENCH_COLLECTION_METADATA,
} from '../src/collection-metadata.js';
import {
  collectCollectionFields,
  collectSchemaUids,
  WORKBENCH_V2_GROUP_TITLE,
  WORKBENCH_V2_GROUP_UID,
  WORKBENCH_V2_MENU_GROUP,
  WORKBENCH_V2_PAGES,
  WORKBENCH_V2_UID_PREFIX,
} from '../src/page-schemas.js';
import { WORKBENCH_DARK_THEME, WORKBENCH_LIGHT_THEME, WORKBENCH_THEMES } from '../src/theme-config.js';
import type { NocoBaseUiSchemaNode } from '../src/types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_COLLECTIONS_DIR = path.resolve(
  __dirname,
  '../../nocobase-plugins/plugin-rd-workbench/src/server/collections',
);
const PLUGIN_CLIENT_INDEX = path.resolve(
  __dirname,
  '../../nocobase-plugins/plugin-rd-workbench/src/client/index.tsx',
);

interface ParsedPluginCollection {
  name: string;
  fields: Array<{
    name: string;
    type: string;
    interface?: string;
    uiSchema?: {
      title?: string;
      enum?: Array<{ value: string; label: string; color?: string }>;
    };
  }>;
}

/**
 * Evaluates a plugin collection `.ts` definition file (read-only) by stripping the
 * `@nocobase/database` import and providing an identity `defineCollection`.
 */
function loadPluginCollectionDef(collectionName: string): ParsedPluginCollection {
  const filePath = path.join(PLUGIN_COLLECTIONS_DIR, `${collectionName}.ts`);
  const source = fs.readFileSync(filePath, 'utf8');
  const transformed = source
    .replace(/import\s+\{[^}]*\}\s+from\s+['"]@nocobase\/database['"];?\s*/g, '')
    .replace(/export\s+default\s+defineCollection\(/, 'return defineCollection(');

  const fn = new Function('defineCollection', transformed);
  return fn((def: ParsedPluginCollection) => def) as ParsedPluginCollection;
}

function walkSchemaNodes(
  node: NocoBaseUiSchemaNode,
  visit: (n: NocoBaseUiSchemaNode) => void,
): void {
  visit(node);
  if (node.properties) {
    for (const child of Object.values(node.properties)) {
      walkSchemaNodes(child, visit);
    }
  }
}

describe('10 Collection Metadata Definitions vs Live Plugin Collections', () => {
  it('declares all 10 required core business collections with autoCreate=false', () => {
    const names = WORKBENCH_COLLECTION_METADATA.map((c) => c.name);
    expect(names).toEqual([
      'rd_projects',
      'rd_plm_parts',
      'rd_plm_ecrs',
      'rd_plm_ecns',
      'rd_plm_quality_issues',
      'rd_plm_compliance_certs',
      'rd_plm_requirements',
      'rd_plm_files',
      'rd_plm_release_packages',
      'rd_plm_sap_jobs',
    ]);

    for (const def of WORKBENCH_COLLECTION_METADATA) {
      expect(def.autoCreate).toBe(false);
      const payload = buildSafeCollectionCreatePayload(def);
      expect(payload.autoCreate).toBe(false);
      expect(payload.from).toBe('db2cm');
      expect(payload.origin).toBe('plugin-rd-workbench');
    }
  });

  it('matches every column name, field type, interface, and enum value in plugin-rd-workbench 100%', () => {
    for (const meta of WORKBENCH_COLLECTION_METADATA) {
      const pluginDef = loadPluginCollectionDef(meta.name);
      expect(pluginDef.name).toBe(meta.name);

      const pluginFieldNames = pluginDef.fields.map((f) => f.name);
      const metaFieldNames = meta.fields.map((f) => f.name);
      expect(metaFieldNames).toEqual(pluginFieldNames);

      const pluginByName = new Map(pluginDef.fields.map((f) => [f.name, f]));
      for (const field of meta.fields) {
        const expected = pluginByName.get(field.name);
        expect(expected, `Missing field ${meta.name}.${field.name} in plugin`).toBeDefined();
        expect(field.type, `Type mismatch on ${meta.name}.${field.name}`).toBe(expected!.type);
        expect(field.interface, `Interface mismatch on ${meta.name}.${field.name}`).toBe(
          expected!.interface,
        );

        if (expected!.uiSchema?.enum) {
          const expectedValues = expected!.uiSchema.enum.map((o) => o.value);
          const actualValues = (field.uiSchema.enum ?? []).map((o) => o.value);
          expect(actualValues, `Enum mismatch on ${meta.name}.${field.name}`).toEqual(
            expectedValues,
          );
        }
      }
    }
  });

  it('exposes SAP 9001/9006/9003/9004 product types on rd_plm_parts', () => {
    const parts = WORKBENCH_COLLECTION_MAP.get('rd_plm_parts')!;
    const productType = parts.fields.find((f) => f.name === 'product_type')!;
    const values = (productType.uiSchema.enum ?? []).map((e) => e.value);
    expect(values).toEqual(expect.arrayContaining(['9001', '9006', '9003', '9004']));
  });
});

describe('SoundWorkbench 2.0 Ant Design v5 Theme Definitions', () => {
  it('defines SoundWorkbench 2.0 Light and SoundWorkbench 2.0 Dark with exact design tokens', () => {
    expect(WORKBENCH_THEMES.map((t) => t.name)).toEqual([
      'SoundWorkbench 2.0 Light',
      'SoundWorkbench 2.0 Dark',
    ]);

    expect(WORKBENCH_LIGHT_THEME.algorithm).toBe('defaultAlgorithm');
    expect(WORKBENCH_LIGHT_THEME.config.token.colorPrimary).toBe('#170057');
    expect(WORKBENCH_LIGHT_THEME.config.token.colorBgLayout).toBe('#f9f9f9');
    expect(WORKBENCH_LIGHT_THEME.config.token.colorBgContainer).toBe('#ffffff');
    expect(WORKBENCH_LIGHT_THEME.config.token.borderRadius).toBe(4);
    expect(WORKBENCH_LIGHT_THEME.config.token.colorBorderSecondary).toBe('#e5e7eb');
    expect(String(WORKBENCH_LIGHT_THEME.config.token.fontFamily)).toContain('PingFang SC');

    expect(WORKBENCH_DARK_THEME.algorithm).toBe('darkAlgorithm');
    expect(WORKBENCH_DARK_THEME.config.token.colorPrimary).toBe('#c4b5fd');
    expect(WORKBENCH_DARK_THEME.config.token.colorBgLayout).toBe('#111216');
    expect(WORKBENCH_DARK_THEME.config.token.colorBgContainer).toBe('#181a20');
    expect(WORKBENCH_DARK_THEME.config.token.borderRadius).toBe(4);
  });
});

describe('Native Hybrid Workbench 2.0 Page Schemas (7 Pages + Gantt + ECharts)', () => {
  it('defines the top-level menu group and all 7 pages with deterministic unique UIDs', () => {
    expect(WORKBENCH_V2_MENU_GROUP.title).toBe(WORKBENCH_V2_GROUP_TITLE);
    expect(WORKBENCH_V2_MENU_GROUP.schemaUid).toBe(WORKBENCH_V2_GROUP_UID);
    expect(WORKBENCH_V2_PAGES.map((p) => p.key)).toEqual([
      'rd-v2-projects',
      'rd-v2-flow',
      'rd-v2-planning',
      'rd-v2-plm-bom',
      'rd-v2-plm-change',
      'rd-v2-plm-quality',
      'rd-v2-plm-vault-sap',
    ]);

    const seenUids = new Set<string>([WORKBENCH_V2_MENU_GROUP.schemaUid]);
    const checkUniqueUid = (uid: string) => {
      expect(uid.startsWith(WORKBENCH_V2_UID_PREFIX), `UID must use prefix: ${uid}`).toBe(true);
      expect(seenUids.has(uid), `Duplicate UID detected: ${uid}`).toBe(false);
      seenUids.add(uid);
    };

    for (const page of WORKBENCH_V2_PAGES) {
      checkUniqueUid(page.schemaUid);
      checkUniqueUid(page.menuSchemaUid);
      if (page.gridUid) {
        checkUniqueUid(page.gridUid);
      }
      const allRows = [
        ...(page.rows ?? []),
        ...(page.tabs ?? []).flatMap((tab) => {
          checkUniqueUid(tab.schemaUid);
          return tab.rows;
        }),
      ];
      expect(allRows.length, `Page ${page.key} must have at least one Grid.Row`).toBeGreaterThan(0);
      for (const row of allRows) {
        for (const uid of collectSchemaUids(row)) {
          checkUniqueUid(uid);
        }
      }
    }
  });

  it('references only real verified collection columns across every UI schema node', () => {
    for (const page of WORKBENCH_V2_PAGES) {
      const allRows = [
        ...(page.rows ?? []),
        ...(page.tabs ?? []).flatMap((t) => t.rows),
      ];
      for (const row of allRows) {
        const refs = collectCollectionFields(row);
        for (const ref of refs) {
          const [collection, field] = ref.split('.');
          const def = WORKBENCH_COLLECTION_MAP.get(collection);
          expect(def, `Unknown collection ${collection} in ${page.key}`).toBeDefined();
          const exists =
            field === 'id' ||
            field === 'createdAt' ||
            field === 'updatedAt' ||
            def!.fields.some((f) => f.name === field);
          expect(exists, `Unknown field ${ref} in ${page.key}`).toBe(true);
        }
      }
    }
  });

  it('embeds all 4 plugin-registered custom React blocks and verifies client registration', () => {
    const clientSource = fs.readFileSync(PLUGIN_CLIENT_INDEX, 'utf8');
    const expectedBlocks = [
      'RdRoadmapBlock',
      'RdFlowBlock',
      'RdPlanningBlock',
      'RdPlmBlock',
    ] as const;

    const foundBlocks = new Set<string>();
    for (const page of WORKBENCH_V2_PAGES) {
      const allRows = [
        ...(page.rows ?? []),
        ...(page.tabs ?? []).flatMap((t) => t.rows),
      ];
      for (const row of allRows) {
        walkSchemaNodes(row, (node) => {
          if (node['x-component'] && expectedBlocks.includes(node['x-component'] as (typeof expectedBlocks)[number])) {
            foundBlocks.add(node['x-component']);
          }
        });
      }
    }

    for (const blockName of expectedBlocks) {
      expect(clientSource).toContain(blockName);
      expect(foundBlocks.has(blockName), `Missing custom block ${blockName} in page schemas`).toBe(
        true,
      );
    }
  });

  it('includes Native Gantt tab on 研发项目, ECharts distribution blocks, Kanban boards, and Compliance Calendar', () => {
    const projectsPage = WORKBENCH_V2_PAGES.find((p) => p.key === 'rd-v2-projects')!;
    expect(projectsPage.tabs?.map((t) => t.title)).toEqual([
      '发布路线图',
      '项目清单与统计',
      '原生甘特图（对比）',
    ]);

    const decorators = new Map<string, Array<Record<string, unknown>>>();
    for (const page of WORKBENCH_V2_PAGES) {
      const allRows = [
        ...(page.rows ?? []),
        ...(page.tabs ?? []).flatMap((t) => t.rows),
      ];
      for (const row of allRows) {
        walkSchemaNodes(row, (node) => {
          if (node['x-decorator']) {
            const list = decorators.get(node['x-decorator']) ?? [];
            list.push((node['x-decorator-props'] ?? {}) as Record<string, unknown>);
            decorators.set(node['x-decorator'], list);
          }
        });
      }
    }

    // Native Gantt on rd_projects
    const gantts = decorators.get('GanttBlockProvider') ?? [];
    expect(gantts).toHaveLength(1);
    expect(gantts[0].collection).toBe('rd_projects');
    expect(gantts[0].fieldNames).toMatchObject({
      title: 'name',
      start: 'pvt_date',
      end: 'planned_release_date',
    });

    // Native ECharts distribution charts (and query dimension/measure aliases MUST match chart bindings)
    const charts = decorators.get('ChartRendererProvider') ?? [];
    expect(charts.length).toBeGreaterThanOrEqual(2);
    expect(charts.map((c) => c.collection)).toEqual(
      expect.arrayContaining(['rd_projects', 'rd_plm_quality_issues']),
    );
    for (const chart of charts) {
      const query = chart.query as {
        dimensions: Array<{ field: string[]; alias?: string }>;
        measures: Array<{ field: string[]; aggregation: string; alias?: string }>;
      };
      const config = chart.config as {
        chartType: string;
        general: Record<string, unknown>;
      };
      const dimAlias = query.dimensions[0]?.alias ?? query.dimensions[0]?.field[0];
      const measureAlias = query.measures[0]?.alias ?? query.measures[0]?.field[0];
      expect(dimAlias).toBe(query.dimensions[0]?.field[0]);
      if (config.chartType === 'echarts.bar') {
        expect(config.general.xField).toBe(dimAlias);
        expect(config.general.seriesField).toBe(dimAlias);
        expect(config.general.yField).toBe(measureAlias);
      } else if (config.chartType === 'echarts.pie') {
        expect(config.general.colorField).toBe(dimAlias);
        expect(config.general.angleField).toBe(measureAlias);
      }
    }

    // Native Kanbans grouped by status
    const kanbans = decorators.get('KanbanBlockProvider') ?? [];
    expect(kanbans).toHaveLength(2);
    expect(kanbans.map((k) => `${k.collection}:${k.groupField}`)).toEqual(
      expect.arrayContaining(['rd_plm_ecns:status', 'rd_plm_quality_issues:status']),
    );

    // Native Calendar on rd_plm_compliance_certs.expires_at
    const calendars = decorators.get('CalendarBlockProvider') ?? [];
    expect(calendars).toHaveLength(1);
    expect(calendars[0].collection).toBe('rd_plm_compliance_certs');
    expect(calendars[0].fieldNames).toMatchObject({
      title: 'cert_no',
      start: 'expires_at',
      end: 'expires_at',
    });

    // Native Tables across core collections
    const tables = decorators.get('TableBlockProvider') ?? [];
    expect(tables.map((t) => t.collection)).toEqual(
      expect.arrayContaining([
        'rd_projects',
        'rd_plm_parts',
        'rd_plm_ecns',
        'rd_plm_ecrs',
        'rd_plm_compliance_certs',
        'rd_plm_requirements',
        'rd_plm_files',
        'rd_plm_release_packages',
        'rd_plm_sap_jobs',
      ]),
    );
  });
});
