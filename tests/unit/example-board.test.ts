// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createGateway } from '../../src/api/gateway';
import { DataStore } from '../../src/api/transports/offline/store';
import { generateDataSet } from '../../src/api/transports/offline/synthetic/generate';
import { parseBoardsFile } from '../../src/config-store/boards';
import { computeVisual, datasetsOf, describeBoard, loadSchema, runDataset, type DatasetResult, type KpiData, type TableData, type VisualDef } from '../../src/engine';
import { plannedDataset } from './plan-helper';

/** The board the M5 browser test builds in the UI, exported as a file a user can import. */
const TODAY = '2026-12-01';
const file = parseBoardsFile(readFileSync(new URL('../../examples/board-issues-and-cas.json', import.meta.url), 'utf8'));
const board = file.boards[0];

describe('example board (examples/board-issues-and-cas.json)', () => {
  it('holds one board with the datasets it needs', () => {
    expect(file.boards).toHaveLength(1);
    expect(board?.name).toBe('Issues & Change Actions');
    expect(file.datasets.map((d) => d.id).sort()).toEqual(datasetsOf(board as never).sort());
  });

  it('every visual works on the synthetic data, and the KPIs match a direct count', async () => {
    const gateway = createGateway({ asOf: TODAY, seed: 1, transport: 'offline' });
    const schema = await loadSchema(gateway);
    const runs = new Map<string, DatasetResult>();
    const visuals = (board?.tabs ?? []).flatMap((t) => t.visuals) as VisualDef[];
    for (const d of file.datasets) {
      runs.set(d.id, await runDataset(gateway, schema, d, { today: TODAY, ...plannedDataset(d, visuals.filter((v) => v.dataset === d.id), schema, TODAY) }));
    }
    expect(describeBoard(board as never, (id) => runs.get(id)?.fields)).toEqual([]);

    const out = new Map<string, ReturnType<typeof computeVisual>>();
    for (const t of board?.tabs ?? []) for (const v of t.visuals) out.set(v.title, computeVisual(v, runs.get(v.dataset) as DatasetResult, { today: TODAY }));

    const issues = new DataStore(generateDataSet({ asOf: TODAY, seed: 1 })).list('Issue');
    const open = issues.filter((o) => o.attributes.state !== 'Closed');
    const overdue = open.filter((o) => typeof o.attributes.dueDate === 'string' && o.attributes.dueDate < TODAY);
    expect((out.get('Open Issues') as KpiData).value).toBe(open.length);
    expect((out.get('Overdue Issues') as KpiData).value).toBe(overdue.length);
    expect((out.get('Overdue Issues list') as TableData).rows).toHaveLength(overdue.length);
    expect(gateway.log.all().filter((e) => e.outcome === 'rejected')).toEqual([]);
  });
});
