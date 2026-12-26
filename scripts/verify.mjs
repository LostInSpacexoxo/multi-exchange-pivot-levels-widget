import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'pivot-pack-'));
const name = 'multi-exchange-pivot-levels-widget';
function run(bin, args, cwd = dir) {
  return execFileSync(bin, args, { cwd, encoding: 'utf8', timeout: 120000 });
}
try {
  run('npm', ['pack', '--pack-destination', dir], process.cwd());
  const archive = readdirSync(dir).find((file) => file.endsWith('.tgz'));
  assert.ok(archive);
  run('tar', ['-xzf', archive]);
  const files = readdirSync(join(dir, 'package'), { recursive: true, withFileTypes: true });
  const forbidden = [
    /[\\/](?:work[s]pace|home|Users|root|tmp|private|var[\\/]folders|mnt)[\\/]/i,
    /[A-Z]:\\(?:Users|Documents)\\/i,
    /-----BEGIN [^\n]*PRIVATE KEY-----|\b(?:gh[pousr]_|github_pat_|npm_|sk-)[\w-]{20,}|\bAKIA[A-Z\d]{16}\b/,
    /(?:api[_-]?key|pass(?:word|phrase)|api[_-]?secret|private[_-]?key|token)["']?\s*[:=]\s*['"][^'"]{5,}['"]/i,
    /https?:\/\/[^/\s]+:[^/\s]+@/i,
  ];
  for (const entry of files) {
    if (entry.isDirectory()) continue;
    assert.ok(entry.isFile(), 'Unexpected package entry');
    const contents = readFileSync(join(entry.parentPath, entry.name), 'utf8');
    for (const pattern of forbidden)
      assert.ok(!pattern.test(`${entry.name}\n${contents}`), `Sensitive content in ${entry.name}`);
  }
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', `./${archive}`, '@types/node@22']);
  const help = run(join(dir, 'node_modules', '.bin', 'pivot-levels'), ['--help']);
  for (const cmd of ['levels', 'compare', 'serve', 'export', 'plan-order', 'execute', 'cancel-owned'])
    assert.ok(help.includes(cmd));
  const source = `import {pivots,venues,levels,serve,execute,exportHtml} from '${name}'
const p=pivots({open:100,high:120,low:90,close:114},'classic')
if(p.P!==108||venues.length!==10||![levels,serve,execute,exportHtml].every(f=>typeof f==='function'))throw Error()
`;
  writeFileSync(join(dir, 'consumer.mjs'), source);
  run(process.execPath, ['consumer.mjs']);
  writeFileSync(
    join(dir, 'consumer.ts'),
    `${source}import type {Snapshot,Query} from '${name}'
const load:(q:Query)=>Promise<Snapshot>=levels
`,
  );
  run(resolve('node_modules/.bin/tsc'), [
    '--strict',
    '--noEmit',
    '--module',
    'nodenext',
    '--target',
    'es2023',
    '--types',
    'node',
    'consumer.ts',
  ]);
  console.log('PASS package scan, tarball install, CLI, ESM and strict TypeScript');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
