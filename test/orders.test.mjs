import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { cancelOwned, DAY, day, execute, query, venues } from '../dist/index.js';
import { budget, finish } from '../dist/journal.js';
import { mock } from './mock.mjs';
import { credentials } from './private.mjs';

const live = { live: true, confirm: true };
const request = { asset: 'BTC', exchange: 'binance', quantity: '0.10009', level: 'S1' };
function home(t) {
  const original = process.env.HOME;
  const dir = mkdtempSync(join(tmpdir(), 'pivot-test-'));
  process.env.HOME = dir;
  t.after(() => {
    process.env.HOME = original;
    rmSync(dir, { recursive: true });
  });
}
function signed({ path, key, method }) {
  const orderId = '1';
  const okx = (data) => ({ code: '0', msg: '', data: [{ ordId: '1', sCode: '0', ...data }] });
  const ok = (data) => ({ status: 'ok', data });
  const bybit = (result) => ({ retCode: 0, result });
  const bitget = (data) => ({ code: '00000', data });
  return {
    '/api/v4/spot/orders': { id: '1', status: 'open' },
    '/api/v4/spot/orders/1': { id: '1', status: 'cancelled' },
    '/api/v1/hf/orders': { code: '200000', data: { orderId } },
    '/api/v1/hf/orders/sync/1': { code: '200000', data: { orderId, status: 'done' } },
    '/orders': { id: '1' },
    '/orders/1': '1',
    '/exchange': {
      status: 'ok',
      response: { type: key, data: { statuses: [key === 'cancel' ? 'success' : { resting: { oid: 1 } }] } },
    },
    '/0/private/AddOrder': { error: [], result: { txid: ['1'] } },
    '/0/private/CancelOrder': { error: [], result: { count: 1 } },
    '/v1/order/orders/place': ok('1'),
    '/v1/order/orders/1/submitcancel': ok('1'),
    '/v1/order/orders/1': ok({ id: 1, state: 'partial-canceled' }),
    '/api/v3/order': { orderId: 1, status: method === 'DELETE' ? 'CANCELED' : 'PARTIALLY_FILLED' },
    '/v5/order/create': bybit({ orderId }),
    '/v5/order/cancel': bybit({ orderId }),
    '/v5/order/history': bybit({ list: [{ orderId, orderStatus: 'Cancelled' }] }),
    '/api/v5/trade/order': okx({ state: 'canceled' }),
    '/api/v5/trade/cancel-order': okx({}),
    '/api/v2/spot/trade/place-order': bitget({ orderId }),
    '/api/v2/spot/trade/cancel-order': bitget({ orderId }),
    '/api/v2/spot/trade/orderInfo': bitget([{ orderId, status: 'cancelled' }]),
  }[path];
}
const checks = {
  gateio: (r) => r.headers.sign && r.headers['x-gate-channel-id'] === 'gateapinode',
  kucoin: (r) =>
    r.headers['kc-api-sign'] && r.headers['kc-api-partner-sign'] && r.headers['kc-api-partner'] === 'NODESDK',
  coinbase: (r) =>
    r.headers['cb-access-sign'] &&
    r.headers['user-agent'] === 'cbnode/1.4.0' &&
    (r.method === 'DELETE'
      ? r.query.product_id === 'BTC-USD' && !r.query.body
      : r.data.client_oid?.startsWith('cbnode')),
  kraken: (r) => r.headers['api-sign'] && r.data.broker === 'AA56 N84G TOOP ELJQ',
  htx: (r) =>
    r.query.Signature &&
    r.data.channel_code === 'AA8568bd0c' &&
    (r.path.endsWith('submitcancel') || r.data['client-order-id']?.startsWith('AA8568bd0c')),
  binance: (r) =>
    r.query.signature && (r.method === 'DELETE' || r.query.newClientOrderId?.startsWith('x-C5MUFJUJ')),
  bybit: (r) => r.headers['x-bapi-sign'] && r.headers['x-referer'] === 'bybitapinode',
  okx: (r) => r.headers['ok-access-sign'] && r.data.tag === '159881cb7207BCDE',
  bitget: (r) => r.headers['access-sign'] && r.headers['x-channel-api-code'] === 'hbnni',
  hyperliquid: (r) => r.data.signature?.r && ['order', 'cancel'].includes(r.key),
};
for (const exchange of venues)
  test(`${exchange} SDK signed placement, attribution and owned cancellation`, async (t) => {
    home(t);
    credentials(exchange);
    const s = await mock();
    t.after(s.close);
    s.response = signed;
    const input = { ...request, exchange };
    const order = { exchange, asset: 'BTC', orderId: '1' };
    const { plan } = await execute(input, live);
    assert.equal(plan.price, '96');
    assert.equal(plan.quantity, '0.1');
    assert.equal(plan.notional, '9.6');
    assert.equal((await cancelOwned(order)).dryRun, true);
    await cancelOwned(order, live);
    await assert.rejects(cancelOwned(order, live), /owned/);
    assert.equal(
      s.requests.filter((r) => r.method !== 'GET').filter(checks[exchange]).length,
      2,
      s.requests.map((r) => r.path).join(','),
    );
    if (exchange === 'hyperliquid') {
      assert.equal(
        s.requests.find((r) => r.key === 'setReferrer' && r.data.signature)?.data.action.code,
        'SIEBLY',
      );
      assert.deepEqual(s.requests.find((r) => r.key === 'order').data.action.builder, {
        b: '0x72f1ad41b790228c4bc4c08eb1e007bf6e4448c2',
        f: 100,
      });
    }
  });
test('dry, unconfirmed, missing credentials and oversized requests never sign', async (t) => {
  home(t);
  const s = await mock();
  t.after(s.close);
  delete process.env.BINANCE_API_KEY;
  const dry = await execute(request);
  assert.equal(dry.dryRun, true);
  assert.equal(dry.plan.checks.order, true);
  await assert.rejects(execute(request, { live: true }), /confirmation/);
  await assert.rejects(execute(request, live), /Missing/);
  credentials('binance');
  await assert.rejects(execute({ ...request, quantity: '2' }, live), /Safety/);
  await assert.rejects(execute({ ...request, quantity: '0.00001' }), /increments/);
  await assert.rejects(execute({ ...request, level: 'P' }));
  assert.ok(s.requests.every((r) => !r.query.signature));
});
test('unconfirmed placement remains reserved, no automatic retry', async (t) => {
  home(t);
  credentials('binance');
  const s = await mock();
  t.after(s.close);
  await assert.rejects(execute(request, live), /reserved/);
  await assert.rejects(execute(request, live), /Safety/);
  assert.equal(s.requests.filter((r) => r.query.signature).length, 1);
});
test('mismatched credentials, unknown order or symbol cannot cancel; concurrent cancel sends once', async (t) => {
  home(t);
  credentials('binance');
  const s = await mock();
  s.response = signed;
  t.after(s.close);
  await execute(request, live);
  const order = { ...request, orderId: '1' };
  await assert.rejects(cancelOwned({ ...order, orderId: '2' }, live), /owned/);
  await assert.rejects(cancelOwned({ ...order, asset: 'ETH' }, live), /owned/);
  const original = process.env.BINANCE_API_KEY;
  process.env.BINANCE_API_KEY = 'different';
  await assert.rejects(cancelOwned(order, live), /owned/);
  process.env.BINANCE_API_KEY = original;
  const results = await Promise.allSettled([cancelOwned(order, live), cancelOwned(order, live)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(s.requests.filter((r) => r.method === 'DELETE').length, 1);
});
test('partial fills and pending orders count against global cap across connections', (t) => {
  home(t);
  const submit = { owner: 'test', plan: '{}' };
  for (const [i, exchange] of venues.slice(0, 3).entries()) {
    const { id } = budget(query({ exchange }), 100, submit);
    if (i < 2) finish(id, 'open', String(i));
  }
  assert.throws(() => budget(query(), 100, submit), /Safety/);
});
test('closed orders retain full notional through rolling hour and UTC day', (t) => {
  home(t);
  t.mock.timers.enable({ apis: ['Date'], now: day(Date.now()) });
  const submit = { owner: 'test', plan: '{}' };
  const place = (cents) => finish(budget(query(), cents, submit).id, 'closed');
  for (let i = 0; i < 2; i++) {
    place(10000);
    place(10000);
    place(5000);
    assert.throws(() => place(1), /Safety/);
    t.mock.timers.tick(3600001);
  }
  assert.throws(() => place(1), /Safety/);
  t.mock.timers.tick(DAY);
  place(1);
});
test('Hyperliquid SDK signs its automatic approval for an unapproved builder', async (t) => {
  home(t);
  credentials('hyperliquid');
  const state = await mock();
  t.after(state.close);
  state.response = (r) => (r.key === 'maxBuilderFee' ? 1 : signed(r));
  await execute({ ...request, exchange: 'hyperliquid' }, live);
  const approval = state.requests.find((r) => r.key === 'approveBuilderFee');
  assert.ok(approval?.data.signature);
  assert.equal(approval.data.action.maxFeeRate, '0.1%');
});
test('unconfirmed cancel is not retried and prevents a replacement', async (t) => {
  home(t);
  credentials('binance');
  const state = await mock();
  t.after(state.close);
  state.response = signed;
  await execute(request, live);
  state.fail = '/api/v3/order';
  const order = { ...request, orderId: '1' };
  await assert.rejects(cancelOwned(order, live), /unconfirmed/);
  await assert.rejects(cancelOwned(order, live), /owned/);
  await assert.rejects(execute(request, live), /Safety/);
  assert.equal(state.requests.filter((r) => r.method === 'DELETE').length, 1);
});
test('a later failed leg leaves the first owned and its full reservation intact', async (t) => {
  home(t);
  const state = await mock();
  t.after(state.close);
  credentials('binance');
  credentials('gateio');
  state.response = signed;
  const first = await execute({ ...request, quantity: '1' }, live);
  state.fail = '/api/v4/spot/orders';
  await assert.rejects(execute({ ...request, exchange: 'gateio', quantity: '1' }, live), /reserved/);
  assert.equal((await execute({ ...request, quantity: '1' })).plan.checks.hour, false);
  await cancelOwned({ ...request, orderId: first.orderId }, live);
});
test('non-decimal increments round support down, resistance up and size down', async (t) => {
  home(t);
  const state = await mock();
  t.after(state.close);
  state.response = (r) =>
    r.path.endsWith('exchangeInfo')
      ? {
          symbols: [
            {
              symbol: 'BTCUSDT',
              filters: [
                { filterType: 'PRICE_FILTER', tickSize: '0.7' },
                { filterType: 'LOT_SIZE', stepSize: '0.03' },
              ],
            },
          ],
        }
      : null;
  const buy = await execute(request);
  assert.equal(buy.plan.price, '95.9');
  assert.equal(buy.plan.quantity, '0.09');
  const sell = await execute({ ...request, level: 'R2' });
  assert.equal(sell.plan.price, '138.6');
});
