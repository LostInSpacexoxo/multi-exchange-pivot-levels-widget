#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
import { Command } from 'commander';
import {
  cancelOwned,
  compare,
  disclosure,
  execute,
  exportHtml,
  levels,
  planOrder,
  type Snapshot,
  serve,
  venues,
} from './index.js';

const program = new Command()
  .name('pivot-levels')
  .version('0.1.0')
  .description('Completed UTC pivot levels · public market data')
  .configureOutput({ writeErr: () => console.error('Invalid command or arguments. See --help.') });
const command = (name: string, description: string) =>
  program.command(name).description(description).option('--json', 'machine-readable output');
const asset = (c: Command) => c.option('--asset <symbol>', 'BTC or ETH', 'BTC');
const venue = (c: Command) => asset(c).option('--exchange <name>', venues.join(', '), 'binance');
const period = (c: Command) =>
  c
    .option('--period <period>', 'daily or weekly', 'daily')
    .option('--method <method>', 'classic, camarilla or woodie', 'classic');
const order = (c: Command) =>
  period(venue(c))
    .requiredOption('--level <level>', 'support (buy) or resistance (sell), e.g. S1')
    .requiredOption('--quantity <amount>', 'base asset units');
const guarded = (c: Command) =>
  c.option('--live', 'enable real orders with --confirm').option('--confirm', 'confirm this live action');
function print(data: unknown, json: boolean) {
  if (json) console.log(JSON.stringify(data));
  else console.table(data);
}
function row(d: Snapshot) {
  const distance = (n: Snapshot['above']) => (n ? `${n.name} ${n.percent.toFixed(2)}%` : '—');
  return {
    exchange: d.exchange,
    asset: d.asset,
    period: d.period,
    method: d.method,
    source: new Date(d.source.time).toISOString().slice(0, 10),
    price: d.price,
    ...Object.fromEntries(Object.entries(d.levels).map(([k, v]) => [k, Number(v.toFixed(4))])),
    below: distance(d.below),
    above: distance(d.above),
  };
}
venue(period(command('levels', 'Show levels from one venue'))).action(async (opts) => {
  const d = await levels(opts);
  print(opts.json ? d : [row(d)], opts.json);
});
asset(period(command('compare', 'Compare all ten venues'))).action(async (opts) => {
  const results = await compare(opts);
  print(opts.json ? results : results.map((r) => ('error' in r ? r : row(r))), opts.json);
  if (results.some((r) => 'error' in r)) process.exitCode = 1;
});
command('serve', 'Serve public data, iframe and script')
  .option('--port <port>', 'HTTP port', '8787')
  .option('--host <host>', 'bind address', '127.0.0.1')
  .action(async (opts) => {
    if (!/^\d+$/.test(opts.port) || Number(opts.port) > 65535) throw new Error('Invalid port');
    const server = await serve(Number(opts.port), opts.host);
    const addr = server.address();
    if (addr && typeof addr !== 'string')
      print(
        { url: `http://${addr.family === 'IPv6' ? `[${addr.address}]` : addr.address}:${addr.port}/iframe` },
        opts.json,
      );
  });
venue(period(command('export', 'Write a self-contained HTML snapshot')))
  .option('--theme <name>', 'dark or light', 'dark')
  .option('--out <file>', 'destination', 'pivots.html')
  .action(async (opts) => {
    const html = await exportHtml(opts);
    await writeFile(opts.out, html, { flag: 'wx' });
    print({ file: opts.out }, opts.json);
  });
order(command('plan-order', 'Preview a rounded limit order')).action(async (opts) => {
  const plan = await planOrder(opts);
  print(
    opts.json ? plan : { ...plan, caps: JSON.stringify(plan.caps), checks: JSON.stringify(plan.checks) },
    opts.json,
  );
});
guarded(order(command('execute', 'Preview or place a limit order'))).action(async (opts) => {
  const result = await execute(opts, opts);
  const { plan, ...status } = result;
  print(
    opts.json
      ? result
      : {
          ...status,
          ...plan,
          caps: JSON.stringify(result.plan.caps),
          checks: JSON.stringify(result.plan.checks),
        },
    opts.json,
  );
});
guarded(venue(command('cancel-owned', 'Preview or cancel a journaled order')))
  .requiredOption('--order-id <id>', 'venue order identifier')
  .action(async (opts) => {
    print(await cancelOwned(opts, opts), opts.json);
  });
if (process.argv.includes('--live')) console.error(disclosure);
try {
  await program.parseAsync();
} catch (e) {
  const message =
    e instanceof Error && !('code' in e)
      ? e.message
      : 'Operation failed. Check the address, file or journal.';
  console.error(process.argv.includes('--json') ? JSON.stringify({ error: message }) : message);
  process.exitCode = 1;
}
