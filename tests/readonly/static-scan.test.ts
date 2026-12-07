// @vitest-environment node
/// <reference types="node" />
import { afterEach, describe, expect, it } from 'vitest';
import { cpSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scan } from '../../scripts/static-scan.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const temps: string[] = [];

/** Copy of the real project src/ and config/ with one planted file. */
function plant(relPath: string, content: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'scan-'));
  temps.push(dir);
  cpSync(join(root, 'src'), join(dir, 'src'), { recursive: true });
  cpSync(join(root, 'config'), join(dir, 'config'), { recursive: true });
  const target = join(dir, relPath);
  mkdirSync(join(target, '..'), { recursive: true });
  writeFileSync(target, content);
  return dir;
}

afterEach(() => {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('static read-only scan', () => {
  it('passes on the real source tree', () => {
    expect(scan(root)).toEqual([]);
  });

  it('fails on a planted DELETE request', () => {
    const dir = plant('src/engine/planted.ts', "export const r = { method: 'DELETE', path: 'x' };\n");
    expect(scan(dir).map((f) => f.rule)).toContain('write-method');
  });

  it.each([
    ['PUT in a template literal', 'src/ui/p.ts', 'export const m = `PUT`;'],
    ['PATCH via constant', 'src/ui/p.ts', 'export const r = { method: Methods.PATCH };'],
    ['DELETE even inside a transport', 'src/api/transports/x/p.ts', "export const m = 'delete';"],
  ])('fails on %s', (_l, file, code) => {
    expect(scan(plant(file, code)).some((f) => f.rule.startsWith('write-method'))).toBe(true);
  });

  it.each([
    ['fetch in engine', 'src/engine/p.ts', "fetch('x');", 'fetch'],
    ['XMLHttpRequest in ui', 'src/ui/p.ts', 'new XMLHttpRequest();', 'xhr'],
    ['WAFData in gateway', 'src/api/gateway/p.ts', 'WAFData.authenticatedRequest();', 'wafdata'],
    ['WebSocket in ui', 'src/ui/p.vue', '<script setup>new WebSocket("x")</script>', 'other-network'],
    ['CSRF token call in builders', 'src/api/builders/p.ts', "const p = 'application/CSRF';", 'csrf'],
    ['widget preference write outside its adapter', 'src/ui/p.ts', "widget.setValue('x', '1');", 'preference-write'],
    ['widget preference write by name', 'src/engine/p.ts', "w['setValue']('x', '1');", 'preference-write'],
    ['hard-coded URL', 'src/api/builders/p.ts', "const u = 'https://server/3dspace';", 'external-url'],
  ])('fails on %s', (_l, file, code, rule) => {
    expect(scan(plant(file, code)).map((f) => f.rule)).toContain(rule);
  });

  it('allows only the OOXML namespace names, and only in src/export', () => {
    const ns = "const NS = 'http://schemas.openxmlformats.org';";
    expect(scan(plant('src/export/x.ts', ns))).toEqual([]);
    expect(scan(plant('src/ui/x.ts', ns)).map((f) => f.rule)).toContain('external-url');
    for (const code of [
      "const u = 'http://schemas.openxmlformats.org.evil.example/x';",
      "const u = 'https://schemas.openxmlformats.org/x';",
      "const NS = 'http://schemas.openxmlformats.org'; const u = 'http://other.example/';",
    ]) {
      expect(scan(plant('src/export/x.ts', code)).map((f) => f.rule), code).toContain('external-url');
    }
  });

  it('allows the preference write only in its adapter, and does not flag setValueFor()', () => {
    expect(scan(plant('src/config-store/widget-preferences.ts', "widget.setValue(name, value);"))).toEqual([]);
    expect(scan(plant('src/ui/p.ts', 'setValueFor(p);'))).toEqual([]);
  });

  it('allows network calls inside src/api/transports', () => {
    expect(scan(plant('src/api/transports/wafdata/p.ts', 'WAFData.authenticatedRequest(); fetch(u);'))).toEqual([]);
  });

  it('fails when endpoints.json gets a write method or a non-readOnly POST', () => {
    const cfg = (ep: object) => JSON.stringify({ schemaVersion: 1, endpoints: { x: ep } });
    expect(scan(plant('config/endpoints.json', cfg({ method: 'DELETE', path: 'a' }))).map((f) => f.rule)).toEqual([
      'endpoint-method',
    ]);
    expect(scan(plant('config/endpoints.json', cfg({ method: 'POST', path: 'a' }))).map((f) => f.rule)).toEqual([
      'endpoint-method',
    ]);
  });
});
