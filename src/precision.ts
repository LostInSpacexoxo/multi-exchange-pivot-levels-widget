import { Decimal } from 'decimal.js';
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
import { positive, type Query } from './domain.js';

function step(places: unknown) {
  if (typeof places === 'string' && /^\d+$/.test(places)) places = Number(places);
  if (typeof places !== 'number' || !Number.isInteger(places) || places < 0 || places > 18)
    throw new Error('Invalid precision');
  return new Decimal(10).pow(-places).toFixed();
}
function increments(tick: unknown, lot: unknown) {
  positive(tick);
  positive(lot);
  return { tick: String(tick), lot: String(lot) };
}
export async function precision(q: Query, level: number) {
  const symbol = market(q);
  switch (q.exchange) {
    case 'binance': {
      const { symbols } = await new Binance({ disableTimeSync: true }, network).getExchangeInfo({ symbol });
      const filters = symbols.find((s) => s.symbol === symbol)?.filters;
      return increments(
        filters?.find((f) => f.filterType === 'PRICE_FILTER')?.tickSize,
        filters?.find((f) => f.filterType === 'LOT_SIZE')?.stepSize,
      );
    }
    case 'bybit': {
      const { result } = await new Bybit({}, network).getInstrumentsInfo({ category: 'spot', symbol });
      const row = result.list[0];
      return increments(row?.priceFilter.tickSize, row?.lotSizeFilter.basePrecision);
    }
    case 'bitget': {
      const { data } = await new Bitget({}, network).getSpotSymbolInfo({ symbol });
      return increments(step(data[0]?.pricePrecision), step(data[0]?.quantityPrecision));
    }
    case 'okx': {
      const [row] = await new OKX({}, network).getInstruments({ instType: 'SPOT', instId: symbol });
      return increments(row?.tickSz, row?.lotSz);
    }
    case 'gateio': {
      const row = await new Gate({}, network).getSpotCurrencyPair({ currency_pair: symbol });
      return increments(step(row.precision), step(row.amount_precision));
    }
    case 'kucoin': {
      const { data } = await new Kucoin({}, network).getSymbol({ symbol });
      return increments(data.priceIncrement, data.baseIncrement);
    }
    case 'coinbase': {
      const row = await new Coinbase({}, network).getProduct({ product_id: symbol });
      return increments(row.quote_increment, row.base_increment);
    }
    case 'kraken': {
      const { result } = await new Kraken({}, network).getAssetPairs({ pair: symbol });
      const row = Object.values(result)[0];
      return increments(row?.tick_size ?? step(row?.pair_decimals), step(row?.lot_decimals));
    }
    case 'htx': {
      const { data } = await new HTX({}, network).getTradingSymbols();
      const row = data.find((r) => r.sc === symbol);
      return increments(step(row?.tpp), step(row?.tap));
    }
    case 'hyperliquid': {
      const { universe } = await new Hyperliquid({}, network).getPerpMetadata();
      const places = universe.find((r) => r.name === symbol)?.szDecimals;
      if (places === undefined) throw new Error('No matching asset');
      // Perps allow integer prices, otherwise five significant digits and 6 - szDecimals decimals.
      return increments(
        step(Math.max(0, Math.min(6 - places, 4 - Math.floor(Math.log10(level))))),
        step(places),
      );
    }
  }
}
