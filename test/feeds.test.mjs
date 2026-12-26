import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compare, venues } from '../dist/index.js';
import { mock } from './mock.mjs';

test('all ten SDKs parse public bars and tickers and isolate a failed venue', async (t) => {
  const state = await mock();
  t.after(state.close);
  const results = await compare({ period: 'weekly' });
  assert.deepEqual(
    results.map((r) => r.error),
    Array(10).fill(undefined),
    JSON.stringify([results.filter((r) => r.error), state.requests.map((r) => r.key)]),
  );
  for (const row of results) {
    assert.equal(row.levels.P, 108, row.exchange);
    assert.equal(row.price, 110);
    assert.equal(row.source.open, 100);
  }
  assert.equal(state.requests.length, venues.length * 2 + 3);
  for (const r of state.requests) assert.doesNotMatch(JSON.stringify(r), /signature|api-key|access-key/i);
  state.fail = 'klines';
  assert.deepEqual(
    (await compare()).filter((r) => r.error).map((r) => r.exchange),
    ['binance'],
  );
});
