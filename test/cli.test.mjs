import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('CLI table, JSON, dry execution, confirmation and no credential flags', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pivot-cli-'));
  t.after(() => rmSync(dir, { recursive: true }));
  function cli(...args) {
    return spawnSync(process.execPath, ['--import', './test/preload.mjs', 'dist/cli.js', ...args], {
      encoding: 'utf8',
      env: { HOME: dir },
      timeout: 12000,
    });
  }
  assert.match(cli('levels').stdout, /binance/);
  assert.equal(JSON.parse(cli('compare', '--json').stdout).length, 10);
  const args = ['--quantity', '0.01239', '--level', 'R1', '--json'];
  const plan = JSON.parse(cli('plan-order', ...args).stdout);
  assert.equal(plan.side, 'sell');
  assert.equal(plan.quantity, '0.0123');
  assert.deepEqual(JSON.parse(cli('execute', ...args).stdout), { dryRun: true, plan });
  const failed = cli('execute', ...args, '--live');
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /0.1% builder fee/);
  assert.match(failed.stderr, /confirmation/);
  const unknown = cli('execute', ...args, '--api-key=forbidden');
  assert.notEqual(unknown.status, 0);
  assert.doesNotMatch(unknown.stderr, /forbidden/);
});
