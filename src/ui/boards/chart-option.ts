/** Turns computed chart data into an ECharts option. Pure, so it is unit-tested. */
import { OTHER_KEY, type ChartData } from '../../engine';
import type { ChartOption } from './echarts';

/**
 * Categorical palette in fixed order (validated reference palette, light mode). Colour follows
 * the value, not its rank: a value keeps its colour when a filter removes others.
 */
export const SERIES_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'] as const;
export const OTHER_COLOR = '#9c9c9c';
const TEXT = '#191919';
const TEXT_2 = '#666666';
const GRID = '#ececec';
const AXIS = '#c4c4c4';
const SURFACE = '#ffffff';
export const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/**
 * Colour of a value: its position among all known values of the field (enum order), so it is
 * stable; values outside that list follow in order of appearance. Past 8: grey.
 */
export function colorFor(key: string, known: readonly string[], seen: readonly string[]): string {
  if (key === OTHER_KEY) return OTHER_COLOR; // "Other" (Top N) is always grey
  let i = known.indexOf(key);
  if (i < 0) i = known.length + seen.filter((k) => !known.includes(k)).indexOf(key);
  return SERIES_COLORS[i] ?? OTHER_COLOR;
}

export interface OptionContext {
  /** All values of the category field (donut slices) and of the series field, when known. */
  readonly categoryValues?: readonly string[];
  readonly seriesValues?: readonly string[];
}

const fmt = (v: unknown) => (typeof v === 'number' ? v.toLocaleString() : v === null || v === undefined ? '–' : String(v));

interface TipParam {
  marker?: string;
  seriesName?: string;
  name?: string;
  value?: unknown;
  percent?: number;
}

/** Tooltips are HTML in ECharts, so every text from the data is escaped here. */
function tooltip(params: TipParam | TipParam[]): string {
  const list = Array.isArray(params) ? params : [params];
  const head = escapeHtml(String(list[0]?.name ?? ''));
  const lines = list.map((p) => {
    const pct = typeof p.percent === 'number' ? ` (${p.percent}%)` : '';
    return `${p.marker ?? ''}${escapeHtml(String(p.seriesName ?? ''))} <b>${escapeHtml(fmt(p.value))}</b>${pct}`;
  });
  return `<div style="font-weight:600;margin-bottom:2px">${head}</div>${lines.join('<br>')}`;
}

export function chartOption(data: ChartData, ctx: OptionContext = {}): ChartOption {
  const base = {
    animation: false,
    textStyle: { fontFamily: FONT, color: TEXT },
    backgroundColor: SURFACE,
    tooltip: {
      trigger: data.chart === 'line' ? 'axis' : 'item',
      formatter: tooltip,
      confine: true,
      textStyle: { color: TEXT, fontFamily: FONT, fontSize: 12 },
      ...(data.chart === 'line' ? { axisPointer: { type: 'line', lineStyle: { color: AXIS } } } : {}),
    },
  };

  if (data.chart === 'donut') {
    const s = data.series[0];
    return {
      ...base,
      series: [
        {
          type: 'pie',
          name: s?.label ?? '',
          radius: ['48%', '72%'],
          center: ['50%', '54%'],
          avoidLabelOverlap: true,
          itemStyle: { borderColor: SURFACE, borderWidth: 2, borderRadius: 4 },
          label: { color: TEXT, formatter: (p: { name: string; value: number }) => `${p.name}: ${fmt(p.value)}` },
          labelLine: { lineStyle: { color: AXIS } },
          data: data.categories.map((c, i) => ({
            name: c,
            value: s?.values[i] ?? 0,
            itemStyle: { color: colorFor(c, ctx.categoryValues ?? [], data.categories) },
          })),
        },
      ],
    };
  }

  const keys = data.series.map((s) => s.pivotKey ?? s.id);
  const known = data.series.some((s) => s.pivotKey !== undefined) ? (ctx.seriesValues ?? []) : [];
  const stacked = data.chart === 'stackedBar';
  const many = data.series.length > 1;
  const last = data.series.length - 1;
  return {
    ...base,
    grid: { left: 8, right: 16, top: many ? 36 : 12, bottom: 8, containLabel: true },
    ...(many ? { legend: { top: 0, type: 'scroll', icon: 'roundRect', itemWidth: 12, itemHeight: 12, textStyle: { color: TEXT } } } : {}),
    xAxis: {
      type: 'category',
      data: [...data.categories],
      axisTick: { show: false },
      axisLine: { lineStyle: { color: AXIS } },
      // Bars: every category gets its label (shortened, turned when there are many). Lines: time,
      // where skipping labels that overlap reads fine.
      axisLabel:
        data.chart === 'line'
          ? { color: TEXT_2, hideOverlap: true }
          : { color: TEXT_2, interval: 0, overflow: 'truncate', width: data.categories.length > 6 ? 90 : 120, ...(data.categories.length > 6 ? { rotate: 30 } : {}) },
    },
    yAxis: {
      type: 'value',
      minInterval: 1,
      splitLine: { lineStyle: { color: GRID } },
      axisLabel: { color: TEXT_2 },
    },
    series: data.series.map((s, i) => {
      const color = known.length || s.pivotKey !== undefined ? colorFor(keys[i] as string, known, keys) : (SERIES_COLORS[i] ?? OTHER_COLOR);
      if (data.chart === 'line') {
        return {
          type: 'line',
          name: s.label,
          data: [...s.values],
          color,
          lineStyle: { width: 2 },
          symbol: 'circle',
          symbolSize: 8,
          showSymbol: data.categories.length <= 24,
          itemStyle: { borderColor: SURFACE, borderWidth: 2 },
        };
      }
      return {
        type: 'bar',
        name: s.label,
        data: [...s.values],
        color,
        barMaxWidth: 44,
        ...(stacked ? { stack: 'total' } : { barGap: '8%' }),
        itemStyle: {
          // Rounded only at the data end; a thin surface line separates stacked segments.
          borderRadius: !stacked || i === last ? [4, 4, 0, 0] : 0,
          ...(stacked ? { borderColor: SURFACE, borderWidth: 1 } : {}),
        },
        emphasis: { focus: 'series' },
      };
    }),
  };
}
