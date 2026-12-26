import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aggregate, DAY, pivots, snapshot } from '../dist/index.js';

const monday = Date.UTC(2026, 0, 5);
const bar = { time: monday, open: 105, high: 120, low: 90, close: 114 };
const week = Array.from({ length: 7 }, (_, i) => ({ ...bar, time: monday + i * DAY }));
test('hand calculated pivots', () => {
  assert.deepEqual(pivots(bar, 'classic'), { P: 108, R1: 126, S1: 96, R2: 138, S2: 78, R3: 156, S3: 66 });
  assert.deepEqual(pivots(bar, 'woodie'), {
    P: 109.5,
    R1: 129,
    S1: 99,
    R2: 139.5,
    S2: 79.5,
    R3: 159,
    S3: 69,
  });
  assert.deepEqual(pivots(bar, 'camarilla'), {
    P: 108,
    R1: 116.75,
    S1: 111.25,
    R2: 119.5,
    S2: 108.5,
    R3: 122.25,
    S3: 105.75,
    R4: 130.5,
    S4: 97.5,
  });
  for (const x of [{ close: 121 }, { open: 89 }, { low: 0 }, { high: Infinity }, { open: NaN }, { high: 89 }])
    assert.throws(() => pivots({ ...bar, ...x }, 'classic'));
});
test('UTC Monday rollover, unordered bars, missing and duplicate days', () => {
  const now = monday + 7 * DAY;
  const bars = [{ ...bar, time: now, high: 500 }, ...week.toReversed()];
  bars[1].close = 100;
  assert.deepEqual(aggregate(bars, 'weekly', now + 6 * DAY), { ...bar, close: 100 });
  assert.equal(aggregate(bars, 'daily', now).time, now - DAY);
  assert.throws(() => aggregate(bars.slice(0, -1), 'weekly', now), /Incomplete.*2026-01-05/);
  assert.throws(() => aggregate([...bars, bar], 'weekly', now));
  assert.throws(() => aggregate(bars, 'weekly', now - 1));
  const result = snapshot(
    { exchange: 'gateio', asset: 'BTC', period: 'weekly', method: 'classic' },
    bars,
    110,
    now,
  );
  assert.equal(result.candles.length, 7);
  assert.equal(result.below.name, 'P');
  assert.equal(result.above.name, 'R1');
});
