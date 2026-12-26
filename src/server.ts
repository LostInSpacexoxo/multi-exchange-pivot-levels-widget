import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { day, methods, PeriodError, periods, type Query, query, snapshot } from './domain.js';
import { feed } from './feeds.js';

const widget = () => readFileSync(new URL('../public/widget.js', import.meta.url), 'utf8');
type View = Partial<Query> & { theme?: 'light' | 'dark' };
function page(input: View, embedded?: Record<string, unknown>) {
  const q = query(input);
  const theme = input.theme ?? 'dark';
  if (theme !== 'light' && theme !== 'dark') throw new Error('Invalid theme');
  const attrs = Object.entries({ ...q, theme })
    .map(([key, value]) => `data-${key}="${value}"`)
    .join(' ');
  const scripts = embedded
    ? `<script type="application/json">${JSON.stringify(embedded).replaceAll('<', '\\u003c')}</script><script ${attrs} data-static>${widget()}</script>`
    : `<script ${attrs} src="/widget.js"></script>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${q.asset} pivot levels</title><style>body{margin:0;background:${theme === 'dark' ? '#0c1019' : '#eef2f6'}}main{max-width:900px;margin:auto;padding:clamp(6px,2vw,24px)}</style></head><body><main>${scripts}</main></body></html>`;
}
export async function exportHtml(input: View = {}) {
  const q = query(input),
    now = Date.now();
  const { bars, price } = await feed(q, now).catch(() => {
    throw new Error('Public data unavailable');
  });
  const data: Record<string, unknown> = {};
  for (const period of periods)
    for (const method of methods) {
      const key = period + method;
      try {
        data[key] = snapshot({ ...q, period, method }, bars, price, now);
      } catch (e) {
        if (!(e instanceof PeriodError) || key === q.period + q.method) throw e;
        data[key] = { error: e.message };
      }
    }
  return page(input, data);
}
export function publicServer() {
  const cache = new Map<string, { time: number; data: ReturnType<typeof feed> }>();
  function get(q: Query) {
    const key = q.exchange + q.asset;
    const now = Date.now();
    const previous = cache.get(key);
    if (previous && now - previous.time < 30000 && day(previous.time) === day(now)) return previous;
    const entry = { time: now, data: feed(q, now) };
    cache.set(key, entry);
    return entry;
  }
  return createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; base-uri 'none'",
    );
    function send(status: number, body: string, type = 'application/json') {
      res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8` });
      res.end(body);
    }
    if (req.method !== 'GET') return send(405, '{"error":"GET only"}');
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const { pathname, searchParams } = url;
      if (pathname === '/widget.js' && !url.search) return send(200, widget(), 'text/javascript');
      const api = pathname === '/api/levels';
      if (!api && !['/', '/iframe'].includes(pathname)) return send(404, '{"error":"Not found"}');
      if (api) res.setHeader('Access-Control-Allow-Origin', '*');
      const allowed = api
        ? ['exchange', 'asset', 'period', 'method']
        : ['exchange', 'asset', 'period', 'method', 'theme'];
      for (const k of searchParams.keys())
        if (!allowed.includes(k) || searchParams.getAll(k).length !== 1) throw new Error();
      const params = Object.fromEntries(searchParams);
      const q = query(params);
      if (!api) return send(200, page({ ...params, ...q }), 'text/html');
      try {
        const { time, data } = get(q);
        const { bars, price } = await data;
        send(200, JSON.stringify(snapshot(q, bars, price, time)));
      } catch (e) {
        send(
          502,
          JSON.stringify({
            error: e instanceof PeriodError ? e.message : 'Venue data unavailable or invalid',
          }),
        );
      }
    } catch {
      send(400, '{"error":"Invalid widget options"}');
    }
  });
}
export async function serve(port = 8787, host = '127.0.0.1') {
  const server = publicServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  return server;
}
