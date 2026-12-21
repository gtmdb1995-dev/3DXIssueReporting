import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildPackage, licences, testTitles } from '../../scripts/security-package.mjs';

const ROOT = resolve(__dirname, '../..');
const temps: string[] = [];
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), 'secpkg-'));
  temps.push(d);
  return d;
};
afterEach(() => {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('security review package (M6 done-when)', () => {
  it('can be assembled from the repository contents', () => {
    // Use a stand-in build, so the test does not depend on `npm run build` having run.
    const root = tempDir();
    for (const rel of ['docs', 'config', 'tests/readonly', 'src', 'dist']) mkdirSync(join(root, rel), { recursive: true });
    for (const rel of [
      'docs/security-readonly.md',
      'docs/technical-design.md',
      'docs/admin-install.md',
      'docs/user-guide.md',
      'CLAUDE.md',
      'PLAN.md',
      'THIRD_PARTY.md',
      'config/app.json',
      'config/endpoints.json',
      'config/platform.json',
      'config/platform-values.json',
      'package-lock.json',
      'tests/readonly/gateway-rules.test.ts',
    ]) {
      writeFileSync(join(root, rel), readFileSync(join(ROOT, rel)));
    }
    writeFileSync(join(root, 'src/ok.ts'), 'export const x = 1;\n');
    writeFileSync(join(root, 'dist/index.html'), '<!doctype html>a');
    writeFileSync(join(root, 'dist/widget.html'), '<!doctype html>b');
    const out = join(root, 'pkg');
    expect(buildPackage(root, out)).toEqual([]);
    for (const rel of ['README.md', 'docs/security-readonly.md', 'CLAUDE.md', 'config/endpoints.json', 'evidence/licences.md', 'evidence/readonly-tests.md']) {
      expect(existsSync(join(out, rel)), rel).toBe(true);
    }
    expect(readFileSync(join(out, 'evidence/static-scan.txt'), 'utf8')).toBe('Static read-only scan: 0 findings.\n');
    expect(readFileSync(join(out, 'evidence/dist-sha256.txt'), 'utf8')).toMatch(/^[0-9a-f]{64} {2}dist\/index\.html {2}\(16 bytes\)\n[0-9a-f]{64} {2}dist\/widget\.html/);
    expect(readFileSync(join(out, 'evidence/licences.md'), 'utf8')).toMatch(/\| echarts \| 6\.1\.0 \| Apache-2\.0 \| production \|/);
    expect(readFileSync(join(out, 'README.md'), 'utf8')).toMatch(/Complete/);
  });

  it('reports what is missing, and a scan finding', () => {
    const root = tempDir();
    mkdirSync(join(root, 'src'), { recursive: true });
    writeFileSync(join(root, 'src/bad.ts'), "export const m = { method: 'DELETE' };\n");
    const problems: string[] = buildPackage(root, join(root, 'pkg'));
    expect(problems).toEqual(
      expect.arrayContaining(['missing docs/security-readonly.md', 'static scan: 1 finding(s)', 'no read-only tests found', 'missing package-lock.json', 'missing dist/index.html (run npm run build first)']),
    );
    expect(readFileSync(join(root, 'pkg/README.md'), 'utf8')).toMatch(/Incomplete/);
  });

  it('the security document names the exception and points to evidence that exists', () => {
    const doc = readFileSync(join(ROOT, 'docs/security-readonly.md'), 'utf8');
    expect(doc).toMatch(/insightBoards/);
    expect(doc).toMatch(/insightDatasets/);
    const paths = [...doc.matchAll(/`((?:src|tests|scripts|config)\/[\w./-]+)`/g)].map((m) => m[1] as string);
    expect(paths.length).toBeGreaterThan(5);
    for (const p of paths) expect(existsSync(join(ROOT, p)), p).toBe(true);
    const tests = [...doc.matchAll(/`([\w-]+\.(?:test|spec)\.ts)`/g)].map((m) => m[1] as string);
    for (const t of tests) {
      expect(['tests/readonly', 'tests/unit', 'tests/e2e'].some((d) => existsSync(join(ROOT, d, t))), t).toBe(true);
    }
  });

  it('helpers: test titles and licences', () => {
    expect(testTitles("describe('a', () => { it('b', () => {}); it.each([1])('c %s', () => {}); });")).toEqual(['a', '  - b', '  - c %s']);
    expect(licences({ packages: { '': {}, 'node_modules/x': { version: '1', license: 'MIT' }, 'node_modules/a/node_modules/y': { version: '2', dev: true } } })).toEqual([
      { name: 'x', version: '1', license: 'MIT', dev: false },
      { name: 'y', version: '2', license: 'UNKNOWN', dev: true },
    ]);
  });
});
