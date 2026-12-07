// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DatasetFileError, loadSaved, parseDatasetsFile, save, serializeDatasets } from '../../src/config-store/datasets';

const examples = parseDatasetsFile(readFileSync(new URL('../../examples/datasets.json', import.meta.url), 'utf8'));

describe('dataset files', () => {
  it('export → import gives back the same datasets', () => {
    expect(parseDatasetsFile(serializeDatasets(examples))).toEqual(examples);
  });

  it('accepts a single dataset object', () => {
    expect(parseDatasetsFile(JSON.stringify(examples[0]))).toEqual([examples[0]]);
  });

  it.each([
    ['not JSON', '{', /not valid JSON/],
    ['another file', '{"hello":1}', /not an Insight Widget datasets file/],
    ['future version', JSON.stringify({ schemaVersion: 2, kind: 'insight-widget/datasets', datasets: [] }), /Unsupported file version/],
    ['dataset version', JSON.stringify({ schemaVersion: 1, kind: 'insight-widget/datasets', datasets: [{ ...examples[0], schemaVersion: 3 }] }), /schemaVersion 3/],
    ['bad operator', JSON.stringify({ ...examples[0], filter: { attribute: 'state', op: 'delete' } }), /"op" must be one of/],
    ['bad measure', JSON.stringify({ ...examples[0], measures: [{ id: 'x', label: 'x', op: 'median' }] }), /"op" must be one of/],
    ['wrong type', JSON.stringify({ ...examples[0], name: 5 }), /"name" must be text/],
    ['object value', JSON.stringify({ ...examples[0], filter: { attribute: 'state', op: 'eq', value: { a: 1 } } }), /invalid filter value/],
  ])('rejects %s with a clear message', (_l, text, message) => {
    expect(() => parseDatasetsFile(text)).toThrow(DatasetFileError);
    expect(() => parseDatasetsFile(text)).toThrow(message);
  });
});

describe('autosave', () => {
  it('saves and loads through storage', () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    expect(save(examples, storage)).toBe(true);
    expect(loadSaved(storage)).toEqual(examples);
  });

  it('never throws when storage is missing, blocked or holds junk', () => {
    const blocked = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceeded');
      },
    };
    expect(loadSaved(blocked)).toEqual([]);
    expect(save(examples, blocked)).toBe(false);
    expect(loadSaved({ getItem: () => 'junk' })).toEqual([]);
    expect(loadSaved(undefined)).toEqual([]);
  });
});
