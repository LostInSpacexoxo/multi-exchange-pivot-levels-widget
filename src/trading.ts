import { createHash } from 'node:crypto';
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
import type { Query } from './domain.js';

function required(name: string) {
  const v = process.env[name];
  if (!v?.trim()) throw new Error(`Missing ${name}`);
  return v;
}

export interface Limit {
  side: 'buy' | 'sell';
  price: string;
  quantity: string;
}
function accepted(value: unknown, filled = false) {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) throw new Error('Unsafe order identifier');
  if (
    (typeof value !== 'string' && typeof value !== 'number') ||
    !/^[-a-zA-Z0-9_]{1,128}$/.test(String(value))
  )
    throw new Error('Missing order identifier');
  return { orderId: String(value), filled };
}
export function trader(q: Pick<Query, 'exchange' | 'asset'>) {
  const prefix = q.exchange.toUpperCase();
  const symbol = market(q);
  const hyper = q.exchange === 'hyperliquid';
  const apiKey = hyper ? '' : required(`${prefix}_API_KEY`);
  const apiSecret = required(hyper ? 'HYPERLIQUID_PRIVATE_KEY' : `${prefix}_API_SECRET`);
  const apiPass = ['okx', 'bitget', 'kucoin', 'coinbase'].includes(q.exchange)
    ? required(`${prefix}_PASSPHRASE`)
    : '';
  const account = q.exchange === 'htx' ? required('HTX_ACCOUNT_ID') : '';
  const owner = createHash('sha256')
    .update(JSON.stringify([prefix, apiKey, apiSecret, apiPass, account]))
    .digest('hex');
  const creds = { apiKey, apiSecret };
  const binance = () =>
    new Binance({ api_key: apiKey, api_secret: apiSecret, disableTimeSync: true }, network);
  const bybit = () => new Bybit({ key: apiKey, secret: apiSecret }, network);
  const gate = () => new Gate(creds, network);
  const kucoin = () => new Kucoin({ ...creds, apiPassphrase: apiPass }, network);
  const coinbase = () => new Coinbase({ ...creds, apiPassphrase: apiPass }, network);
  const okx = () => new OKX({ ...creds, apiPass }, network);
  const bitget = () => new Bitget({ ...creds, apiPass }, network);
  const kraken = () => new Kraken(creds, network);
  const htx = () => new HTX(creds, network);
  const hl = () => new Hyperliquid({ privateKey: apiSecret }, network);
  async function submit({ price, side, quantity: size }: Limit) {
    switch (q.exchange) {
      case 'binance': {
        const r = await binance().submitNewOrder({
          symbol,
          side: side === 'buy' ? 'BUY' : 'SELL',
          type: 'LIMIT',
          quantity: size,
          price,
          timeInForce: 'GTC',
          newOrderRespType: 'RESULT',
        });
        return accepted(r.orderId, r.status === 'FILLED');
      }
      case 'bybit': {
        const r = await bybit().submitOrder({
          category: 'spot',
          symbol,
          side: side === 'buy' ? 'Buy' : 'Sell',
          orderType: 'Limit',
          qty: size,
          price,
        });
        if (!r.retCode) return accepted(r.result.orderId);
        break;
      }
      case 'okx': {
        const [r] = await okx().submitOrder({
          instId: symbol,
          tdMode: 'cash',
          side,
          ordType: 'limit',
          px: price,
          sz: size,
        });
        if (r?.sCode === '0') return accepted(r.ordId);
        break;
      }
      case 'bitget': {
        const r = await bitget().spotSubmitOrder({
          symbol,
          side,
          orderType: 'limit',
          price,
          size,
          force: 'gtc',
        });
        if (r.code === '00000') return accepted(r.data.orderId);
        break;
      }
      case 'gateio': {
        const r = await gate().submitSpotOrder({
          currency_pair: symbol,
          type: 'limit',
          price,
          amount: size,
          side,
        });
        return accepted(r.id, r.status === 'closed');
      }
      case 'kucoin': {
        const r = await kucoin().submitHFOrder({ symbol, type: 'limit', price, size, side });
        return accepted(r.data.orderId);
      }
      case 'coinbase': {
        const r = await coinbase().submitOrder({ product_id: symbol, type: 'limit', price, size, side });
        return accepted(r.id, r.status === 'done');
      }
      case 'htx': {
        const r = await htx().submitOrder({
          'account-id': account,
          symbol,
          type: side === 'buy' ? 'buy-limit' : 'sell-limit',
          price,
          amount: size,
        });
        return accepted(r.data);
      }
      case 'kraken': {
        const r = await kraken().submitOrder({
          pair: symbol,
          type: side,
          ordertype: 'limit',
          volume: size,
          price,
        });
        return accepted(r.result.txid?.[0]);
      }
      case 'hyperliquid': {
        const r = await hl().submitLimitOrder({ symbol, price, size, side });
        const status = r.status === 'ok' && r.response.data.statuses[0];
        if (status && 'resting' in status) return accepted(status.resting.oid);
        if (status && 'filled' in status) return accepted(status.filled.oid, true);
        break;
      }
    }
    throw new Error('Unconfirmed submission');
  }
  async function cancel(orderId: string) {
    switch (q.exchange) {
      case 'binance': {
        const r = await binance().cancelOrder({ symbol, orderId });
        return String(r.orderId) === orderId && r.status === 'CANCELED';
      }
      case 'gateio': {
        const r = await gate().cancelSpotOrder({ order_id: orderId, currency_pair: symbol });
        return r.id === orderId && r.status === 'cancelled';
      }
      case 'coinbase': {
        // 1.6.0 cancelOrder serializes the product as body=[object Object].
        // Use the same signed SDK method with its typed query envelope.
        const r = await coinbase().deletePrivate(`/orders/${orderId}`, { query: { product_id: symbol } });
        return r === orderId;
      }
      case 'kraken': {
        const r = await kraken().cancelOrder({ txid: orderId });
        return r.result.count === 1 && !r.result.pending;
      }
      case 'kucoin': {
        const { data } = await kucoin().cancelHFOrderSync({ orderId, symbol });
        return data.orderId === orderId && ['done', 'cancelled', 'canceled', 'filled'].includes(data.status);
      }
      case 'hyperliquid': {
        const r = await hl().cancelOrders({ cancels: [{ a: symbol, o: Number(orderId) }] });
        return r.status === 'ok' && r.response.data.statuses[0] === 'success';
      }
      case 'htx': {
        const api = htx();
        const r = await api.cancelOrderById({ orderId, symbol });
        if (r.data !== orderId) return false;
        const { data } = await api.getOrder({ orderId });
        return String(data.id) === orderId && ['canceled', 'partial-canceled', 'filled'].includes(data.state);
      }
      case 'okx': {
        const api = okx(),
          params = { instId: symbol, ordId: orderId };
        const [r] = await api.cancelOrder(params);
        if (r?.sCode !== '0' || r.ordId !== orderId) return false;
        const [order] = await api.getOrderDetails(params);
        return order?.ordId === orderId && ['canceled', 'filled'].includes(order.state);
      }
      case 'bybit': {
        const api = bybit(),
          params = { category: 'spot' as const, symbol, orderId };
        const r = await api.cancelOrder(params);
        if (r.retCode || r.result.orderId !== orderId) return false;
        const { result } = await api.getHistoricOrders(params);
        return result.list.some(
          (row) =>
            row.orderId === orderId &&
            ['Cancelled', 'PartiallyFilledCanceled', 'Filled'].includes(row.orderStatus),
        );
      }
      case 'bitget': {
        const api = bitget();
        const r = await api.spotCancelOrder({ symbol, orderId });
        if (r.data.orderId !== orderId) return false;
        const { data } = await api.getSpotOrder({ orderId });
        return data.some((row) => row.orderId === orderId && ['cancelled', 'filled'].includes(row.status));
      }
    }
  }
  return { owner, submit, cancel };
}
