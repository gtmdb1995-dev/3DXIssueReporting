/**
 * A ready-made demo report on the synthetic data, built only from report visuals (fields in wells,
 * no datasets, no formulas). Offered in offline mode only: its field names are those of the
 * synthetic schema.
 */
import type { SchemaResponse } from '../api/types';
import { compileReport, defaultSize, emptyReport, type BoardDef, type ReportFilter, type ReportSpec, type VisualDef, type VisualKind, type VisualSize } from '../engine';

export const DEMO_BOARD_ID = 'demo';

const OPEN_ISSUE: ReportFilter = { field: 'state', op: 'notIn', values: ['Closed'] };
const OPEN_CA: ReportFilter = { field: 'state', op: 'notIn', values: ['Completed', 'Cancelled'] };
const COUNT = [{ id: 'm1', op: 'count' as const }];

export function demoBoard(schema: SchemaResponse): BoardDef {
  const visual = (id: string, title: string, kind: VisualKind, report: Partial<ReportSpec> & { concept: string }, extra: Partial<VisualDef> & { size?: VisualSize } = {}): VisualDef => {
    const v: VisualDef = {
      id,
      title,
      kind,
      dataset: '',
      groupBy: [],
      measures: [],
      columns: [],
      size: defaultSize(kind),
      ...extra,
      report: { ...emptyReport(report.concept), ...report },
    };
    return compileReport(v, schema, () => undefined).visual;
  };
  return {
    schemaVersion: 1,
    id: DEMO_BOARD_ID,
    name: 'Demo: Issues & Change Actions',
    filters: [{ field: 'owner', label: 'Owner', values: [] }],
    tabs: [
      {
        id: 'tab1',
        name: 'Issues',
        visuals: [
          visual('v1', 'Open Issues', 'kpi', { concept: 'Issue', values: COUNT, filters: [OPEN_ISSUE] }),
          visual('v2', 'Overdue Issues', 'kpi', { concept: 'Issue', values: COUNT, filters: [OPEN_ISSUE, { field: 'dueDate', op: 'beforeToday' }] }),
          visual('v3', 'Open Change Actions', 'kpi', { concept: 'ChangeAction', values: COUNT, filters: [OPEN_CA] }),
          visual('v4', 'Open Issues without a Change Action', 'kpi', { concept: 'Issue', values: COUNT, filters: [OPEN_ISSUE, { field: 'resolvedBy_name', op: 'empty' }] }),
          visual('v5', 'Open Issues by state and priority', 'stackedBar', { concept: 'Issue', axis: [{ field: 'state' }], legend: { field: 'priority' }, values: COUNT, filters: [OPEN_ISSUE] }),
          visual('v6', 'Issues created per month', 'line', { concept: 'Issue', axis: [{ field: 'created', bucket: 'month' }], values: COUNT }),
          visual(
            'v7',
            'Overdue Issues list',
            'table',
            { concept: 'Issue', columns: ['name', 'title', 'priority', 'owner', 'dueDate', 'resolvedBy_name'], filters: [OPEN_ISSUE, { field: 'dueDate', op: 'beforeToday' }] },
            { sort: { field: 'dueDate', direction: 'asc' }, limit: 200 },
          ),
        ],
      },
      {
        id: 'tab2',
        name: 'Change Actions',
        visuals: [
          visual('v8', 'Change Actions by state and severity', 'stackedBar', { concept: 'ChangeAction', axis: [{ field: 'state' }], legend: { field: 'severity' }, values: COUNT }),
          visual('v9', 'Open Change Actions by affected item type', 'donut', { concept: 'ChangeAction', axis: [{ field: 'affectedItem_itemType' }], values: COUNT, filters: [OPEN_CA] }),
          visual('v10', 'Open Change Actions per responsible', 'bar', { concept: 'ChangeAction', axis: [{ field: 'responsible' }], values: COUNT, filters: [OPEN_CA] }, { size: 'xl' }),
        ],
      },
      {
        id: 'tab3',
        name: 'Relations',
        visuals: [
          visual('v11', 'Issue priority × state of the resolving Change Action', 'pivot', { concept: 'Issue', axis: [{ field: 'priority' }], legend: { field: 'resolvedBy_state' }, values: COUNT }),
          visual('v12', 'Total mass of items affected by open Change Actions', 'kpi', { concept: 'ChangeAction', values: [{ id: 'm1', op: 'sum', field: 'affectedItem_mass' }], filters: [OPEN_CA] }),
          visual(
            'v13',
            'Issues and the items their Change Action affects',
            'table',
            { concept: 'Issue', columns: ['name', 'state', 'resolvedBy_name', 'resolvedBy_state', 'resolvedBy_affectedItem_name', 'resolvedBy_affectedItem_itemType'], filters: [OPEN_ISSUE, { field: 'resolvedBy_name', op: 'notEmpty' }] },
            { limit: 300 },
          ),
        ],
      },
    ],
  };
}
