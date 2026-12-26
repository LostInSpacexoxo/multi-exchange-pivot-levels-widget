export const venues = [
  'gateio',
  'kucoin',
  'coinbase',
  'hyperliquid',
  'kraken',
  'htx',
  'binance',
  'bybit',
  'okx',
  'bitget',
] as const;
export const methods = ['classic', 'camarilla', 'woodie'] as const;
export const periods = ['daily', 'weekly'] as const;
export type Exchange = (typeof venues)[number];
export type Method = (typeof methods)[number];
export type Period = (typeof periods)[number];
export type Asset = 'BTC' | 'ETH';
export interface Query {
  exchange: Exchange;
  asset: Asset;
  period: Period;
  method: Method;
}
export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}
export const DAY = 86400000;
export function query(input: Partial<Record<keyof Query, string>> = {}): Query {
  const { exchange = 'binance', asset = 'BTC', period = 'daily', method = 'classic' } = input;
  if (
    !(venues as readonly string[]).includes(exchange) ||
    !['BTC', 'ETH'].includes(asset) ||
    !(periods as readonly string[]).includes(period) ||
    !(methods as readonly string[]).includes(method)
  )
    throw new Error('Invalid exchange, asset, period or method');
  return { exchange, asset, period, method } as Query;
}
export function positive(x: unknown) {
  if (typeof x !== 'number' && !(typeof x === 'string' && /^\d+(\.\d+)?$/.test(x)))
    throw new Error('Invalid number');
  const n = Number(x);
  if (!Number.isFinite(n) || n <= 0) throw new Error('Invalid number');
  return n;
}
export function validate(c: Candle) {
  const { open, high, low, close } = c;
  if (
    ![open, high, low, close].every((x) => Number.isFinite(x) && x > 0) ||
    low > Math.min(open, close) ||
    high < Math.max(open, close)
  )
    throw new Error('Invalid candle');
  return c;
}
export function pivots(
  c: Pick<Candle, 'open' | 'high' | 'low' | 'close'>,
  method: Method,
): Record<string, number> {
  const { high: h, low: l, close } = validate({ ...c, time: 0 });
  if (!methods.includes(method)) throw new Error('Invalid method');
  const P = method === 'woodie' ? (h + l + 2 * close) / 4 : (h + l + close) / 3;
  const range = h - l;
  if (method === 'camarilla') {
    const result: Record<string, number> = { P };
    [12, 6, 4, 2].forEach((m, i) => {
      const shift = (range * 1.1) / m;
      result[`R${i + 1}`] = close + shift;
      result[`S${i + 1}`] = close - shift;
    });
    return result;
  }
  return {
    P,
    R1: 2 * P - l,
    S1: 2 * P - h,
    R2: P + range,
    S2: P - range,
    R3: h + 2 * (P - l),
    S3: l - 2 * (h - P),
  };
}
export function day(now: number) {
  return Math.floor(now / DAY) * DAY;
}
export class PeriodError extends Error {}
export function sorted(bars: Candle[], unit = DAY) {
  const rows = bars.toSorted((a, b) => a.time - b.time);
  rows.forEach((c, i) => {
    validate(c);
    if (!Number.isSafeInteger(c.time) || c.time % unit !== 0 || rows[i - 1]?.time === c.time)
      throw new PeriodError('Invalid or duplicate candle timestamp');
  });
  return rows;
}
export function combine(rows: Candle[]): Candle {
  const first = rows[0],
    last = rows.at(-1);
  if (!first || !last) throw new PeriodError('Incomplete period');
  return {
    ...first,
    high: Math.max(...rows.map((r) => r.high)),
    low: Math.min(...rows.map((r) => r.low)),
    close: last.close,
  };
}
export function aggregate(bars: Candle[], period: Period, now = Date.now()) {
  const weekly = period === 'weekly';
  const end = day(now) - (weekly ? (new Date(now).getUTCDay() + 6) % 7 : 0) * DAY;
  const start = end - (weekly ? 7 : 1) * DAY;
  const rows = sorted(bars).filter((r) => r.time >= start && r.time < end);
  for (let t = start; t < end; t += DAY) {
    if (!rows.some((r) => r.time === t))
      throw new PeriodError(
        `Incomplete ${period} period, missing ${new Date(t).toISOString().slice(0, 10)} UTC`,
      );
  }
  return combine(rows);
}
export function snapshot(q: Query, bars: Candle[], ticker: unknown, now = Date.now()) {
  const price = positive(ticker);
  const candles = sorted(bars).filter((c) => c.time < day(now));
  const source = aggregate(candles, q.period, now);
  const levels = pivots(source, q.method);
  const nearest = Object.entries(levels)
    .map(([name, value]) => ({
      name,
      value,
      distance: Math.abs(value - price),
      percent: (100 * Math.abs(value - price)) / price,
    }))
    .sort((a, b) => a.distance - b.distance);
  return {
    ...q,
    asOf: now,
    price,
    source,
    levels,
    candles: candles.slice(-30),
    below: nearest.find((l) => l.value <= price) ?? null,
    above: nearest.find((l) => l.value >= price) ?? null,
  };
}
export type Snapshot = ReturnType<typeof snapshot>;
