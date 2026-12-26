export { SpotClient as HTX } from '@siebly/htx-api';
export { RestClient as Hyperliquid } from '@siebly/hyperliquid-api';
export { SpotClient as Kraken } from '@siebly/kraken-api';
export { MainClient as Binance } from 'binance';
export { RestClientV2 as Bitget } from 'bitget-api';
export { RestClientV5 as Bybit } from 'bybit-api';
export { CBExchangeClient as Coinbase } from 'coinbase-api';
export { RestClient as Gate } from 'gateio-api';
export { SpotClient as Kucoin } from 'kucoin-api';
export { RestClient as OKX } from 'okx-api';

import type { Query } from './domain.js';
export const network = { timeout: 12000, maxRedirects: 0 };
export function market({ exchange, asset }: Pick<Query, 'exchange' | 'asset'>) {
  switch (exchange) {
    case 'gateio':
      return `${asset}_USDT`;
    case 'kucoin':
    case 'okx':
      return `${asset}-USDT`;
    case 'coinbase':
      return `${asset}-USD`;
    case 'kraken':
      return `${asset === 'BTC' ? 'XBT' : asset}USD`;
    case 'hyperliquid':
      return asset;
    case 'htx':
      return `${asset.toLowerCase()}usdt`;
    default:
      return `${asset}USDT`;
  }
}

// Some SDKs register global HTTP logging interceptors at import time.
const traceFlags = [
  'CBTRACE',
  'GATETRACE',
  'KUCOINTRACE',
  'BITGETTRACE',
  'HTXTRACE',
  'KRAKENTRACE',
  'BYBITTRACE',
  'NODE_DEBUG',
  'NODE_DEBUG_NATIVE',
];
const tracing = () => traceFlags.some((name) => Boolean(process.env[name]));
const tracingAtImport = tracing();
export function preventTracing() {
  if (tracingAtImport || tracing()) throw new Error('Disable HTTP debug logging before live execution');
}
