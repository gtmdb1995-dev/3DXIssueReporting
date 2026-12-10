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

type VisualMaker = (id: string, title: string, kind: VisualKind, report: Partial<ReportSpec> & { concept: string }, extra?: Partial<VisualDef> & { size?: VisualSize }) => VisualDef;

function visualMaker(schema: SchemaResponse): VisualMaker {
  return (id: string, title: string, kind: VisualKind, report: Partial<ReportSpec> & { concept: string }, extra: Partial<VisualDef> & { size?: VisualSize } = {}): VisualDef => {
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
}

export function demoBoard(schema: SchemaResponse): BoardDef {
  const visual = visualMaker(schema);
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

export const SPACE_DEMO_BOARD_ID = 'demo-spaces';

const NOT_IMPLEMENTED: ReportFilter = { field: 'implementRelation_name', op: 'empty' };
const HAS_SPACE: ReportFilter = { field: 'spaceAssignment_name', op: 'notEmpty' };

/**
 * A ready-made demo report on the space relations (logical intended space and intended part
 * against the physical placement), built only from report visuals. Fields reach at most two
 * relations deep, so "physical space vs. intended space" starts from the physical part: its
 * volume's design space against the intended space of the logical part that it implements.
 */
export function spaceDemoBoard(schema: SchemaResponse): BoardDef {
  const visual = visualMaker(schema);
  return {
    schemaVersion: 1,
    id: SPACE_DEMO_BOARD_ID,
    name: 'Demo: Space relations',
    filters: [{ field: 'state', label: 'Maturity State', values: [] }],
    tabs: [
      {
        id: 'tab1',
        name: 'Logical design',
        visuals: [
          visual('s1', 'Logical parts', 'kpi', { concept: 'LogicalPart', values: COUNT }),
          visual('s2', 'Without intended space', 'kpi', { concept: 'LogicalPart', values: COUNT, filters: [{ field: 'spaceAssignment_name', op: 'empty' }] }),
          visual('s3', 'Without intended catalog part', 'kpi', { concept: 'LogicalPart', values: COUNT, filters: [{ field: 'intendedPart_name', op: 'empty' }] }),
          visual('s4', 'Not implemented in the physical design', 'kpi', { concept: 'LogicalPart', values: COUNT, filters: [NOT_IMPLEMENTED] }),
          visual('s5', 'Logical parts per intended space, by system', 'stackedBar', { concept: 'LogicalPart', axis: [{ field: 'spaceAssignment_title' }], legend: { field: 'inSystem_systemCode' }, values: COUNT }, { size: 'xl' }),
          visual('s6', 'Logical parts by kind', 'donut', { concept: 'LogicalPart', axis: [{ field: 'kind' }], values: COUNT }),
          visual('s7', 'Intended catalog parts', 'bar', { concept: 'LogicalPart', axis: [{ field: 'intendedPart_title' }], values: COUNT, filters: [{ field: 'intendedPart_name', op: 'notEmpty' }] }),
        ],
      },
      {
        id: 'tab2',
        name: 'Physical placement',
        visuals: [
          visual('s8', 'Physical parts', 'kpi', { concept: 'PhysicalPart', values: COUNT }),
          visual('s9', 'Physical parts under no volume', 'kpi', { concept: 'PhysicalPart', values: COUNT, filters: [{ field: 'inVolume_name', op: 'empty' }] }),
          visual('s10', 'Physical parts without implement relation', 'kpi', { concept: 'PhysicalPart', values: COUNT, filters: [{ field: 'implementRelationOf_name', op: 'empty' }] }),
          visual(
            's11',
            'Intended space (logical) × actual space (physical)',
            'pivot',
            { concept: 'PhysicalPart', axis: [{ field: 'implementRelationOf_spaceAssignment_title' }], legend: { field: 'inVolume_volumeSpace_title' }, values: COUNT, filters: [{ field: 'implementRelationOf_name', op: 'notEmpty' }] },
            { size: 'xl' },
          ),
          visual('s12', 'Physical parts per volume', 'bar', { concept: 'PhysicalPart', axis: [{ field: 'inVolume_title' }], values: COUNT, filters: [{ field: 'inVolume_name', op: 'notEmpty' }] }, { size: 'xl' }),
          visual(
            's13',
            'Physical parts under no volume',
            'table',
            { concept: 'PhysicalPart', columns: ['name', 'title', 'state', 'implementRelationOf_inSystem_systemCode', 'implementRelationOf_spaceAssignment_title'], filters: [{ field: 'inVolume_name', op: 'empty' }] },
            { sort: { field: 'name', direction: 'asc' }, limit: 200 },
          ),
        ],
      },
      {
        id: 'tab3',
        name: 'To place',
        visuals: [
          visual('s14', 'Without implement relation (to place or to link)', 'kpi', { concept: 'LogicalPart', values: COUNT, filters: [NOT_IMPLEMENTED, HAS_SPACE] }),
          visual('s15', 'Without implement relation, per intended space and system', 'stackedBar', { concept: 'LogicalPart', axis: [{ field: 'spaceAssignment_title' }], legend: { field: 'inSystem_systemCode' }, values: COUNT, filters: [NOT_IMPLEMENTED, HAS_SPACE] }, { size: 'xl' }),
          visual(
            's16',
            'Without implement relation, with their intended catalog part',
            'table',
            { concept: 'LogicalPart', columns: ['name', 'title', 'inSystem_systemCode', 'spaceAssignment_title', 'intendedPart_name', 'intendedPart_title', 'intendedPart_revision'], filters: [NOT_IMPLEMENTED, HAS_SPACE] },
            { sort: { field: 'name', direction: 'asc' }, limit: 300 },
          ),
        ],
      },
    ],
  };
}
