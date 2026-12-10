/**
 * "Start from a question": ready-made visuals for people who do not build reports every day. Each
 * question is an ordinary report visual (wells, filters), so after one click the user sees a
 * finished visual and can still change anything in the editor. Pure data and functions.
 */
import type { SchemaResponse } from '../api/types';
import type { ReportFilter } from './filters';
import { compileReport, reportFields, type ReportSpec } from './report';
import { defaultSize, type SortSpec, type VisualDef, type VisualKind } from './visual';
import type { DatasetDef } from './dataset';

export interface Question {
  readonly id: string;
  /** The question as a user would ask it; also the visual's title. */
  readonly text: string;
  /** One line under it: what you get. */
  readonly answer: string;
  readonly kind: VisualKind;
  readonly report: ReportSpec;
  readonly sort?: SortSpec;
  readonly limit?: number;
}

const COUNT = [{ id: 'm1', op: 'count' as const }];
const open = (concept: string): ReportFilter => ({ field: 'state', op: 'notIn', values: concept === 'Issue' ? ['Closed'] : ['Complete'] });
const overdue: ReportFilter = { field: 'dueDate', op: 'beforeToday' };
const spec = (concept: string, part: Partial<ReportSpec>): ReportSpec => ({ concept, axis: [], values: [], filters: [], columns: [], ...part });

/** The questions, in the order they are offered. Only those whose fields exist are shown. */
export const QUESTIONS: readonly Question[] = [
  { id: 'openIssues', text: 'How many Issues are open?', answer: 'One number', kind: 'kpi', report: spec('Issue', { values: COUNT, filters: [open('Issue')] }) },
  {
    id: 'openIssuesByState',
    text: 'Open Issues per maturity state',
    answer: 'Bar chart',
    kind: 'bar',
    report: spec('Issue', { axis: [{ field: 'state' }], values: COUNT, filters: [open('Issue')] }),
  },
  {
    id: 'overdueIssuesByOwner',
    text: 'Who has overdue Issues?',
    answer: 'Bar chart: overdue Issues per owner',
    kind: 'bar',
    report: spec('Issue', { axis: [{ field: 'owner' }], values: COUNT, filters: [open('Issue'), overdue] }),
  },
  {
    id: 'openIssuesByPriority',
    text: 'Open Issues by priority',
    answer: 'Donut',
    kind: 'donut',
    report: spec('Issue', { axis: [{ field: 'priority' }], values: COUNT, filters: [open('Issue')] }),
  },
  {
    id: 'issuesPerMonth',
    text: 'How many Issues are created each month?',
    answer: 'Line over time',
    kind: 'line',
    report: spec('Issue', { axis: [{ field: 'created', bucket: 'month' }], values: COUNT }),
  },
  {
    id: 'overdueIssueList',
    text: 'Which Issues are overdue?',
    answer: 'List, oldest due date first',
    kind: 'table',
    report: spec('Issue', { columns: ['name', 'title', 'state', 'priority', 'owner', 'dueDate'], filters: [open('Issue'), overdue] }),
    sort: { field: 'dueDate', direction: 'asc' },
    limit: 200,
  },
  {
    id: 'issuesWithoutCa',
    text: 'Which open Issues have no Change Action yet?',
    answer: 'List',
    kind: 'table',
    report: spec('Issue', { columns: ['name', 'title', 'state', 'owner', 'created'], filters: [open('Issue'), { field: 'resolvedBy_name', op: 'empty' }] }),
    sort: { field: 'created', direction: 'asc' },
    limit: 200,
  },
  {
    id: 'openCasByState',
    text: 'Open Change Actions per maturity state',
    answer: 'Bar chart',
    kind: 'bar',
    report: spec('ChangeAction', { axis: [{ field: 'state' }], values: COUNT, filters: [open('ChangeAction')] }),
  },
  {
    id: 'lateCaList',
    text: 'Which Change Actions are late?',
    answer: 'List, oldest due date first',
    kind: 'table',
    report: spec('ChangeAction', { columns: ['name', 'title', 'state', 'responsible', 'dueDate'], filters: [open('ChangeAction'), overdue] }),
    sort: { field: 'dueDate', direction: 'asc' },
    limit: 200,
  },
  {
    id: 'casByResponsible',
    text: 'How much open change work does each person have?',
    answer: 'Bar chart: open Change Actions per responsible, by state',
    kind: 'stackedBar',
    report: spec('ChangeAction', { axis: [{ field: 'responsible' }], legend: { field: 'state' }, values: COUNT, filters: [open('ChangeAction')] }),
  },
];

/** The questions that work on this schema: their object type exists and every field they use is known. */
export function questionsFor(schema: SchemaResponse): Question[] {
  const none = () => undefined as DatasetDef | undefined;
  return QUESTIONS.filter((q) => {
    if (!schema.concepts.some((c) => c.name === q.report.concept)) return false;
    const c = compileReport(visualFromQuestion(q, 'q'), schema, none);
    return c.problems.length === 0 && reportFields(q.report).length > 0;
  });
}

/** A new visual that answers the question; compile it (compileReport) before showing it. */
export function visualFromQuestion(q: Question, id: string): VisualDef {
  return {
    id,
    title: q.text,
    kind: q.kind,
    dataset: '',
    groupBy: [],
    measures: [],
    columns: [],
    size: q.kind === 'table' ? 'xl' : defaultSize(q.kind),
    report: q.report,
    ...(q.sort ? { sort: q.sort } : {}),
    ...(q.limit ? { limit: q.limit } : {}),
  };
}
