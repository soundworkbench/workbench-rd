import { WORKBENCH_COLLECTION_MAP } from './collection-metadata.js';
import type {
  NocoBaseUiSchemaNode,
  WorkbenchMenuGroupDefinition,
  WorkbenchPageDefinition,
} from './types.js';

export const WORKBENCH_V2_UID_PREFIX = 'swb-rd-v2';
export const WORKBENCH_V2_GROUP_UID = `${WORKBENCH_V2_UID_PREFIX}-group`;
export const WORKBENCH_V2_GROUP_TITLE = '研发工作台 2.0（原生混合）';

function assertCollectionField(collection: string, fieldName: string): string {
  const def = WORKBENCH_COLLECTION_MAP.get(collection);
  if (!def) {
    throw new Error(`Unknown collection referenced in page schema: ${collection}`);
  }
  const hasField =
    fieldName === 'id' ||
    fieldName === 'createdAt' ||
    fieldName === 'updatedAt' ||
    def.fields.some((f) => f.name === fieldName);
  if (!hasField) {
    throw new Error(`Unknown field "${fieldName}" on collection "${collection}"`);
  }
  return `${collection}.${fieldName}`;
}

function wrapInGridRow(uidBase: string, blockSchema: NocoBaseUiSchemaNode): NocoBaseUiSchemaNode {
  return {
    type: 'void',
    'x-uid': `${uidBase}-row`,
    'x-component': 'Grid.Row',
    properties: {
      col: {
        type: 'void',
        'x-uid': `${uidBase}-col`,
        'x-component': 'Grid.Col',
        properties: {
          block: blockSchema,
        },
      },
    },
  };
}

/**
 * Wraps one of our already-registered custom React blocks
 * (`RdRoadmapBlock`, `RdFlowBlock`, `RdPlanningBlock`, `RdPlmBlock`)
 * inside NocoBase's native Grid -> Grid.Row -> Grid.Col -> CardItem container.
 */
function buildCustomReactBlockRow(
  uidBase: string,
  componentName: 'RdRoadmapBlock' | 'RdFlowBlock' | 'RdPlanningBlock' | 'RdPlmBlock',
  title: string,
): NocoBaseUiSchemaNode {
  return wrapInGridRow(uidBase, {
    type: 'void',
    'x-uid': `${uidBase}-card`,
    'x-decorator': 'CardItem',
    'x-decorator-props': {
      title,
    },
    'x-toolbar': 'BlockSchemaToolbar',
    'x-settings': 'blockSettings:custom',
    'x-component': componentName,
  });
}

function buildDetailDrawerAction(
  uidBase: string,
  collection: string,
  drawerTitle: string,
  detailFields: readonly string[],
): NocoBaseUiSchemaNode {
  const formRows: Record<string, NocoBaseUiSchemaNode> = {};
  detailFields.forEach((fieldName, idx) => {
    const collectionField = assertCollectionField(collection, fieldName);
    formRows[`row_${idx}`] = {
      type: 'void',
      'x-uid': `${uidBase}-detail-row-${fieldName}`,
      'x-component': 'Grid.Row',
      properties: {
        col: {
          type: 'void',
          'x-uid': `${uidBase}-detail-col-${fieldName}`,
          'x-component': 'Grid.Col',
          properties: {
            [fieldName]: {
              type: 'string',
              'x-uid': `${uidBase}-detail-field-${fieldName}`,
              'x-collection-field': collectionField,
              'x-component': 'CollectionField',
              'x-decorator': 'FormItem',
              'x-read-pretty': true,
            },
          },
        },
      },
    };
  });

  return {
    type: 'void',
    title: '查看详情',
    'x-uid': `${uidBase}-view-action`,
    'x-action': 'view',
    'x-component': 'Action.Link',
    'x-component-props': {
      openMode: 'drawer',
    },
    'x-decorator': 'ACLActionProvider',
    properties: {
      drawer: {
        type: 'void',
        title: drawerTitle,
        'x-uid': `${uidBase}-detail-drawer`,
        'x-component': 'Action.Drawer',
        'x-component-props': {
          className: 'nb-action-popup',
        },
        properties: {
          grid: {
            type: 'void',
            'x-uid': `${uidBase}-detail-grid`,
            'x-component': 'Grid',
            'x-initializer': 'popup:common:addBlock',
            properties: {
              row: {
                type: 'void',
                'x-uid': `${uidBase}-detail-card-row`,
                'x-component': 'Grid.Row',
                properties: {
                  col: {
                    type: 'void',
                    'x-uid': `${uidBase}-detail-card-col`,
                    'x-component': 'Grid.Col',
                    properties: {
                      details: {
                        type: 'void',
                        'x-uid': `${uidBase}-details-provider`,
                        'x-decorator': 'DetailsBlockProvider',
                        'x-decorator-props': {
                          dataSource: 'main',
                          collection,
                          action: 'get',
                          useParams: '{{ useParamsFromRecord }}',
                        },
                        'x-component': 'CardItem',
                        'x-toolbar': 'BlockSchemaToolbar',
                        'x-settings': 'blockSettings:details',
                        properties: {
                          form: {
                            type: 'void',
                            'x-uid': `${uidBase}-details-form`,
                            'x-component': 'FormV2',
                            'x-use-component-props': 'useDetailsProps',
                            'x-read-pretty': true,
                            properties: {
                              grid: {
                                type: 'void',
                                'x-uid': `${uidBase}-details-fields-grid`,
                                'x-component': 'Grid',
                                'x-initializer': 'details:configureFields',
                                properties: formRows,
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  };
}

interface NativeTableBlockOptions {
  uidBase: string;
  collection: string;
  title: string;
  columns: readonly string[];
  detailFields?: readonly string[];
  defaultSort?: string[];
  pageSize?: number;
  enableExport?: boolean;
  exportFields?: readonly string[];
}

/**
 * Builds a clean, denoised NocoBase 2.2.57 native TableBlockProvider + TableV2 block
 * with Filter, Refresh, Export Excel, Column Selector (`table:configureColumns`), and Detail Drawer.
 */
function buildNativeTableBlockRow(opts: NativeTableBlockOptions): NocoBaseUiSchemaNode {
  const tableColumns: Record<string, NocoBaseUiSchemaNode> = {
    actions: {
      type: 'void',
      title: '操作',
      'x-uid': `${opts.uidBase}-col-actions`,
      'x-action-column': 'actions',
      'x-decorator': 'TableV2.Column.ActionBar',
      'x-component': 'TableV2.Column',
      'x-initializer': 'table:configureItemActions',
      'x-component-props': {
        width: 88,
        fixed: 'right',
      },
      properties: {
        actions: {
          type: 'void',
          'x-uid': `${opts.uidBase}-row-actions`,
          'x-decorator': 'DndContext',
          'x-component': 'Space',
          'x-component-props': {
            split: '|',
          },
          properties: {
            view: buildDetailDrawerAction(
              opts.uidBase,
              opts.collection,
              `${opts.title} · 详情`,
              opts.detailFields ?? opts.columns,
            ),
          },
        },
      },
    } as NocoBaseUiSchemaNode,
  };

  opts.columns.forEach((fieldName, idx) => {
    const collectionField = assertCollectionField(opts.collection, fieldName);
    tableColumns[`col_${fieldName}`] = {
      type: 'void',
      'x-uid': `${opts.uidBase}-col-${fieldName}`,
      'x-decorator': 'TableV2.Column.Decorator',
      'x-component': 'TableV2.Column',
      'x-toolbar': 'TableColumnSchemaToolbar',
      'x-settings': 'fieldSettings:TableColumn',
      'x-index': idx + 1,
      properties: {
        [fieldName]: {
          type: 'string',
          'x-uid': `${opts.uidBase}-cell-${fieldName}`,
          'x-collection-field': collectionField,
          'x-component': 'CollectionField',
          'x-component-props': {
            ellipsis: true,
          },
          'x-read-pretty': true,
          'x-decorator': null as unknown as string,
        },
      },
    };
  });

  const exportColumns = (opts.exportFields ?? opts.columns).map((fieldName) => {
    assertCollectionField(opts.collection, fieldName);
    return { dataIndex: [fieldName] };
  });

  const actionBarProperties: Record<string, NocoBaseUiSchemaNode> = {
    filter: {
      type: 'void',
      title: '筛选',
      'x-uid': `${opts.uidBase}-action-filter`,
      'x-action': 'filter',
      'x-component': 'Filter.Action',
      'x-use-component-props': 'useFilterActionProps',
      'x-component-props': {
        icon: 'FilterOutlined',
      },
      'x-align': 'left',
    } as NocoBaseUiSchemaNode,
    refresh: {
      type: 'void',
      title: '刷新',
      'x-uid': `${opts.uidBase}-action-refresh`,
      'x-action': 'refresh',
      'x-component': 'Action',
      'x-use-component-props': 'useRefreshActionProps',
      'x-component-props': {
        icon: 'ReloadOutlined',
      },
      'x-align': 'right',
    } as NocoBaseUiSchemaNode,
  };

  if (opts.enableExport !== false) {
    actionBarProperties.export = {
      type: 'void',
      title: '导出 Excel',
      'x-uid': `${opts.uidBase}-action-export`,
      'x-action': 'export',
      'x-component': 'Action',
      'x-use-component-props': 'useExportAction',
      'x-component-props': {
        icon: 'DownloadOutlined',
      },
      'x-action-settings': {
        exportSettings: exportColumns,
      },
      'x-align': 'right',
    } as NocoBaseUiSchemaNode;
  }

  return wrapInGridRow(opts.uidBase, {
    type: 'void',
    'x-uid': `${opts.uidBase}-table-block`,
    'x-decorator': 'TableBlockProvider',
    'x-decorator-props': {
      dataSource: 'main',
      collection: opts.collection,
      action: 'list',
      showIndex: true,
      dragSort: false,
      params: {
        pageSize: opts.pageSize ?? 20,
        sort: opts.defaultSort ?? ['-id'],
      },
    },
    'x-component': 'CardItem',
    'x-component-props': {
      title: opts.title,
    },
    'x-toolbar': 'BlockSchemaToolbar',
    'x-settings': 'blockSettings:table',
    properties: {
      actions: {
        type: 'void',
        'x-uid': `${opts.uidBase}-action-bar`,
        'x-component': 'ActionBar',
        'x-initializer': 'table:configureActions',
        'x-component-props': {
          style: { marginBottom: 'var(--nb-spacing)' },
        },
        properties: actionBarProperties,
      },
      table: {
        type: 'array',
        'x-uid': `${opts.uidBase}-table-v2`,
        'x-component': 'TableV2',
        'x-use-component-props': 'useTableBlockProps',
        'x-initializer': 'table:configureColumns',
        'x-component-props': {
          rowKey: 'id',
          rowSelection: {
            type: 'checkbox',
          },
        },
        properties: tableColumns,
      },
    },
  });
}

interface NativeKanbanBlockOptions {
  uidBase: string;
  collection: string;
  title: string;
  groupField: string;
  cardFields: readonly string[];
  detailFields?: readonly string[];
}

/**
 * Builds a NocoBase 2.2.57 native KanbanBlockProvider + Kanban board grouped by `groupField`.
 */
function buildNativeKanbanBlockRow(opts: NativeKanbanBlockOptions): NocoBaseUiSchemaNode {
  assertCollectionField(opts.collection, opts.groupField);

  const cardGridRows: Record<string, NocoBaseUiSchemaNode> = {};
  opts.cardFields.forEach((fieldName, idx) => {
    const collectionField = assertCollectionField(opts.collection, fieldName);
    cardGridRows[`field_${idx}`] = {
      type: 'void',
      'x-uid': `${opts.uidBase}-card-row-${fieldName}`,
      'x-component': 'Grid.Row',
      properties: {
        col: {
          type: 'void',
          'x-uid': `${opts.uidBase}-card-col-${fieldName}`,
          'x-component': 'Grid.Col',
          properties: {
            [fieldName]: {
              type: 'string',
              'x-uid': `${opts.uidBase}-card-field-${fieldName}`,
              'x-collection-field': collectionField,
              'x-component': 'CollectionField',
              'x-decorator': 'FormItem',
              'x-read-pretty': true,
            },
          },
        },
      },
    };
  });

  const detailFields = opts.detailFields ?? opts.cardFields;
  const detailAction = buildDetailDrawerAction(
    `${opts.uidBase}-card`,
    opts.collection,
    `${opts.title} · 详情`,
    detailFields,
  );

  return wrapInGridRow(opts.uidBase, {
    type: 'void',
    'x-uid': `${opts.uidBase}-kanban-block`,
    'x-decorator': 'KanbanBlockProvider',
    'x-decorator-props': {
      dataSource: 'main',
      collection: opts.collection,
      action: 'list',
      groupField: opts.groupField,
      params: {
        paginate: false,
      },
    },
    'x-component': 'CardItem',
    'x-component-props': {
      title: opts.title,
    },
    'x-toolbar': 'BlockSchemaToolbar',
    'x-settings': 'blockSettings:kanban',
    properties: {
      actions: {
        type: 'void',
        'x-uid': `${opts.uidBase}-kanban-actions`,
        'x-component': 'ActionBar',
        'x-initializer': 'kanban:configureActions',
        'x-component-props': {
          style: { marginBottom: 'var(--nb-spacing)' },
        },
        properties: {
          filter: {
            type: 'void',
            title: '筛选',
            'x-uid': `${opts.uidBase}-kanban-filter`,
            'x-action': 'filter',
            'x-component': 'Filter.Action',
            'x-use-component-props': 'useFilterActionProps',
            'x-component-props': {
              icon: 'FilterOutlined',
            },
          },
        },
      },
      kanban: {
        type: 'array',
        'x-uid': `${opts.uidBase}-kanban-board`,
        'x-component': 'Kanban',
        'x-use-component-props': 'useKanbanBlockProps',
        properties: {
          card: {
            type: 'void',
            'x-uid': `${opts.uidBase}-kanban-card`,
            'x-read-pretty': true,
            'x-decorator': 'BlockItem',
            'x-component': 'Kanban.Card',
            'x-component-props': {
              openMode: 'drawer',
            },
            properties: {
              grid: {
                type: 'void',
                'x-uid': `${opts.uidBase}-kanban-card-grid`,
                'x-component': 'Grid',
                'x-initializer': 'kanban:configureItemFields',
                properties: cardGridRows,
              },
            },
          },
          cardViewer: detailAction.properties!.drawer,
        },
      },
    },
  });
}

interface NativeCalendarBlockOptions {
  uidBase: string;
  collection: string;
  title: string;
  titleField: string;
  startField: string;
  endField: string;
  detailFields: readonly string[];
}

/**
 * Builds a NocoBase 2.2.57 native CalendarBlockProvider + CalendarV2 block.
 */
function buildNativeCalendarBlockRow(opts: NativeCalendarBlockOptions): NocoBaseUiSchemaNode {
  assertCollectionField(opts.collection, opts.titleField);
  assertCollectionField(opts.collection, opts.startField);
  assertCollectionField(opts.collection, opts.endField);

  const detailAction = buildDetailDrawerAction(
    `${opts.uidBase}-event`,
    opts.collection,
    `${opts.title} · 证书详情`,
    opts.detailFields,
  );

  return wrapInGridRow(opts.uidBase, {
    type: 'void',
    'x-uid': `${opts.uidBase}-calendar-block`,
    'x-decorator': 'CalendarBlockProvider',
    'x-decorator-props': {
      dataSource: 'main',
      collection: opts.collection,
      action: 'list',
      fieldNames: {
        id: 'id',
        title: opts.titleField,
        start: opts.startField,
        end: opts.endField,
      },
      params: {
        paginate: false,
      },
    },
    'x-component': 'CardItem',
    'x-component-props': {
      title: opts.title,
    },
    'x-toolbar': 'BlockSchemaToolbar',
    'x-settings': 'blockSettings:calendar',
    properties: {
      calendar: {
        type: 'void',
        'x-uid': `${opts.uidBase}-calendar-v2`,
        'x-component': 'CalendarV2',
        'x-use-component-props': 'useCalendarBlockProps',
        properties: {
          toolBar: {
            type: 'void',
            'x-uid': `${opts.uidBase}-calendar-toolbar`,
            'x-component': 'CalendarV2.ActionBar',
            'x-initializer': 'calendar:configureActions',
            properties: {
              today: {
                type: 'void',
                title: '今天',
                'x-uid': `${opts.uidBase}-calendar-today`,
                'x-component': 'CalendarV2.Today',
                'x-action': 'calendar:today',
              },
              nav: {
                type: 'void',
                'x-uid': `${opts.uidBase}-calendar-nav`,
                'x-component': 'CalendarV2.Nav',
                'x-action': 'calendar:nav',
              },
              title: {
                type: 'void',
                'x-uid': `${opts.uidBase}-calendar-title`,
                'x-component': 'CalendarV2.Title',
              },
              viewSelect: {
                type: 'void',
                'x-uid': `${opts.uidBase}-calendar-view-select`,
                'x-component': 'CalendarV2.ViewSelect',
                'x-action': 'calendar:viewSelect',
              },
              filter: {
                type: 'void',
                title: '筛选',
                'x-uid': `${opts.uidBase}-calendar-filter`,
                'x-action': 'filter',
                'x-component': 'Filter.Action',
                'x-use-component-props': 'useFilterActionProps',
                'x-component-props': {
                  icon: 'FilterOutlined',
                },
              },
            },
          },
          event: {
            type: 'void',
            'x-uid': `${opts.uidBase}-calendar-event`,
            'x-component': 'CalendarV2.Event',
            properties: {
              drawer: detailAction.properties!.drawer,
            },
          },
        },
      },
    },
  });
}

interface NativeGanttBlockOptions {
  uidBase: string;
  collection: string;
  title: string;
  titleField: string;
  startField: string;
  endField: string;
  tableColumns: readonly string[];
  detailFields: readonly string[];
}

/**
 * Builds a NocoBase 2.2.57 native GanttBlockProvider (`@nocobase/plugin-gantt`) block
 * so Jason can compare native NocoBase Gantt side-by-side against our custom `RdRoadmapBlock`.
 */
function buildNativeGanttBlockRow(opts: NativeGanttBlockOptions): NocoBaseUiSchemaNode {
  assertCollectionField(opts.collection, opts.titleField);
  assertCollectionField(opts.collection, opts.startField);
  assertCollectionField(opts.collection, opts.endField);

  const ganttColumns: Record<string, NocoBaseUiSchemaNode> = {};
  opts.tableColumns.forEach((fieldName, idx) => {
    const collectionField = assertCollectionField(opts.collection, fieldName);
    ganttColumns[`col_${fieldName}`] = {
      type: 'void',
      'x-uid': `${opts.uidBase}-gantt-col-${fieldName}`,
      'x-decorator': 'TableV2.Column.Decorator',
      'x-component': 'TableV2.Column',
      'x-toolbar': 'TableColumnSchemaToolbar',
      'x-settings': 'fieldSettings:TableColumn',
      'x-index': idx + 1,
      properties: {
        [fieldName]: {
          type: 'string',
          'x-uid': `${opts.uidBase}-gantt-cell-${fieldName}`,
          'x-collection-field': collectionField,
          'x-component': 'CollectionField',
          'x-component-props': {
            ellipsis: true,
          },
          'x-read-pretty': true,
        },
      },
    };
  });

  const detailAction = buildDetailDrawerAction(
    `${opts.uidBase}-gantt-row`,
    opts.collection,
    `${opts.title} · 项目详情`,
    opts.detailFields,
  );

  return wrapInGridRow(opts.uidBase, {
    type: 'void',
    'x-uid': `${opts.uidBase}-gantt-block`,
    'x-decorator': 'GanttBlockProvider',
    'x-decorator-props': {
      dataSource: 'main',
      collection: opts.collection,
      action: 'list',
      fieldNames: {
        id: 'id',
        title: opts.titleField,
        start: opts.startField,
        end: opts.endField,
        range: 'month',
      },
      params: {
        pageSize: 50,
        sort: ['planned_release_date'],
      },
    },
    'x-component': 'CardItem',
    'x-component-props': {
      title: opts.title,
    },
    'x-toolbar': 'BlockSchemaToolbar',
    'x-settings': 'blockSettings:gantt',
    properties: {
      actions: {
        type: 'void',
        'x-uid': `${opts.uidBase}-gantt-actions`,
        'x-component': 'ActionBar',
        'x-initializer': 'gantt:configureActions',
        'x-component-props': {
          style: { marginBottom: 'var(--nb-spacing)' },
        },
        properties: {
          filter: {
            type: 'void',
            title: '筛选',
            'x-uid': `${opts.uidBase}-gantt-filter`,
            'x-action': 'filter',
            'x-component': 'Filter.Action',
            'x-use-component-props': 'useFilterActionProps',
            'x-component-props': {
              icon: 'FilterOutlined',
            },
          },
        },
      },
      gantt: {
        type: 'array',
        'x-uid': `${opts.uidBase}-gantt-view`,
        'x-component': 'Gantt',
        'x-use-component-props': 'useGanttBlockProps',
        'x-component-props': {
          rowKey: 'id',
        },
        properties: {
          table: {
            type: 'array',
            'x-uid': `${opts.uidBase}-gantt-table`,
            'x-component': 'TableV2',
            'x-initializer': 'table:configureColumns',
            properties: ganttColumns,
          },
          detail: detailAction.properties!.drawer,
        },
      },
    },
  });
}

interface NativeEChartsDistributionOptions {
  uidBase: string;
  collection: string;
  title: string;
  dimensionField: string;
  dimensionAlias: string;
  measureAlias: string;
  chartType: 'bar' | 'pie';
}

/**
 * Builds a lightweight native ECharts distribution chart block
 * (`@nocobase/plugin-data-visualization-echarts` -> `ChartRendererProvider` + `ChartRenderer`).
 */
function buildNativeEChartsBlockRow(opts: NativeEChartsDistributionOptions): NocoBaseUiSchemaNode {
  assertCollectionField(opts.collection, opts.dimensionField);

  // Align SQL/query result column keys identically with ECharts field bindings so
  // runtime rows ({ [dimensionKey]: ..., [measureKey]: ... }) always render non-empty charts.
  const dimensionKey = opts.dimensionField;
  const measureKey = 'count';

  const echartsGeneralConfig =
    opts.chartType === 'bar'
      ? {
          xField: dimensionKey,
          yField: measureKey,
          seriesField: dimensionKey,
          color: ['#170057', '#3b82f6', '#06b6d4', '#15803d', '#d97706', '#dc2626'],
        }
      : {
          angleField: measureKey,
          colorField: dimensionKey,
          radius: 0.78,
          innerRadius: 0.52,
          color: ['#dc2626', '#d97706', '#170057', '#3b82f6', '#15803d'],
        };

  return wrapInGridRow(opts.uidBase, {
    type: 'void',
    'x-uid': `${opts.uidBase}-chart-block`,
    'x-decorator': 'ChartBlockProvider',
    'x-decorator-props': {
      dataSource: 'main',
      collection: opts.collection,
    },
    'x-component': 'CardItem',
    'x-component-props': {
      title: opts.title,
    },
    'x-toolbar': 'BlockSchemaToolbar',
    'x-settings': 'blockSettings:chart',
    properties: {
      chart: {
        type: 'void',
        'x-uid': `${opts.uidBase}-chart-renderer`,
        'x-decorator': 'ChartRendererProvider',
        'x-decorator-props': {
          dataSource: 'main',
          collection: opts.collection,
          query: {
            dimensions: [{ field: [opts.dimensionField], alias: dimensionKey }],
            measures: [{ field: ['id'], aggregation: 'count', alias: measureKey }],
            orders: [{ field: [measureKey], order: 'desc' }],
            limit: 50,
          },
          config: {
            chartType: `echarts.${opts.chartType}`,
            general: echartsGeneralConfig,
            advanced: {
              tooltip: { trigger: opts.chartType === 'pie' ? 'item' : 'axis' },
              legend: { bottom: 0 },
              ...(opts.chartType === 'bar'
                ? {
                    xAxis: { name: opts.dimensionAlias },
                    yAxis: { name: opts.measureAlias },
                  }
                : {}),
              title: {
                text: opts.title,
                subtext: `${opts.dimensionAlias} · ${opts.measureAlias}`,
                left: 'left',
                textStyle: { fontSize: 13, fontWeight: 600 },
              },
            },
          },
        },
        'x-component': 'ChartRenderer',
        'x-component-props': {
          style: { height: 280 },
        },
      },
    },
  });
}

/**
 * Builds the root NocoBase Grid schema node for a page or tab container.
 */
export function buildRootGridSchema(gridUid: string): NocoBaseUiSchemaNode {
  return {
    type: 'void',
    'x-uid': gridUid,
    'x-component': 'Grid',
    'x-initializer': 'page:addBlock',
    'x-async': true,
    properties: {},
  };
}

/**
 * Builds the outer Page shell schema node for a desktop route.
 */
export function buildRootPageSchema(
  pageSchemaUid: string,
  title: string,
  enableTabs: boolean,
  gridUid?: string,
): NocoBaseUiSchemaNode {
  const properties: Record<string, NocoBaseUiSchemaNode> = {};
  if (!enableTabs && gridUid) {
    properties.grid = buildRootGridSchema(gridUid);
  }
  return {
    type: 'void',
    title,
    'x-uid': pageSchemaUid,
    'x-component': 'Page',
    'x-async': true,
    properties,
  };
}

/**
 * Complete declarative definition of the 7 Native Hybrid Workbench 2.0 pages
 * under the top-level menu group `研发工作台 2.0（原生混合）`.
 */
export const WORKBENCH_V2_PAGES: readonly WorkbenchPageDefinition[] = [
  // 1. 研发项目 (rd-v2-projects) — 3 Tabs: Custom Roadmap + Native Table/ECharts + Native Gantt Comparison
  {
    key: 'rd-v2-projects',
    schemaUid: `${WORKBENCH_V2_UID_PREFIX}-projects-page`,
    menuSchemaUid: `${WORKBENCH_V2_UID_PREFIX}-projects-menu`,
    title: '研发项目',
    icon: 'ProjectOutlined',
    description: '发布路线图（定制视图）、项目台账与阶段分布统计、以及原生甘特图对比视图',
    enableTabs: true,
    tabs: [
      {
        key: 'rd-v2-projects-roadmap',
        schemaUid: `${WORKBENCH_V2_UID_PREFIX}-projects-tab-roadmap`,
        title: '发布路线图',
        icon: 'NodeIndexOutlined',
        rows: [
          buildCustomReactBlockRow(
            `${WORKBENCH_V2_UID_PREFIX}-projects-roadmap-blk`,
            'RdRoadmapBlock',
            '研发项目发布路线图（IPD 定制视图）',
          ),
        ],
      },
      {
        key: 'rd-v2-projects-table',
        schemaUid: `${WORKBENCH_V2_UID_PREFIX}-projects-tab-table`,
        title: '项目清单与统计',
        icon: 'TableOutlined',
        rows: [
          buildNativeEChartsBlockRow({
            uidBase: `${WORKBENCH_V2_UID_PREFIX}-projects-stage-chart`,
            collection: 'rd_projects',
            title: 'IPD 阶段项目分布（ECharts）',
            dimensionField: 'stage',
            dimensionAlias: 'IPD 阶段',
            measureAlias: '项目数量',
            chartType: 'bar',
          }),
          buildNativeTableBlockRow({
            uidBase: `${WORKBENCH_V2_UID_PREFIX}-projects-table-blk`,
            collection: 'rd_projects',
            title: '研发项目台账（原生筛选与导出）',
            columns: [
              'name',
              'line_name',
              'stage',
              'status',
              'is_key_project',
              'pvt_date',
              'planned_release_date',
              'overdue_days',
              'missing_deliverables_count',
              'data_source',
            ],
            detailFields: [
              'work_item_id',
              'name',
              'line_name',
              'template_name',
              'stage',
              'status',
              'is_key_project',
              'is_test',
              'pvt_date',
              'planned_release_date',
              'overdue_days',
              'missing_deliverables_count',
              'feishu_url',
              'data_source',
              'synced_at',
            ],
            defaultSort: ['-is_key_project', 'planned_release_date'],
            pageSize: 20,
          }),
        ],
      },
      {
        key: 'rd-v2-projects-gantt',
        schemaUid: `${WORKBENCH_V2_UID_PREFIX}-projects-tab-gantt`,
        title: '原生甘特图（对比）',
        icon: 'SlidersOutlined',
        rows: [
          buildNativeGanttBlockRow({
            uidBase: `${WORKBENCH_V2_UID_PREFIX}-projects-gantt-blk`,
            collection: 'rd_projects',
            title: '研发项目原生甘特图（PVT 试产日 → 计划发布日）',
            titleField: 'name',
            startField: 'pvt_date',
            endField: 'planned_release_date',
            tableColumns: [
              'name',
              'line_name',
              'stage',
              'pvt_date',
              'planned_release_date',
              'overdue_days',
            ],
            detailFields: [
              'work_item_id',
              'name',
              'line_name',
              'stage',
              'status',
              'is_key_project',
              'pvt_date',
              'planned_release_date',
              'overdue_days',
              'missing_deliverables_count',
              'feishu_url',
            ],
          }),
        ],
      },
    ],
  },

  // 2. 开发流程 (rd-v2-flow)
  {
    key: 'rd-v2-flow',
    schemaUid: `${WORKBENCH_V2_UID_PREFIX}-flow-page`,
    menuSchemaUid: `${WORKBENCH_V2_UID_PREFIX}-flow-menu`,
    title: '开发流程',
    icon: 'ApartmentOutlined',
    description: 'IPD 流程矩阵、L3 展开与 TR 5 项齐套核验抽屉',
    enableTabs: false,
    gridUid: `${WORKBENCH_V2_UID_PREFIX}-flow-grid`,
    rows: [
      buildCustomReactBlockRow(
        `${WORKBENCH_V2_UID_PREFIX}-flow-blk`,
        'RdFlowBlock',
        'IPD 开发流程泳道与 TR 核验',
      ),
    ],
  },

  // 3. 架构规划 (rd-v2-planning)
  {
    key: 'rd-v2-planning',
    schemaUid: `${WORKBENCH_V2_UID_PREFIX}-planning-page`,
    menuSchemaUid: `${WORKBENCH_V2_UID_PREFIX}-planning-menu`,
    title: '架构规划',
    icon: 'ClusterOutlined',
    description: '细腰架构、产品树与技术树实时规划视图',
    enableTabs: false,
    gridUid: `${WORKBENCH_V2_UID_PREFIX}-planning-grid`,
    rows: [
      buildCustomReactBlockRow(
        `${WORKBENCH_V2_UID_PREFIX}-planning-blk`,
        'RdPlanningBlock',
        '规划中心架构视图（细腰 / 产品树 / 技术树）',
      ),
    ],
  },

  // 4. PLM 物料与 BOM (rd-v2-plm-bom)
  {
    key: 'rd-v2-plm-bom',
    schemaUid: `${WORKBENCH_V2_UID_PREFIX}-plm-bom-page`,
    menuSchemaUid: `${WORKBENCH_V2_UID_PREFIX}-plm-bom-menu`,
    title: 'PLM 物料与 BOM',
    icon: 'DatabaseOutlined',
    description: '多级 EBOM / 红线对比定制视图 + 2.7 万条 SAP 物料原生主数据表',
    enableTabs: true,
    tabs: [
      {
        key: 'rd-v2-plm-bom-ebom',
        schemaUid: `${WORKBENCH_V2_UID_PREFIX}-plm-bom-tab-ebom`,
        title: '多级 EBOM 与红线对比',
        icon: 'PartitionOutlined',
        rows: [
          buildCustomReactBlockRow(
            `${WORKBENCH_V2_UID_PREFIX}-plm-bom-ebom-blk`,
            'RdPlmBlock',
            'PLM 多级 EBOM 与版本红线对比',
          ),
        ],
      },
      {
        key: 'rd-v2-plm-bom-parts',
        schemaUid: `${WORKBENCH_V2_UID_PREFIX}-plm-bom-tab-parts`,
        title: '2.7 万物料主数据表',
        icon: 'TableOutlined',
        rows: [
          buildNativeTableBlockRow({
            uidBase: `${WORKBENCH_V2_UID_PREFIX}-plm-parts-table-blk`,
            collection: 'rd_plm_parts',
            title: 'PLM 物料主数据（支持 9001/9006/9003/9004 筛选与导出）',
            columns: [
              'sap_code',
              'name',
              'product_type',
              'rev',
              'lifecycle',
              'reuse_grade',
              'has_bom',
              'tool',
              'owner_name',
              'data_source',
            ],
            detailFields: [
              'sap_code',
              'name',
              'product_type',
              'product_group',
              'rev',
              'lifecycle',
              'reuse_grade',
              'has_bom',
              'tool',
              'category',
              'lock_status',
              'sap_sync_status',
              'owner_name',
              'unit',
              'base_unit',
              'spec',
              'sap_changed_at',
              'data_source',
            ],
            defaultSort: ['-has_bom', 'sap_code'],
            pageSize: 25,
          }),
        ],
      },
    ],
  },

  // 5. PLM 变更管理 (rd-v2-plm-change)
  {
    key: 'rd-v2-plm-change',
    schemaUid: `${WORKBENCH_V2_UID_PREFIX}-plm-change-page`,
    menuSchemaUid: `${WORKBENCH_V2_UID_PREFIX}-plm-change-menu`,
    title: 'PLM 变更管理',
    icon: 'SwapOutlined',
    description: 'ECN 审批看板与清单、ECR 变更申请影响评估台账',
    enableTabs: true,
    tabs: [
      {
        key: 'rd-v2-plm-change-ecn',
        schemaUid: `${WORKBENCH_V2_UID_PREFIX}-plm-change-tab-ecn`,
        title: 'ECN 变更看板',
        icon: 'AppstoreOutlined',
        rows: [
          buildNativeKanbanBlockRow({
            uidBase: `${WORKBENCH_V2_UID_PREFIX}-plm-ecn-kanban-blk`,
            collection: 'rd_plm_ecns',
            title: 'ECN 工程变更状态看板',
            groupField: 'status',
            cardFields: ['ecn_no', 'title', 'owner_name', 'switch_mode', 'sap_sync', 'ecn_date'],
            detailFields: [
              'ecn_no',
              'title',
              'status',
              'source_ecr_no',
              'owner_name',
              'tool',
              'ecn_date',
              'switch_mode',
              'effective_batch_or_wo',
              'sap_sync',
              'feishu_proj_id',
              'feishu_link',
              'closed_verified_at',
            ],
          }),
          buildNativeTableBlockRow({
            uidBase: `${WORKBENCH_V2_UID_PREFIX}-plm-ecn-table-blk`,
            collection: 'rd_plm_ecns',
            title: 'ECN 变更单明细台账',
            columns: [
              'ecn_no',
              'title',
              'status',
              'source_ecr_no',
              'owner_name',
              'switch_mode',
              'effective_batch_or_wo',
              'sap_sync',
              'ecn_date',
            ],
            detailFields: [
              'ecn_no',
              'title',
              'status',
              'source_ecr_no',
              'owner_name',
              'tool',
              'ecn_date',
              'switch_mode',
              'effective_batch_or_wo',
              'sap_sync',
              'feishu_proj_id',
              'feishu_link',
              'closed_verified_at',
            ],
            defaultSort: ['-id'],
            pageSize: 20,
          }),
        ],
      },
      {
        key: 'rd-v2-plm-change-ecr',
        schemaUid: `${WORKBENCH_V2_UID_PREFIX}-plm-change-tab-ecr`,
        title: 'ECR 变更申请',
        icon: 'FileSearchOutlined',
        rows: [
          buildNativeTableBlockRow({
            uidBase: `${WORKBENCH_V2_UID_PREFIX}-plm-ecr-table-blk`,
            collection: 'rd_plm_ecrs',
            title: 'ECR 工程变更前置评估台账',
            columns: [
              'ecr_no',
              'title',
              'reason_type',
              'status',
              'safety_impact_flag',
              'mold_cost_est',
              'obsolete_stock_est',
              'cycle_days_est',
              'applicant',
              'converted_ecn_no',
            ],
            detailFields: [
              'ecr_no',
              'title',
              'reason_type',
              'status',
              'safety_impact_flag',
              'mold_cost_est',
              'obsolete_stock_est',
              'cycle_days_est',
              'applicant',
              'evaluator',
              'converted_ecn_no',
              'eval_note',
              'created_at',
            ],
            defaultSort: ['-id'],
            pageSize: 20,
          }),
        ],
      },
    ],
  },

  // 6. PLM 质量与合规 (rd-v2-plm-quality)
  {
    key: 'rd-v2-plm-quality',
    schemaUid: `${WORKBENCH_V2_UID_PREFIX}-plm-quality-page`,
    menuSchemaUid: `${WORKBENCH_V2_UID_PREFIX}-plm-quality-menu`,
    title: 'PLM 质量与合规',
    icon: 'SafetyCertificateOutlined',
    description: 'DVT 质量缺陷 CAPA 看板、防爆安规认证到期日历、需求追踪 RTM & 二供 AVL',
    enableTabs: true,
    tabs: [
      {
        key: 'rd-v2-plm-quality-capa',
        schemaUid: `${WORKBENCH_V2_UID_PREFIX}-plm-quality-tab-capa`,
        title: 'DVT 质量缺陷看板',
        icon: 'BugOutlined',
        rows: [
          buildNativeEChartsBlockRow({
            uidBase: `${WORKBENCH_V2_UID_PREFIX}-plm-quality-severity-chart`,
            collection: 'rd_plm_quality_issues',
            title: 'DVT 质量缺陷严重等级分布（ECharts）',
            dimensionField: 'severity',
            dimensionAlias: '严重等级',
            measureAlias: '缺陷数量',
            chartType: 'pie',
          }),
          buildNativeKanbanBlockRow({
            uidBase: `${WORKBENCH_V2_UID_PREFIX}-plm-quality-kanban-blk`,
            collection: 'rd_plm_quality_issues',
            title: 'DVT 质量缺陷与 CAPA 状态看板',
            groupField: 'status',
            cardFields: ['issue_no', 'title', 'severity', 'stage', 'material', 'owner_name'],
            detailFields: [
              'issue_no',
              'title',
              'stage',
              'severity',
              'status',
              'material',
              'project_work_item_id',
              'owner_name',
              'root_cause',
              'capa_action',
              'linked_ecr_no',
              'linked_ecn_no',
              'resolved_rev',
              'created_at',
              'closed_at',
            ],
          }),
        ],
      },
      {
        key: 'rd-v2-plm-quality-certs',
        schemaUid: `${WORKBENCH_V2_UID_PREFIX}-plm-quality-tab-certs`,
        title: '防爆安规认证日历',
        icon: 'CalendarOutlined',
        rows: [
          buildNativeCalendarBlockRow({
            uidBase: `${WORKBENCH_V2_UID_PREFIX}-plm-certs-calendar-blk`,
            collection: 'rd_plm_compliance_certs',
            title: '防爆与安规认证到期日历（按 expires_at）',
            titleField: 'cert_no',
            startField: 'expires_at',
            endField: 'expires_at',
            detailFields: [
              'cert_no',
              'cert_type',
              'material',
              'product_name',
              'authority',
              'safety_critical',
              'status',
              'issued_at',
              'expires_at',
              'file_id',
              'note',
            ],
          }),
          buildNativeTableBlockRow({
            uidBase: `${WORKBENCH_V2_UID_PREFIX}-plm-certs-table-blk`,
            collection: 'rd_plm_compliance_certs',
            title: '防爆与安规认证清单',
            columns: [
              'cert_no',
              'cert_type',
              'material',
              'product_name',
              'authority',
              'safety_critical',
              'status',
              'expires_at',
            ],
            detailFields: [
              'cert_no',
              'cert_type',
              'material',
              'product_name',
              'authority',
              'safety_critical',
              'status',
              'issued_at',
              'expires_at',
              'file_id',
              'note',
            ],
            defaultSort: ['expires_at'],
            pageSize: 20,
          }),
        ],
      },
      {
        key: 'rd-v2-plm-quality-rtm',
        schemaUid: `${WORKBENCH_V2_UID_PREFIX}-plm-quality-tab-rtm`,
        title: '需求追踪 RTM & 二供 AVL',
        icon: 'CheckSquareOutlined',
        rows: [
          buildNativeTableBlockRow({
            uidBase: `${WORKBENCH_V2_UID_PREFIX}-plm-req-table-blk`,
            collection: 'rd_plm_requirements',
            title: '需求追踪矩阵 RTM 与二供 AVL 验证台账',
            columns: [
              'req_no',
              'record_type',
              'product_id',
              'material',
              'title',
              'test_result',
              'status',
              'supplier_name',
              'mpn',
              'owner_name',
            ],
            detailFields: [
              'req_no',
              'record_type',
              'product_id',
              'material',
              'title',
              'category',
              'spec_target',
              'design_ref',
              'test_case_ref',
              'test_result',
              'supplier_name',
              'mpn',
              'status',
              'owner_name',
              'note',
              'updated_at',
            ],
            defaultSort: ['-id'],
            pageSize: 20,
          }),
        ],
      },
    ],
  },

  // 7. PLM 图档与 SAP (rd-v2-plm-vault-sap)
  {
    key: 'rd-v2-plm-vault-sap',
    schemaUid: `${WORKBENCH_V2_UID_PREFIX}-plm-vault-sap-page`,
    menuSchemaUid: `${WORKBENCH_V2_UID_PREFIX}-plm-vault-sap-menu`,
    title: 'PLM 图档与 SAP',
    icon: 'CloudUploadOutlined',
    description: '受控电子仓、供应商外发受控包及 SAP 同步预检队列',
    enableTabs: true,
    tabs: [
      {
        key: 'rd-v2-plm-vault-files',
        schemaUid: `${WORKBENCH_V2_UID_PREFIX}-plm-vault-tab-files`,
        title: '受控电子仓',
        icon: 'FolderOpenOutlined',
        rows: [
          buildNativeTableBlockRow({
            uidBase: `${WORKBENCH_V2_UID_PREFIX}-plm-files-table-blk`,
            collection: 'rd_plm_files',
            title: 'PLM 受控电子仓图档清单',
            columns: [
              'file_id',
              'sap_code',
              'file_name',
              'file_category',
              'version',
              'lifecycle',
              'sha256',
              'uploaded_by',
              'uploaded_at',
            ],
            detailFields: [
              'file_id',
              'sap_code',
              'file_name',
              'file_category',
              'cad_tool',
              'version',
              'mime_type',
              'size_bytes',
              'sha256',
              'lifecycle',
              'uploaded_by',
              'uploaded_at',
              'note',
            ],
            defaultSort: ['-uploaded_at'],
            pageSize: 20,
          }),
        ],
      },
      {
        key: 'rd-v2-plm-vault-packages',
        schemaUid: `${WORKBENCH_V2_UID_PREFIX}-plm-vault-tab-packages`,
        title: '供应商外发包',
        icon: 'SendOutlined',
        rows: [
          buildNativeTableBlockRow({
            uidBase: `${WORKBENCH_V2_UID_PREFIX}-plm-pkgs-table-blk`,
            collection: 'rd_plm_release_packages',
            title: '供应商外发受控包审计台账',
            columns: [
              'pkg_no',
              'supplier_name',
              'status',
              'download_count',
              'max_downloads',
              'expires_at',
              'created_by',
              'created_at',
            ],
            detailFields: [
              'pkg_no',
              'supplier_name',
              'status',
              'watermark_text',
              'download_count',
              'max_downloads',
              'expires_at',
              'created_by',
              'created_at',
            ],
            defaultSort: ['-created_at'],
            pageSize: 20,
          }),
        ],
      },
      {
        key: 'rd-v2-plm-vault-sap-jobs',
        schemaUid: `${WORKBENCH_V2_UID_PREFIX}-plm-vault-tab-sap-jobs`,
        title: 'SAP 同步与预检队列',
        icon: 'SyncOutlined',
        rows: [
          buildNativeTableBlockRow({
            uidBase: `${WORKBENCH_V2_UID_PREFIX}-plm-sap-jobs-table-blk`,
            collection: 'rd_plm_sap_jobs',
            title: 'SAP 同步与 Dry-Run 预检队列',
            columns: [
              'job_no',
              'target_type',
              'target_id',
              'target_label',
              'mode',
              'status',
              'passed',
              'sap_doc_no',
              'requested_by',
              'requested_at',
            ],
            detailFields: [
              'job_no',
              'target_type',
              'target_id',
              'target_label',
              'mode',
              'status',
              'passed',
              'sap_doc_no',
              'requested_by',
              'requested_at',
              'completed_at',
              'message',
            ],
            defaultSort: ['-requested_at'],
            pageSize: 20,
          }),
        ],
      },
    ],
  },
] as const;

export const WORKBENCH_V2_MENU_GROUP: WorkbenchMenuGroupDefinition = {
  key: 'rd-v2-workbench',
  schemaUid: WORKBENCH_V2_GROUP_UID,
  title: WORKBENCH_V2_GROUP_TITLE,
  icon: 'AppstoreOutlined',
  pages: [...WORKBENCH_V2_PAGES],
};

/**
 * Recursively collects every `x-uid` inside a UI schema tree.
 */
export function collectSchemaUids(node: NocoBaseUiSchemaNode, acc: string[] = []): string[] {
  if (node['x-uid']) {
    acc.push(node['x-uid']);
  }
  if (node.properties) {
    for (const child of Object.values(node.properties)) {
      collectSchemaUids(child, acc);
    }
  }
  return acc;
}

/**
 * Recursively collects every `x-collection-field` reference inside a UI schema tree.
 */
export function collectCollectionFields(node: NocoBaseUiSchemaNode, acc: string[] = []): string[] {
  if (node['x-collection-field']) {
    acc.push(node['x-collection-field']);
  }
  if (node.properties) {
    for (const child of Object.values(node.properties)) {
      collectCollectionFields(child, acc);
    }
  }
  return acc;
}

/**
 * Returns every deterministic route/grid `schemaUid` owned by Workbench 2.0.
 */
export function listOwnedWorkbenchSchemaUids(): string[] {
  const uids: string[] = [WORKBENCH_V2_MENU_GROUP.schemaUid];
  for (const page of WORKBENCH_V2_MENU_GROUP.pages) {
    uids.push(page.schemaUid);
    if (page.gridUid) {
      uids.push(page.gridUid);
    }
    if (page.tabs) {
      for (const tab of page.tabs) {
        uids.push(tab.schemaUid);
      }
    }
  }
  return uids;
}
