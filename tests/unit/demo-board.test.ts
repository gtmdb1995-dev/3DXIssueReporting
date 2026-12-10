// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createGateway } from '../../src/api/gateway';
import { parseBoardsFile, serializeBoards } from '../../src/config-store/boards';
import { compileReport, computeVisual, describeBoard, loadSchema, reportHint, runDataset, runSpaceReport, type DatasetDef, type KpiData, type SpaceStatus } from '../../src/engine';
import { demoBoard, spaceDemoBoard } from '../../src/ui/demo-board';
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

describe('space relations demo report', async () => {
  const gateway = createGateway({ asOf: TODAY, seed: 1, transport: 'offline' });
  const schema = await loadSchema(gateway);
  const board = spaceDemoBoard(schema);
  const report = await runSpaceReport(createGateway({ asOf: TODAY, seed: 1, transport: 'offline' }), schema);
  const count = (s: SpaceStatus) => report.rows.filter((r) => r.status === s).length;

  it('is a valid board of report visuals only, and survives a board file', () => {
    expect(describeBoard(board, () => undefined)).toEqual([]);
    expect(board.tabs.flatMap((t) => t.visuals).every((v) => v.report && v.dataset === '')).toBe(true);
    expect(parseBoardsFile(serializeBoards([board], [])).boards[0]).toEqual(board);
  });

  it('every visual shows data, and its numbers match the Spaces tab', async () => {
    const kpis = new Map<string, number>();
    const rowsOf = new Map<string, readonly Record<string, unknown>[]>();
    for (const v of board.tabs.flatMap((t) => t.visuals)) {
      const c = compileReport(v, schema, () => undefined);
      expect(c.problems, v.title).toEqual([]);
      expect(reportHint(v), v.title).toBeUndefined();
      const result = await runDataset(gateway, schema, c.dataset as DatasetDef, { today: TODAY, ...planned(v, c, schema, TODAY) });
      const data = computeVisual(c.visual, result, { today: TODAY });
      expect(data.rows.length, v.title).toBeGreaterThan(0);
      rowsOf.set(v.id, data.rows as readonly Record<string, unknown>[]);
      if (data.kind === 'kpi') kpis.set(v.id, (data as KpiData).value as number);
    }
    expect(kpis.get('s1')).toBe(report.rows.length);
    expect(kpis.get('s2')).toBe(count('noIntendedSpace'));
    expect(kpis.get('s3')).toBe(report.rows.filter((r) => !r.intendedPart).length);
    expect(kpis.get('s9')).toBeGreaterThanOrEqual(count('noVolume'));
    expect(kpis.get('s10')).toBe(count('implementMissing'));
    expect(kpis.get('s14')).toBe(count('notPlaced') + count('implementMissing'));
    // The pivot's rows: intended space (logical) against actual space (physical).
    const pairs = rowsOf.get('s11') ?? [];
    const placed = pairs.filter((r) => r.inVolume_volumeSpace_title && r.inVolume_volumeSpace_title === r.implementRelationOf_spaceAssignment_title).length;
    const wrong = pairs.filter((r) => r.inVolume_volumeSpace_title && r.implementRelationOf_spaceAssignment_title && r.inVolume_volumeSpace_title !== r.implementRelationOf_spaceAssignment_title).length;
    expect(placed).toBe(count('placed'));
    expect(wrong).toBe(count('wrongSpace'));
    expect(gateway.log.all().filter((e) => e.outcome !== 'ok')).toEqual([]);
  });
});
