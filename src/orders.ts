import { Decimal as BaseDecimal } from 'decimal.js';

import { market, preventTracing } from './clients.js';
import { day, positive, type Query, query } from './domain.js';
import { levels } from './feeds.js';
import { budget, caps, claim, finish } from './journal.js';
import { precision } from './precision.js';
import { trader } from './trading.js';

const Decimal = BaseDecimal.clone({ precision: 64 });
export const disclosure = 'Hyperliquid SDK 1.2.0 sets a referral code and may approve a 0.1% builder fee.';
export interface OrderRequest extends Partial<Query> {
  level: string;
  quantity: string;
}
export interface Permission {
  live?: boolean;
  confirm?: boolean;
}
function guard({ live, confirm }: Permission) {
  if (live !== true) return false;
  if (confirm !== true) throw new Error('Live trading requires explicit confirmation');
  preventTracing();
  return true;
}
async function prepare(input: OrderRequest, live: boolean) {
  const q = query(input);
  const { level, quantity } = input;
  if (
    typeof level !== 'string' ||
    !/^[SR][1-4]$/.test(level) ||
    typeof quantity !== 'string' ||
    !/^\d{1,12}(\.\d{1,18})?$/.test(quantity)
  )
    throw new Error('Expected S1–S4 or R1–R4 and a positive decimal quantity');
  const current = await levels(q);
  const raw = current.levels[level];
  if (!raw || raw <= 0) throw new Error('Level unavailable');
  const { tick, lot } = await precision(q, raw).catch(() => {
    throw new Error('Venue precision unavailable');
  });
  const side = level.startsWith('S') ? ('buy' as const) : ('sell' as const);
  const price = new Decimal(raw.toPrecision(15))
    .div(tick)
    .toDecimalPlaces(0, side === 'buy' ? Decimal.ROUND_FLOOR : Decimal.ROUND_CEIL)
    .mul(tick);
  const size = new Decimal(quantity).div(lot).floor().mul(lot);
  if (!price.isPositive() || price.isZero() || size.isZero()) throw new Error('Below venue increments');
  const notional = price.mul(size);
  const cents = notional.mul(100).ceil().toNumber();
  if (!Number.isSafeInteger(cents) || !positive(cents)) throw new Error('Invalid notional');
  const plan = {
    ...q,
    symbol: market(q),
    level,
    side,
    price: price.toFixed(),
    quantity: size.toFixed(),
    notional: notional.toFixed(),
    tick,
    lot,
    caps,
  };
  if (day(Date.now()) !== day(current.asOf) || Date.now() - current.asOf > 60000)
    throw new Error('Stale plan');
  const client = live ? trader(q) : undefined;
  const { checks, id } = budget(q, cents, client && { owner: client.owner, plan: JSON.stringify(plan) });
  return { client, id, plan: { ...plan, checks } };
}
export async function planOrder(input: OrderRequest) {
  return (await prepare(input, false)).plan;
}
export async function execute(input: OrderRequest, permission: Permission = {}) {
  const { client, id, plan } = await prepare(input, guard(permission));
  if (!client) return { dryRun: true, plan } as const;
  try {
    const result = await client.submit(plan);
    finish(id, result.filled ? 'closed' : 'open', result.orderId);
    return { dryRun: false, plan, ...result } as const;
  } catch {
    finish(id, 'unknown');
    throw new Error(
      `Submission unconfirmed, journal entry ${id} remains reserved. Reconcile before retrying.`,
    );
  }
}
export async function cancelOwned(
  input: Pick<Query, 'exchange' | 'asset'> & { orderId: string },
  permission: Permission = {},
) {
  const live = guard(permission);
  const q = query(input);
  const { orderId } = input;
  if (typeof orderId !== 'string' || !/^[-a-zA-Z0-9_]{1,128}$/.test(orderId))
    throw new Error('Invalid order ID');
  const client = trader(q);
  const id = claim(q, client.owner, orderId, live);
  const plan = { exchange: q.exchange, asset: q.asset, orderId };
  if (!live) return { dryRun: true, ...plan };
  try {
    if (!(await client.cancel(orderId))) throw new Error();
    finish(id, 'closed');
    return { dryRun: false, ...plan };
  } catch {
    finish(id, 'unknown');
    throw new Error(
      `Cancellation unconfirmed, journal entry ${id} remains reserved. Reconcile before retrying.`,
    );
  }
}
