# multi-exchange-pivot-levels-widget

```sh
npm install multi-exchange-pivot-levels-widget
npx pivot-levels levels --exchange coinbase --asset BTC
npx pivot-levels serve
```

**Hyperliquid fee disclosure.** The installed `@siebly/hyperliquid-api` 1.2.0 SDK sets the `SIEBLY` referral code and may automatically approve a **0.1% builder fee** during signed trading. Live mode can change account settings. All examples below use public data or dry runs.

For a GitHub install with Node.js 22.16+ and npm, use

```sh
npm install github:LostInSpacexoxo/multi-exchange-pivot-levels-widget
npx pivot-levels --help
```

Use a recent Node 24 release for development. The CLI and library use Node's built-in SQLite. The widget runs in a modern browser with plain JavaScript. No build step, credentials or tracking scripts are needed in the host page.

## Embed a chart

Run `npx pivot-levels serve` and open [the preview](http://127.0.0.1:8787/iframe). Paste this tag into the body of a page where the chart should appear. Each instance has its own shadow root.

```html
<script src="http://127.0.0.1:8787/widget.js"
  data-exchange="kraken" data-asset="ETH" data-period="weekly"
  data-method="camarilla" data-theme="light"></script>
```

An iframe uses the same options as query parameters.

```html
<iframe title="Bitcoin pivot levels" width="100%" height="780"
  src="http://127.0.0.1:8787/iframe?exchange=binance&amp;asset=BTC&amp;period=daily&amp;method=classic&amp;theme=dark"></iframe>
```

Defaults are `binance`, `BTC`, `daily`, `classic` and `dark`. Choose BTC or ETH, daily or weekly levels, classic, camarilla or woodie formulas and a dark or light theme. The SVG shows up to 30 **completed daily** candles and the current quote. Below and Above show the closest levels on either side, with absolute price gaps and percentages of the quote. An exact match has zero distance. Expand Level values for a text table.

The server accepts GET on `/`, `/iframe`, `/widget.js` and [`/api/levels`](http://127.0.0.1:8787/api/levels?exchange=coinbase&asset=BTC&period=daily&method=classic). Only the public JSON route allows cross-origin reads. It takes the four market options and returns the same snapshot as the library. It reports invalid parameters with HTTP 400 and incomplete or unavailable data with 502. The server coalesces requests for 30 seconds per market. Charts refresh every minute and flag failed refreshes, data older than two minutes or a UTC date change. The timestamp is the fetch time.

Loopback is local to the viewer. Use `--host` and `--port` to change the bind address deliberately. For a shared site serve both the script and API from the same HTTPS origin behind a rate-limiting proxy. The script resolves the API relative to its own origin. There are no trading routes.

For an offline file with all available period and method combinations, choose a new output filename and open the result in a browser. Its prices stay frozen.

```sh
npx pivot-levels export --exchange okx --asset ETH --theme light --out eth.html
```

## CLI and typed ESM

```sh
npx pivot-levels levels --exchange gateio --asset BTC --period weekly --method woodie
npx pivot-levels compare --asset ETH --method camarilla --json
npx pivot-levels levels --exchange coinbase --json
```

Commands default to tables. Add `--json` for machine-readable output. A failed venue in `compare` gets its own error row and the command exits nonzero after reporting the others. Here is a subset of a real Coinbase BTC-USD daily response captured on 2026-12-26 UTC.

```json
{
  "price": 48995.59,
  "source": {"time":1798156800000,"open":49181.35,"high":50681.33,"low":49053.9,"close":49873.28},
  "levels": {
    "P":49869.503333333334, "R1":50685.10666666667, "S1":49057.676666666666,
    "R2":51496.933333333334, "S2":48242.073333333334,
    "R3":52312.53666666667, "S3":47430.246666666666
  }
}
```

```js
import { levels, compare, planOrder, exportHtml } from 'multi-exchange-pivot-levels-widget'

const market = { exchange: 'kucoin', asset: 'BTC', period: 'weekly', method: 'classic' }
const snapshot = await levels(market)
console.log(snapshot.source, snapshot.levels, snapshot.below, snapshot.above)
console.log(await compare({ asset: 'ETH', method: 'woodie' }))
console.log(await planOrder({ ...market, level: 'S1', quantity: '0.0005' }))
const html = await exportHtml({ ...market, theme: 'light' })
```

TypeScript consumers can import `Query`, `Candle`, `Snapshot`, `OrderRequest` and `Permission` as types. Install matching Node declarations for TypeScript. Use `aggregate(candles, period, now)` and `pivots(candle, method)` for local calculations. Times are Unix milliseconds.

## Source periods and formulas

Daily uses the previous UTC calendar day. Weekly uses the previous Monday 00:00 UTC through the following Monday 00:00 UTC, end exclusive. The current period never contributes to its own levels. Open comes from the first source bar, H and L are the highest high and lowest low, and C is the last close. HTX requires 24 distinct aligned hours for each UTC day. Other adapters request UTC daily candles. Missing source days, duplicate timestamps, invalid OHLC ranges and nonpositive or nonfinite prices prevent calculation.

Let D = H − L.

- **Classic** uses P = (H + L + C) / 3.
- **Woodie** uses P = (H + L + 2C) / 4, weighting the previous close. Both Classic and Woodie use the following levels.

| Level | Resistance | Support |
| --- | --- | --- |
| 1 | 2P − L | 2P − H |
| 2 | P + D | P − D |
| 3 | H + 2(P − L) | L − 2(H − P) |

**Camarilla** uses P = (H + L + C) / 3. For k = 1, 2, 3, 4 use m = 12, 6, 4, 2 respectively. Rk = C + D × 1.1 / m and Sk = C − D × 1.1 / m.

## Venues and SDK defaults

This project uses the Siebly SDKs because they make request signing and typed endpoint calls easy. The clients handle the signing formats and provide TypeScript types for each venue. Public reads use REST. The table lists the installed versions and default signed request attribution observed on local HTTP mocks. The application leaves those fields to the clients.

| Exchange option | Market | npm / source | Attribution |
| --- | --- | --- | --- |
| gateio | USDT spot | [gateio-api 1.9.0](https://www.npmjs.com/package/gateio-api) · [GitHub](https://github.com/sieblyio/gateio-api) | X-Gate-Channel-Id gateapinode |
| kucoin | USDT spot | [kucoin-api 2.8.1](https://www.npmjs.com/package/kucoin-api) · [GitHub](https://github.com/sieblyio/kucoin-api) | KC-API-PARTNER NODESDK and partner signature |
| coinbase | USD Exchange spot | [coinbase-api 1.6.0](https://www.npmjs.com/package/coinbase-api) · [GitHub](https://github.com/sieblyio/coinbase-api) | cbnode client_oid prefix and cbnode/1.4.0 user agent |
| hyperliquid | USD perpetual mid | [@siebly/hyperliquid-api 1.2.0](https://www.npmjs.com/package/@siebly/hyperliquid-api) · [GitHub](https://github.com/sieblyio/hyperliquid-api) | setReferrer SIEBLY, builder fee approval and builder on approved orders |
| kraken | USD spot | [@siebly/kraken-api 1.3.1](https://www.npmjs.com/package/@siebly/kraken-api) · [GitHub](https://github.com/sieblyio/kraken-api) | broker AA56 N84G TOOP ELJQ |
| htx | USDT spot | [@siebly/htx-api 1.2.1](https://www.npmjs.com/package/@siebly/htx-api) · [GitHub](https://github.com/sieblyio/htx-api) | channel_code and client-order-id prefix AA8568bd0c |
| binance | USDT spot | [binance 3.9.0](https://www.npmjs.com/package/binance) · [GitHub](https://github.com/sieblyio/binance) | newClientOrderId prefix x-C5MUFJUJ on placement |
| bybit | USDT spot | [bybit-api 4.10.2](https://www.npmjs.com/package/bybit-api) · [GitHub](https://github.com/sieblyio/bybit-api) | X-Referer bybitapinode |
| okx | USDT spot | [okx-api 3.4.0](https://www.npmjs.com/package/okx-api) · [GitHub](https://github.com/sieblyio/okx-api) | tag 159881cb7207BCDE |
| bitget | USDT spot | [bitget-api 3.4.1](https://www.npmjs.com/package/bitget-api) · [GitHub](https://github.com/sieblyio/bitget-api) | X-CHANNEL-API-CODE hbnni |

Coinbase Exchange 1.6.0 serializes the product in `cancelOrder` as `body=[object Object]`. Cancellation uses that client's signed `deletePrivate` with its query envelope. The SDK still supplies all headers and signing. USD, USDT and perpetual mid quotes can differ. The comparison performs no FX conversion.

## Guarded Node orders

```sh
npx pivot-levels plan-order --exchange binance --level S1 --quantity 0.0005
npx pivot-levels execute --exchange kraken --level R2 --quantity 0.0005 --json
```

Both commands above are keyless previews. S1–S3 buy at support and R1–R3 sell at resistance. Camarilla also allows S4 and R4. Public instrument metadata supplies tick and lot sizes. Buy prices round down, sells round up and base size rounds down. Orders below an increment fail. The preview shows the rounded values, notional, limits and pass/fail checks. A preview cannot guarantee venue acceptance, account balances or minimum order values. Limit orders can fill immediately. Hyperliquid can open a leveraged position.

- `execute` and `cancel-owned` default to dry runs. Only adding **both** `--live` and `--confirm` enables private requests. In Node the second argument to `execute` or `cancelOwned` must explicitly contain both `live: true` and `confirm: true`. Review the fee disclosure first. Signed traffic has been tested against local mocks only.
- Credentials come only from the process environment. For spot, uppercase the exchange option and append `_API_KEY` and `_API_SECRET`. Coinbase Exchange, KuCoin, OKX and Bitget also need `_PASSPHRASE` with the same prefix. HTX requires `HTX_ACCOUNT_ID`. Hyperliquid uses `HYPERLIQUID_PRIVATE_KEY` alone. Disable HTTP tracing. Never put credentials in the browser or command line.
- Preview a cancellation with `npx pivot-levels cancel-owned --exchange binance --asset BTC --order-id "$ORDER_ID"` using the returned venue ID. Even a preview needs matching credentials to verify the local fingerprint. Only a journaled open order with matching venue, asset, credential fingerprint and ID can be claimed.
- One invocation places one limit order. SQLite reserves the entire rounded notional before signing under a write transaction in `~/.pivot-levels/orders.sqlite`. Caps are 100 per order, 250 per rolling hour, 500 per UTC day and three open or unresolved orders across venues. USD and USDT count at parity, rounded up to cents. Fees are separate. Use one protected, persistent home directory for all processes sharing a budget. Separate machines or journals do not coordinate.
- Partial fills retain the full reservation. Closing an order frees its slot while its notional still counts through both time windows. A later failed leg leaves any earlier order in place. No automatic retry or rollback occurs. An ambiguous request, crash or unconfirmed cancellation keeps its slot and blocks new placement on that market. There is no background reconciliation. Fills after placement can also leave slots occupied. Stop trading, inspect the venue's orders and fills and reconcile the journal against confirmed terminal states before resuming. Never delete the journal to clear a limit.

## Development

```sh
npm ci
npm run typecheck
npm run build
npm run lint
npm test
npm run verify:package
RUN_LIVE_TESTS=1 npm run test:live
```

Offline tests route SDK HTTP traffic to loopback with generated dummy credentials. Package verification packs, scans, installs in a temporary project and checks CLI help, ESM and strict TypeScript consumption. The live test refuses to run without the opt-in. It checks daily and weekly public data through the server and fails if any venue fails. No private requests are made.

[MIT license](LICENSE)
