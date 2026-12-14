import { describe, expect, it } from 'vitest';
import { boardSlides, filterLine, pptxParts, toPptx, type Deck, type DeckInput, type DeckVisual } from '../../src/export';
import { columnWidths, formatCell, rowHeight } from '../../src/export/slide-parts';
import { MAX_TABLE_SLIDES, TABLE_ROWS } from '../../src/export/table-slides';
import type { ChartData, KpiData, ResultTable, TableData, VisualDef } from '../../src/engine';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const xml = (parts: ReturnType<typeof pptxParts>, name: string) => {
  const e = parts.find((p) => p.name === name);
  expect(e, name).toBeDefined();
  return new TextDecoder().decode(e?.data);
};
const wellFormed = (s: string) => {
  const doc = new DOMParser().parseFromString(s, 'application/xml');
  expect(doc.getElementsByTagName('parsererror').length).toBe(0);
};

const deck: Deck = {
  title: 'CCB <weekly> & "more"',
  slides: [
    { shapes: [{ kind: 'text', x: 10, y: 10, w: 100, h: 20, paras: [{ text: 'A & B < C\nsecond line', bold: true }] }] },
    {
      shapes: [
        { kind: 'table', x: 10, y: 10, widths: [100, 50], header: ['Name', 'N'], rows: [[{ text: '<x>' }, { text: '3', align: 'r' }]] },
        { kind: 'image', x: 10, y: 100, w: 200, h: 100, png: PNG, alt: 'Chart "1"' },
      ],
    },
  ],
};

describe('PPTX writer', () => {
  const parts = pptxParts(deck);
  const names = parts.map((p) => p.name);

  it('writes every part, well-formed, with escaped text', () => {
    for (const p of parts) if (p.name.endsWith('.xml') || p.name.endsWith('.rels')) wellFormed(new TextDecoder().decode(p.data));
    expect(names).toContain('ppt/slides/slide1.xml');
    expect(names).toContain('ppt/slides/slide2.xml');
    expect(names).toContain('ppt/media/image1.png');
    const s1 = xml(parts, 'ppt/slides/slide1.xml');
    expect(s1).toContain('<a:t>A &amp; B &lt; C</a:t>');
    expect(s1).toContain('<a:t>second line</a:t>');
    expect(names).not.toContain('docProps/core.xml'); // external namespace URLs, see the static scan
  });

  it('declares a content type for every part and resolves every relationship', () => {
    const types = xml(parts, '[Content_Types].xml');
    for (const n of names) {
      if (/\.(rels|png)$/.test(n) || n === '[Content_Types].xml') continue;
      expect(types, n).toContain(`PartName="/${n}"`);
    }
    for (const n of names.filter((x) => x.endsWith('.rels'))) {
      const dir = n.replace(/_rels\/[^/]*\.rels$/, '');
      for (const [, target] of xml(parts, n).matchAll(/Target="([^"]+)"/g)) {
        const parts_ = `${dir}${target}`.split('/');
        const resolved: string[] = [];
        for (const p of parts_) {
          if (p === '..') resolved.pop();
          else if (p) resolved.push(p);
        }
        expect(names, `${n} → ${target}`).toContain(resolved.join('/'));
      }
    }
  });

  it('lists the slides in order and links the picture', () => {
    const pres = xml(parts, 'ppt/presentation.xml');
    expect(pres.match(/<p:sldId /g)?.length).toBe(2);
    expect(pres).toContain('cx="12192000" cy="6858000"'); // 16:9
    expect(xml(parts, 'ppt/slides/_rels/slide2.xml.rels')).toContain('Target="../media/image1.png"');
    expect(xml(parts, 'ppt/slides/slide2.xml')).toContain('descr="Chart &quot;1&quot;"');
  });

  it('gives the same bytes for the same input and starts as a ZIP', () => {
    const a = toPptx(deck);
    expect(Buffer.from(a.subarray(0, 2)).toString()).toBe('PK');
    expect(a).toEqual(toPptx(deck));
  });
});

// ---- board → slides -------------------------------------------------------------------------------

const def = (id: string, kind: VisualDef['kind'], title: string): VisualDef => ({ id, kind, title, dataset: 'd', groupBy: [], measures: [], columns: [], size: 'm' });
const base = { rows: [], applied: [], skipped: [] };
const emptyTable: ResultTable = { columns: [], rows: [] };
const kpi = (value: number, status?: KpiData['status']): KpiData => ({ ...base, table: emptyTable, kind: 'kpi', value, label: 'Count', dataType: 'number', ...(status ? { status } : {}) });
const chart: ChartData = {
  ...base,
  kind: 'chart',
  chart: 'bar',
  categories: ['A', 'B'],
  categoryLabel: 'State',
  series: [{ id: 'n', label: 'Count', measureId: 'n', values: [1, 2] }],
  table: { columns: [{ id: 's', label: 'State', dataType: 'string', role: 'field' }, { id: 'n', label: 'Count', dataType: 'number', role: 'measure' }], rows: [['A', 1], ['B', 2]] },
};
const rowsTable = (n: number): TableData => ({
  ...base,
  kind: 'table',
  truncated: false,
  table: { columns: [{ id: 'name', label: 'Name', dataType: 'string', role: 'field' }, { id: 'due', label: 'Due date', dataType: 'date', role: 'field' }], rows: Array.from({ length: n }, (_, i) => [`CA-${i + 1}`, '2026-01-01']) },
  levels: Array.from({ length: n }, (_, i) => [null, i === 0 ? 'critical' : null]),
});

type SlideT = ReturnType<typeof boardSlides>[number];
const at = <T>(xs: readonly T[], i: number): T => {
  const x = i < 0 ? xs[xs.length + i] : xs[i];
  if (x === undefined) throw new Error(`no item ${i}`);
  return x;
};
const slideText = (s: SlideT) =>
  s.shapes.flatMap((x) => (x.kind === 'text' ? x.paras.map((p) => p.text) : x.kind === 'table' ? [...x.header, ...x.rows.flat().map((c) => c.text)] : [`[image ${x.alt}]`])).join(' | ');

function input(visuals: DeckVisual[], extraTab?: DeckVisual[]): DeckInput {
  return {
    name: 'Change Control Board',
    asOf: '2026-12-14',
    filters: [{ field: 'severity', label: 'Severity', values: ['High', 'Critical'] }, { field: 'state', label: 'State', values: [] }],
    tabs: [{ name: 'To decide', visuals }, ...(extraTab ? [{ name: 'Impact', visuals: extraTab }] : [])],
  };
}

describe('board deck', () => {
  it('starts with a cover that names the board, the date and the filters that are set', () => {
    const t = slideText(at(boardSlides(input([])), 0));
    expect(t).toContain('Change Control Board');
    expect(t).toContain('Data as of 2026-12-14');
    expect(t).toContain('Filters: Severity: High, Critical');
    expect(t).not.toContain('State:');
  });

  it('puts KPIs with their status word and the first two charts on the tab overview, other visuals on their own slides', () => {
    const pic = { png: PNG, width: 960, height: 440 };
    const slides = boardSlides(
      input([
        { def: def('k1', 'kpi', 'Waiting for approval'), data: kpi(12, 'critical') },
        { def: def('k2', 'kpi', 'Late'), data: kpi(3) },
        { def: def('c1', 'bar', 'By state'), data: chart, picture: pic },
        { def: def('c2', 'stackedBar', 'Per context'), data: chart, picture: pic },
        { def: def('c3', 'line', 'Trend'), data: chart, picture: pic },
        { def: def('t1', 'table', 'Agenda'), data: rowsTable(3) },
      ]),
    );
    expect(slides.map((s) => slideText(s).split(' | ')[0])).toEqual(['Change Control Board', 'To decide', 'Trend', 'Agenda']);
    const overview = slideText(at(slides, 1));
    expect(overview).toContain('Waiting for approval | 12 | ⛔ Critical');
    expect(overview).toContain('[image By state]');
    expect(overview).toContain('[image Per context]');
    expect(slideText(at(slides, 3))).toContain('⛔ 2026-01-01'); // highlighted cell keeps its icon, not colour alone
    expect(slideText(at(slides, 3))).toContain('Change Control Board · data as of 2026-12-14 · Severity: High, Critical');
  });

  it('splits long tables over slides and says how many rows were left out', () => {
    const n = TABLE_ROWS * MAX_TABLE_SLIDES + 5;
    const slides = boardSlides(input([{ def: def('t1', 'table', 'Late Change Actions'), data: rowsTable(n) }])).slice(1);
    expect(slides).toHaveLength(MAX_TABLE_SLIDES);
    expect(slideText(at(slides, 0))).toContain(`Late Change Actions (1/${MAX_TABLE_SLIDES})`);
    expect(slideText(at(slides, -1))).toContain('5 more rows not shown');
  });

  /** The lowest point of a slide's tables and tiles, with rows as tall as their wrapped text. */
  const bottomOf = (sl: SlideT) =>
    Math.max(
      ...sl.shapes.map((x) => {
        if (x.kind !== 'table') return x.kind === 'text' && x.y > 490 ? 0 : x.y + x.h; // the footer itself does not count
        const size = x.size ?? 14;
        const h = [x.header, ...x.rows.map((r) => r.map((c) => c.text))].reduce((sum, r) => sum + rowHeight(r, x.widths, size, x.rowHeight ?? 22), 0);
        return x.y + h;
      }),
    );

  it('continues KPI tiles on another overview slide instead of running off the slide', () => {
    const kpis = Array.from({ length: 17 }, (_, i): DeckVisual => ({ def: def(`k${i}`, 'kpi', `KPI ${i}`), data: kpi(i) }));
    const slides = boardSlides(input(kpis)).slice(1);
    expect(slides.map((s) => slideText(s).split(' | ')[0])).toEqual(['To decide (1/2)', 'To decide (2/2)']);
    for (const s of slides) expect(bottomOf(s)).toBeLessThanOrEqual(500);
    expect(slideText(at(slides, 1))).toContain('KPI 16');
  });

  it('breaks table pages on the height of wrapped rows, not only on the row count', () => {
    // Four columns of about 60 characters: every row wraps to two lines.
    const columns = ['a', 'b', 'c', 'd'].map((id) => ({ id, label: id.toUpperCase(), dataType: 'string' as const, role: 'field' as const }));
    const long: TableData = { ...rowsTable(14), table: { columns, rows: Array.from({ length: 14 }, (_, i) => columns.map((c) => `${c.id}${i} a title that is long enough to wrap in its column`)) }, levels: [] };
    const slides = boardSlides(input([{ def: def('t1', 'table', 'Agenda'), data: long }])).slice(1);
    expect(slides.length).toBeGreaterThan(1);
    for (const s of slides) expect(bottomOf(s)).toBeLessThanOrEqual(500);
    expect(slides.flatMap((s) => s.shapes.flatMap((x) => (x.kind === 'table' ? x.rows : [])))).toHaveLength(14);
    expect(rowHeight(['short'], [200], 10, 24)).toBe(24);
    expect(rowHeight(['x'.repeat(80)], [200], 10, 24)).toBeGreaterThan(24);
  });

  it('continues a row fact sheet with many columns on another slide', () => {
    const columns = Array.from({ length: 24 }, (_, j) => ({ id: `c${j}`, label: `Field ${j}`, dataType: 'string' as const, role: 'field' as const }));
    const wide: TableData = { ...rowsTable(1), table: { columns, rows: [columns.map((c) => `value of ${c.id}`)] }, levels: [] };
    const slides = boardSlides({ ...input([{ def: def('t1', 'table', 'Agenda'), data: wide }]), deck: { rowSlides: [{ visual: 't1' }] } }).slice(2);
    expect(slides.map((s) => slideText(s).split(' | ')[0])).toEqual(['value of c0 – value of c1 (1/2)', 'value of c0 – value of c1 (2/2)']);
    for (const s of slides) expect(bottomOf(s)).toBeLessThanOrEqual(500);
    expect(slideText(at(slides, 1))).toContain('Field 23');
  });

  it('shows a chart without a picture as its numbers, and a broken visual with its message', () => {
    const slides = boardSlides(input([{ def: def('c1', 'bar', 'By state'), data: chart }], [{ def: def('x', 'bar', 'Broken'), data: null, error: 'Dataset "d" not found' }]));
    expect(slideText(at(slides, 1))).toContain('State | Count | A | 1 | B | 2');
    expect(slideText(at(slides, 2))).toContain('Dataset "d" not found');
    expect(slideText(at(slides, 2))).toContain('Impact');
  });

  it('formats cells and sizes columns by their text', () => {
    expect(formatCell(null)).toBe('');
    expect(formatCell(true)).toBe('Yes');
    expect(formatCell('x'.repeat(100))).toHaveLength(80);
    const w = columnWidths(['Name', 'Title'], [['CA-1', 'A much longer title text']], 300);
    expect(at(w, 0) + at(w, 1)).toBeCloseTo(300, -1);
    expect(at(w, 1)).toBeGreaterThan(at(w, 0));
    expect(filterLine([])).toBe('');
  });

  it('produces a valid package from a board deck', () => {
    const slides = boardSlides(input([{ def: def('k1', 'kpi', 'Open'), data: kpi(1, 'good') }, { def: def('t1', 'table', 'Agenda'), data: rowsTable(2) }]));
    const parts = pptxParts({ title: 'Change Control Board', slides });
    for (const p of parts) if (p.name.endsWith('.xml')) wellFormed(new TextDecoder().decode(p.data));
    expect(parts.filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p.name))).toHaveLength(3);
  });
});
