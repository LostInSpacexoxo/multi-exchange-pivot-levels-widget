import {
  Binance,
  Bitget,
  Bybit,
  Coinbase,
  Gate,
  HTX,
  Hyperliquid,
  Kraken,
  Kucoin,
  market,
  network,
  OKX,
} from './clients.js';
import {
  type Candle,
  combine,
  DAY,
  day,
  PeriodError,
  positive,
  type Query,
  query,
  snapshot,
  sorted,
  venues,
} from './domain.js';

function candle(time: unknown, open: unknown, high: unknown, low: unknown, close: unknown): Candle {
  return {
    time: positive(time),
    open: positive(open),
    high: positive(high),
    low: positive(low),
    close: positive(close),
  };
}
function standard([t, o, h, l, c]: readonly unknown[]) {
  return candle(t, o, h, l, c);
}
function fromHours(hours: Candle[]) {
  const groups = new Map<number, Candle[]>();
  for (const h of sorted(hours, DAY / 24)) {
    const t = day(h.time);
    const group = groups.get(t) ?? [];
    group.push(h);
    groups.set(t, group);
  }
  return [...groups.values()].filter((g) => g.length === 24).map(combine);
}
export async function feed(q: Query, now = Date.now()) {
  const symbol = market(q),
    limit = 32,
    startTime = day(now) - (limit - 1) * DAY;
  const product = { product_id: symbol },
    pair = { pair: symbol },
    gate = { currency_pair: symbol },
    spot = { category: 'spot' as const, symbol };
  switch (q.exchange) {
    case 'binance': {
      const api = new Binance({ disableTimeSync: true }, network);
      const [bars, t] = await Promise.all([
        api.getKlines({ symbol, interval: '1d', limit }),
        api.getSymbolPriceTicker({ symbol }),
      ]);
      return { bars: bars.map(standard), price: Array.isArray(t) ? t[0]?.price : t.price };
    }
    case 'bybit': {
      const api = new Bybit({}, network);
      const [bars, t] = await Promise.all([
        api.getKline({ ...spot, interval: 'D', limit }),
        api.getTickers(spot),
      ]);
      if (bars.retCode || t.retCode) throw new Error();
      return { bars: bars.result.list.map(standard), price: t.result.list[0]?.lastPrice };
    }
    case 'bitget': {
      const api = new Bitget({}, network);
      const [bars, t] = await Promise.all([
        api.getSpotCandles({ symbol, granularity: '1Dutc', limit: String(limit) }),
        api.getSpotTicker({ symbol }),
      ]);
      return { bars: bars.data.map(standard), price: t.data[0]?.lastPr };
    }
    case 'okx': {
      const api = new OKX({}, network);
      const [bars, t] = await Promise.all([
        api.getCandles({ instId: symbol, bar: '1Dutc', limit: String(limit) }),
        api.getTicker({ instId: symbol }),
      ]);
      return { bars: bars.filter((r) => String(r[8]) === '1').map(standard), price: t[0]?.last };
    }
    case 'gateio': {
      const api = new Gate({}, network);
      const [bars, t] = await Promise.all([
        api.getSpotCandles({ ...gate, interval: '1d', limit }),
        api.getSpotTicker(gate),
      ]);
      return {
        bars: bars
          .filter((r) => String(r[7]) !== 'false')
          .map(([ts, , c, h, l, o]) => candle(positive(ts) * 1000, o, h, l, c)),
        price: t[0]?.last,
      };
    }
    case 'coinbase': {
      const api = new Coinbase({}, network);
      const [bars, t] = await Promise.all([
        api.getProductCandles({
          ...product,
          granularity: 86400,
          start: new Date(startTime).toISOString(),
          end: new Date(now).toISOString(),
        }),
        api.getProductTicker(product),
      ]);
      return {
        bars: (bars as unknown[][]).map(([ts, l, h, o, c]) => candle(positive(ts) * 1000, o, h, l, c)),
        price: t.price as unknown,
      };
    }
    case 'kucoin': {
      const api = new Kucoin({}, network);
      const [bars, t] = await Promise.all([
        api.getKlines({ symbol, type: '1day', startAt: startTime / 1000 }),
        api.getTicker({ symbol }),
      ]);
      return {
        bars: bars.data.map(([ts, o, c, h, l]) => candle(positive(ts) * 1000, o, h, l, c)),
        price: t.data.price,
      };
    }
    case 'kraken': {
      const api = new Kraken({}, network);
      const [bars, t] = await Promise.all([
        api.getCandles({ ...pair, interval: 1440, since: startTime / 1000 }),
        api.getTicker(pair),
      ]);
      const rows = Object.values(bars.result).find((v) => typeof v !== 'number');
      return {
        bars: (rows ?? []).map(([ts, o, h, l, c]) => candle(positive(ts) * 1000, o, h, l, c)),
        price: Object.values(t.result)[0]?.c[0],
      };
    }
    case 'htx': {
      const api = new HTX({}, network);
      const [bars, t] = await Promise.all([
        api.getKlines({ symbol, period: '60min', size: limit * 24 }),
        api.getTicker({ symbol }),
      ]);
      return {
        bars: fromHours(bars.data.map((r) => candle(r.id * 1000, r.open, r.high, r.low, r.close))),
        price: t.tick.close,
      };
    }
    case 'hyperliquid': {
      const api = new Hyperliquid({}, network);
      const [bars, t] = await Promise.all([
        api.getCandles({ coin: symbol, interval: '1d', startTime, endTime: now }),
        api.getAllMids(),
      ]);
      return { bars: bars.map((r) => candle(r.t, r.o, r.h, r.l, r.c)), price: t[symbol] };
    }
  }
}
export async function levels(input: Partial<Query> = {}) {
  const q = query(input);
  try {
    const now = Date.now();
    const { bars, price } = await feed(q, now);
    return snapshot(q, bars, price, now);
  } catch (e) {
    if (e instanceof PeriodError) throw e;
    throw new Error(`${q.exchange} public data unavailable or invalid`);
  }
}
export async function compare(input: Partial<Omit<Query, 'exchange'>> = {}) {
  return Promise.all(
    venues.map(async (exchange) => {
      try {
        return await levels({ ...input, exchange });
      } catch (e) {
        return { exchange, error: (e as Error).message };
      }
    }),
  );
}
