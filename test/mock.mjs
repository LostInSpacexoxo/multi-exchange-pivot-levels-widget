import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import axios from 'axios';
import nock from 'nock';
import { DAY, day } from '../dist/index.js';

// Route the SDKs' already serialized and signed requests through real loopback HTTP.
export async function mock() {
  nock.disableNetConnect();
  nock.enableNetConnect(/^127\.0\.0\.1/);
  const state = { requests: [], fail: '', response: null };
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;
    res.setHeader('connection', 'close');
    const data = body.startsWith('{') ? JSON.parse(body) : Object.fromEntries(new URLSearchParams(body));
    const key = data.action?.type || data.type || path;
    const request = {
      method: req.method,
      path,
      query: Object.fromEntries(url.searchParams),
      data,
      headers: req.headers,
      key,
    };
    state.requests.push(request);
    const response = state.response?.(request) ?? fixture(path, data);
    res.setHeader('content-type', 'application/json');
    if (!response || (state.fail && path.includes(state.fail))) {
      res.writeHead(503);
      res.end('{}');
    } else res.end(JSON.stringify(response));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const restores = [];
  for (const client of new Set([axios, createRequire(import.meta.url)('axios')])) {
    const original = client.defaults.adapter;
    const http = client.getAdapter('http');
    client.defaults.adapter = (config) => {
      const url = new URL(config.url, config.baseURL);
      return http({ ...config, url: base + url.pathname + url.search, baseURL: base, proxy: false });
    };
    restores.push(() => {
      client.defaults.adapter = original;
    });
  }
  state.unref = () => server.unref();
  state.close = () => {
    for (const restore of restores) restore();
    server.close();
    nock.enableNetConnect();
  };
  return state;
}
function fixture(path, data) {
  const days = Array.from({ length: 20 }, (_, i) => day(Date.now()) - i * DAY);
  const bars = days.map((t) => [String(t), '100', '120', '90', '114', '1', '2', '3', '1']);
  const ticker = { price: '110', last: '110', lastPrice: '110', lastPr: '110' };
  const bybit = (list) => ({ retCode: 0, result: { list } });
  const kucoin = (data) => ({ code: '200000', data });
  const okx = (data) => ({ code: '0', msg: '', data });
  const bitget = (data) => ({ code: '00000', data });
  const info = {
    symbol: 'BTCUSDT',
    pricePrecision: '2',
    quantityPrecision: '4',
    priceFilter: { tickSize: '0.01' },
    lotSizeFilter: { basePrecision: '0.0001' },
    filters: [
      { filterType: 'PRICE_FILTER', tickSize: '0.01' },
      { filterType: 'LOT_SIZE', stepSize: '0.0001' },
    ],
  };
  if (path.endsWith('/info'))
    return {
      allPerpMetas: [{ universe: [{ name: 'BTC', szDecimals: 4 }] }],
      candleSnapshot: days.map((t) => ({ t, o: '100', h: '120', l: '90', c: '114' })),
      allMids: { BTC: '110' },
      meta: { universe: [{ name: 'BTC', szDecimals: 4 }] },
      spotMeta: { tokens: [], universe: [] },
      maxBuilderFee: 100,
      userRole: { role: 'user' },
      perpDexs: [null],
    }[data.type];
  return {
    '/api/v3/klines': bars,
    '/api/v3/ticker/price': ticker,
    '/api/v3/exchangeInfo': { symbols: [info] },
    '/v5/market/kline': bybit(bars),
    '/v5/market/tickers': bybit([ticker]),
    '/v5/market/instruments-info': bybit([info]),
    '/api/v2/spot/market/candles': bitget(bars),
    '/api/v2/spot/market/tickers': bitget([ticker]),
    '/api/v2/spot/public/symbols': bitget([info]),
    '/api/v5/market/candles': okx(bars),
    '/api/v5/market/ticker': okx([ticker]),
    '/api/v5/public/instruments': okx([{ tickSz: '0.01', lotSz: '0.0001' }]),
    '/api/v4/spot/candlesticks': days.map((t) => [
      String(t / 1000),
      '1',
      '114',
      '120',
      '90',
      '100',
      '1',
      'true',
    ]),
    '/api/v4/spot/tickers': [ticker],
    '/api/v4/spot/currency_pairs/BTC_USDT': { precision: 2, amount_precision: 4 },
    '/products/BTC-USD/candles': days.map((t) => [t / 1000, 90, 120, 100, 114, 1]),
    '/products/BTC-USD/ticker': ticker,
    '/products/BTC-USD': { quote_increment: '0.01', base_increment: '0.0001' },
    '/api/v1/market/candles': kucoin(days.map((t) => [String(t / 1000), '100', '114', '120', '90'])),
    '/api/v1/market/orderbook/level1': kucoin(ticker),
    '/api/v2/symbols/BTC-USDT': kucoin({ priceIncrement: '0.01', baseIncrement: '0.0001' }),
    '/0/public/OHLC': {
      error: [],
      result: { XXBTZUSD: days.map((t) => [t / 1000, '100', '120', '90', '114']), last: 1 },
    },
    '/0/public/Ticker': { error: [], result: { XXBTZUSD: { c: ['110'] } } },
    '/0/public/AssetPairs': { error: [], result: { XXBTZUSD: { tick_size: '0.01', lot_decimals: 4 } } },
    '/market/history/kline': {
      status: 'ok',
      data: days.flatMap((t) =>
        Array.from({ length: 24 }, (_, i) => ({
          id: t / 1000 + i * 3600,
          open: 100,
          high: 120,
          low: 90,
          close: 114,
        })),
      ),
    },
    '/market/detail/merged': { status: 'ok', tick: { close: 110 } },
    '/v2/settings/common/symbols': { status: 'ok', data: [{ sc: 'btcusdt', tap: 4, tpp: 2 }] },
  }[path];
}
