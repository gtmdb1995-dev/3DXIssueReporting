// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { ChartData } from '../../src/engine';
import { chartOption, colorFor, escapeHtml, OTHER_COLOR, SERIES_COLORS } from '../../src/ui/boards/chart-option';

const data = (over: Partial<ChartData>): ChartData => ({
  kind: 'chart',
  chart: 'bar',
  rows: [],
  table: { columns: [], rows: [] },
  applied: [],
  skipped: [],
  categories: ['Draft', 'Active'],
  categoryLabel: 'State',
  series: [{ id: 'count', label: 'Count', measureId: 'count', values: [1, 2] }],
  ...over,
});
type Series = { type: string; name: string; color: string; stack?: string; data: unknown[]; itemStyle?: { borderRadius?: unknown } };
const seriesOf = (o: unknown) => (o as { series: Series[] }).series;

describe('chartOption', () => {
  it('bars label every category; many categories turn; lines may skip labels', () => {
    const label = (o: unknown) => (o as { xAxis: { axisLabel: Record<string, unknown> } }).xAxis.axisLabel;
    expect(label(chartOption(data({})))).toMatchObject({ interval: 0, overflow: 'truncate' });
    expect(label(chartOption(data({})))).not.toHaveProperty('rotate');
    const many = Array.from({ length: 8 }, (_, i) => `C${i}`);
    expect(label(chartOption(data({ categories: many, series: [{ id: 'c', label: 'c', measureId: 'c', values: many.map(() => 1) }] })))).toMatchObject({ rotate: 30 });
    expect(label(chartOption(data({ chart: 'line' })))).toMatchObject({ hideOverlap: true });
  });

  it('a single bar series has no legend and uses the first colour', () => {
    const o = chartOption(data({})) as { legend?: unknown };
    expect(o.legend).toBeUndefined();
    expect(seriesOf(o)[0]).toMatchObject({ type: 'bar', color: SERIES_COLORS[0], data: [1, 2] });
  });

  it('stacked series keep the colour of their value when a filter removes another', () => {
    const all = data({
      chart: 'stackedBar',
      series: [
        { id: 'c:Low', label: 'Low', measureId: 'c', pivotKey: 'Low', values: [1, 1] },
        { id: 'c:High', label: 'High', measureId: 'c', pivotKey: 'High', values: [1, 1] },
      ],
    });
    const ctx = { seriesValues: ['Low', 'Medium', 'High'] };
    const o = chartOption(all, ctx) as { legend?: unknown };
    expect(o.legend).toBeDefined();
    expect(seriesOf(o).map((s) => [s.color, s.stack])).toEqual([
      [SERIES_COLORS[0], 'total'],
      [SERIES_COLORS[2], 'total'],
    ]);
    // Only the top segment is rounded.
    expect(seriesOf(o).map((s) => s.itemStyle?.borderRadius)).toEqual([0, [4, 4, 0, 0]]);
    const filtered = chartOption(data({ chart: 'stackedBar', series: [all.series[1] as ChartData['series'][number]] }), ctx);
    expect(seriesOf(filtered)[0]?.color).toBe(SERIES_COLORS[2]);
  });

  it('a line chart uses an axis tooltip and 2px lines', () => {
    const o = chartOption(data({ chart: 'line' })) as { tooltip: { trigger: string } };
    expect(o.tooltip.trigger).toBe('axis');
    expect(seriesOf(o)[0]).toMatchObject({ type: 'line', lineStyle: { width: 2 }, symbolSize: 8 });
  });

  it('donut slices are coloured by value', () => {
    const o = chartOption(data({ chart: 'donut' }), { categoryValues: ['Draft', 'Active', 'Closed'] });
    const slices = (seriesOf(o)[0]?.data ?? []) as { name: string; itemStyle: { color: string } }[];
    expect(slices.map((s) => [s.name, s.itemStyle.color])).toEqual([
      ['Draft', SERIES_COLORS[0]],
      ['Active', SERIES_COLORS[1]],
    ]);
  });

  it('escapes data in tooltips (they are HTML)', () => {
    const o = chartOption(data({ categories: ['<img src=x onerror=alert(1)>'] })) as { tooltip: { formatter: (p: unknown) => string } };
    const html = o.tooltip.formatter({ name: '<img src=x onerror=alert(1)>', seriesName: '<b>', value: 3 });
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(escapeHtml(`"'&`)).toBe('&quot;&#39;&amp;');
  });

  it('values past eight colours fold to grey', () => {
    const known = Array.from({ length: 9 }, (_, i) => `v${i}`);
    expect(colorFor('v8', known, [])).toBe(OTHER_COLOR);
    expect(colorFor('new', ['a'], ['a', 'new'])).toBe(SERIES_COLORS[1]);
  });
});
