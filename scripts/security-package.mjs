// @ts-check
// Assembles the security review package (PLAN.md M6) from repository contents:
// docs, rules, configs, the static-scan result, the list of read-only tests, the licence of every
// installed package, and SHA-256 checksums of the build. Run after `npm run build`.
// Usage: node scripts/security-package.mjs [projectRoot] [outDir]
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scan } from './static-scan.mjs';

const COPY = [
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
];

/** Test titles (describe/it/test) of a test file, in order. @param {string} text */
export function testTitles(text) {
  const out = [];
  const re = /\b(describe|it|test)(?:\.each\([\s\S]*?\))?\(\s*(['"`])((?:\\.|(?!\2).)*)\2/g;
  for (let m = re.exec(text); m; m = re.exec(text)) out.push(`${m[1] === 'describe' ? '' : '  - '}${m[3]}`);
  return out;
}

/** Name, version and licence of every package in package-lock.json. @param {any} lock */
export function licences(lock) {
  return Object.entries(lock.packages ?? {})
    .filter(([path]) => path.startsWith('node_modules/'))
    .map(([path, p]) => ({
      name: path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length),
      version: String(p.version ?? ''),
      license: String(p.license ?? 'UNKNOWN'),
      dev: Boolean(p.dev),
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

/** @param {string} root @param {string} out */
export function buildPackage(root, out) {
  const problems = [];
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });

  for (const rel of COPY) {
    const from = join(root, rel);
    if (!existsSync(from)) {
      problems.push(`missing ${rel}`);
      continue;
    }
    mkdirSync(dirname(join(out, rel)), { recursive: true });
    copyFileSync(from, join(out, rel));
  }

  // Static scan, run on the source as it is now.
  const findings = scan(root);
  mkdirSync(join(out, 'evidence'), { recursive: true });
  writeFileSync(
    join(out, 'evidence/static-scan.txt'),
    findings.length === 0
      ? 'Static read-only scan: 0 findings.\n'
      : `Static read-only scan: ${findings.length} finding(s)\n${findings.map((f) => `${f.file}:${f.line} [${f.rule}] ${f.message}`).join('\n')}\n`,
  );
  if (findings.length) problems.push(`static scan: ${findings.length} finding(s)`);

  // Read-only tests.
  const testDir = join(root, 'tests/readonly');
  const files = existsSync(testDir) ? readdirSync(testDir).filter((f) => f.endsWith('.test.ts')).sort() : [];
  const list = files.flatMap((f) => [`## tests/readonly/${f}`, ...testTitles(readFileSync(join(testDir, f), 'utf8')), '']);
  writeFileSync(join(out, 'evidence/readonly-tests.md'), `# Read-only tests\n\nRun with \`npm test\`; CI runs them on every push.\n\n${list.join('\n')}`);
  if (files.length === 0) problems.push('no read-only tests found');

  // Dependency licences.
  const lockPath = join(root, 'package-lock.json');
  if (existsSync(lockPath)) {
    const rows = licences(JSON.parse(readFileSync(lockPath, 'utf8')));
    const runtime = rows.filter((r) => !r.dev);
    writeFileSync(
      join(out, 'evidence/licences.md'),
      [
        '# Installed packages and licences (from package-lock.json)',
        '',
        `Production dependency tree: ${runtime.length} (only part of it is bundled into the build; the bundled code is listed in THIRD_PARTY.md). Development only: ${rows.length - runtime.length}.`,
        '',
        '| Package | Version | Licence | Use |',
        '| --- | --- | --- | --- |',
        ...rows.map((r) => `| ${r.name} | ${r.version} | ${r.license} | ${r.dev ? 'dev' : 'production'} |`),
        '',
      ].join('\n'),
    );
  } else problems.push('missing package-lock.json');

  // Build checksums.
  const sums = [];
  for (const f of ['index.html', 'widget.html']) {
    const p = join(root, 'dist', f);
    if (!existsSync(p)) {
      problems.push(`missing dist/${f} (run npm run build first)`);
      continue;
    }
    const bytes = readFileSync(p);
    sums.push(`${createHash('sha256').update(bytes).digest('hex')}  dist/${f}  (${bytes.length} bytes)`);
  }
  writeFileSync(join(out, 'evidence/dist-sha256.txt'), `${sums.join('\n')}\n`);

  writeFileSync(
    join(out, 'README.md'),
    [
      '# Insight Widget – security review package',
      '',
      'Start with `docs/security-readonly.md`: it lists every control with its code and its test.',
      '',
      '- `docs/`: user, administrator, technical and security documentation',
      '- `CLAUDE.md`, `PLAN.md`: the hard rules and the plan',
      '- `config/`: the configuration the build was made with',
      '- `THIRD_PARTY.md`: bundled third-party code',
      '- `evidence/static-scan.txt`: result of the static read-only scan',
      '- `evidence/readonly-tests.md`: the read-only tests',
      '- `evidence/licences.md`: every installed package and its licence',
      '- `evidence/dist-sha256.txt`: checksums of the reviewed build',
      '',
      problems.length ? `**Incomplete:**\n${problems.map((p) => `- ${p}`).join('\n')}` : 'Complete: every item was found.',
      '',
    ].join('\n'),
  );
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.argv[2] ?? '.');
  const out = resolve(process.argv[3] ?? join(root, 'security-package'));
  const problems = buildPackage(root, out);
  if (problems.length) {
    console.error(`security-package INCOMPLETE (${out}):\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`security-package OK: ${out}`);
}
