// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createGateway } from '../../src/api/gateway';
import { parseBoardsFile, serializeBoards } from '../../src/config-store/boards';
import { compileReport, computeVisual, describeBoard, loadSchema, reportHint, runDataset, type DatasetDef, type KpiData } from '../../src/engine';
import { demoBoard } from '../../src/ui/demo-board';
import { planned } from './plan-helper';

const TODAY = '2026-12-01';

describe('demo report', async () => {
  const gateway = createGateway({ asOf: TODAY, seed: 1, transport: 'offline' });
  const schema = await loadSchema(gateway);
  const board = demoBoard(schema);

  it('is a valid board of report visuals only, and survives a board file', () => {
    expect(describeBoard(board, () => undefined)).toEqual([]);
    expect(board.tabs.flatMap((t) => t.visuals).every((v) => v.report && v.dataset === '')).toBe(true);
    expect(parseBoardsFile(serializeBoards([board], [])).boards[0]).toEqual(board);
  });

  it('every visual is complete and shows data from the synthetic set', async () => {
    const kpis = new Map<string, unknown>();
    for (const v of board.tabs.flatMap((t) => t.visuals)) {
      const c = compileReport(v, schema, () => undefined);
      expect(c.problems, v.title).toEqual([]);
      expect(reportHint(v), v.title).toBeUndefined();
      const result = await runDataset(gateway, schema, c.dataset as DatasetDef, { today: TODAY, ...planned(v, c, schema, TODAY) });
      const data = computeVisual(c.visual, result, { today: TODAY });
      expect(data.rows.length, v.title).toBeGreaterThan(0);
      if (data.kind === 'kpi') kpis.set(v.title, (data as KpiData).value);
    }
    expect(kpis.get('Overdue Issues') as number).toBeLessThan(kpis.get('Open Issues') as number);
    expect(kpis.get('Open Issues without a Change Action') as number).toBeLessThan(kpis.get('Open Issues') as number);
    expect(gateway.log.all().filter((e) => e.outcome !== 'ok')).toEqual([]);
  });
});
