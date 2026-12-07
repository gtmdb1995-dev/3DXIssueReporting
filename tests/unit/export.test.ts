import { crc32 as nodeCrc32, inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { crc32, fileSlug, safeText, sheetName, toCsv, toXlsx, zip } from '../../src/export';
import type { ResultTable } from '../../src/engine';

const table: ResultTable = {
  columns: [
    { id: 'name', label: 'Name', dataType: 'string', role: 'field' },
    { id: 'n', label: 'Count', dataType: 'number', role: 'measure' },
    { id: 'ok', label: 'Overdue', dataType: 'bool', role: 'field' },
  ],
  rows: [
    ['Plain', 3, true],
    ['Has, comma and "quotes"', -2.5, false],
    ['=HYPERLINK("x")', null, null],
    ['<b>&amp;</b>\u0001', 0, true],
  ],
};

/** Reads a stored (or deflated) ZIP the way a spreadsheet program would: via the central directory. */
function unzip(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const out = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const method = view.getUint16(at + 10, true);
    const crc = view.getUint32(at + 16, true);
    const size = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen));
    const localName = view.getUint16(local + 26, true);
    const localExtra = view.getUint16(local + 28, true);
    const start = local + 30 + localName + localExtra;
    let data = bytes.subarray(start, start + size);
    if (method === 8) data = inflateRawSync(data);
    expect(crc32(data)).toBe(crc);
    out.set(name, new TextDecoder().decode(data));
    at += 46 + nameLen + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return out;
}

describe('CSV', () => {
  it('quotes, escapes and guards against formulas', () => {
    const csv = toCsv(table);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv.slice(1).split('\r\n')).toEqual([
      'Name,Count,Overdue',
      'Plain,3,TRUE',
      '"Has, comma and ""quotes""",-2.5,FALSE',
      `"'=HYPERLINK(""x"")",,`,
      '"<b>&amp;</b>\u0001",0,TRUE',
      '',
    ]);
  });

  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\tx', '\rx'])('guards %j', (s) => {
    expect(safeText(s)).toBe(`'${s}`);
  });
  it('leaves normal text alone', () => {
    expect(safeText('Bracket 120')).toBe('Bracket 120');
  });
});

describe('ZIP', () => {
  it('CRC-32 matches zlib', () => {
    for (const s of ['', 'a', 'Insight Widget', 'x'.repeat(10000)]) {
      const b = new TextEncoder().encode(s);
      expect(crc32(b)).toBe(nodeCrc32(b));
    }
  });
  it('writes a readable archive and is deterministic', () => {
    const files = [
      { name: 'a.txt', data: new TextEncoder().encode('hello') },
      { name: 'dir/b.xml', data: new TextEncoder().encode('<x/>') },
    ];
    const z = zip(files);
    expect(unzip(z)).toEqual(new Map([['a.txt', 'hello'], ['dir/b.xml', '<x/>']]));
    expect(zip(files)).toEqual(z);
  });
});

describe('XLSX', () => {
  const files = unzip(toXlsx([{ name: 'Overdue: Issues/CA', table }, { name: 'Overdue: Issues/CA', table }]));

  it('has the parts a spreadsheet program needs', () => {
    expect([...files.keys()]).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet2.xml',
    ]);
  });

  it('every part is well-formed XML', () => {
    const parser = new DOMParser();
    for (const [name, text] of files) {
      const doc = parser.parseFromString(text, 'application/xml');
      expect(doc.getElementsByTagName('parsererror').length, name).toBe(0);
    }
  });

  it('writes numbers, booleans and escaped text; never a formula', () => {
    const sheet = files.get('xl/worksheets/sheet1.xml') as string;
    expect(sheet).toContain('<c r="B2"><v>3</v></c>');
    expect(sheet).toContain('<c r="C2" t="b"><v>1</v></c>');
    expect(sheet).toContain('<t xml:space="preserve">&lt;b&gt;&amp;amp;&lt;/b&gt;</t>');
    expect(sheet).toContain('<t xml:space="preserve">=HYPERLINK(&quot;x&quot;)</t>');
    expect(sheet).not.toContain('<f>');
    expect(sheet).toContain('<c r="A1" s="1" t="inlineStr">');
  });

  it('makes sheet names valid and unique', () => {
    const wb = files.get('xl/workbook.xml') as string;
    expect(wb).toContain('name="Overdue  Issues CA"');
    expect(wb).toContain('name="Overdue  Issues CA 2"');
    const taken = new Set<string>();
    expect(sheetName('x'.repeat(40), taken)).toHaveLength(31);
    expect(sheetName('x'.repeat(40), taken)).toBe(`${'x'.repeat(29)} 2`);
    expect(sheetName('[]', taken)).toBe('Sheet');
  });
});

describe('fileSlug', () => {
  it('makes a safe file name', () => {
    expect(fileSlug('Open Issues / week')).toBe('open-issues-week');
    expect(fileSlug('***')).toBe('export');
  });
});
