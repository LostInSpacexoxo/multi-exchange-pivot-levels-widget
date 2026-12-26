(() => {
  const script = document.currentScript;
  const options = script.dataset;
  const local = options.static !== undefined ? JSON.parse(script.previousElementSibling.textContent) : null;
  const exchange = options.exchange || 'binance',
    asset = options.asset || 'BTC';
  const host = document.createElement('div');
  script.before(host);
  const root = host.attachShadow({ mode: 'open' });
  function add(parent, name, text, attrs = {}) {
    const node = document.createElement(name);
    if (text !== undefined) node.textContent = text;
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    parent.append(node);
    return node;
  }
  add(
    root,
    'style',
    `
:host{display:block;container-type:inline-size}
*{box-sizing:border-box}
section{--bg:#141a26;--fg:#f0f4fc;--muted:#a6b3ca;--edge:#303b50;--up:#4ed7b0;--down:#ff8992;--pivot:#f7ce77;--now:#9bbaff;color-scheme:dark;background:var(--bg);color:var(--fg);font:14px/1.5 system-ui,sans-serif;font-variant-numeric:tabular-nums;padding:clamp(14px,3cqw,26px);border:1px solid var(--edge);border-radius:18px}
.light{--bg:white;--fg:#182036;--muted:#54637b;--edge:#dce2ed;--up:#06725c;--down:#b53748;--pivot:#865300;--now:#285cc4;color-scheme:light}
header,nav,footer,.metrics{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
header,footer{justify-content:space-between}
small,footer,summary{color:var(--muted);font-size:12px}
h2{font-size:22px;line-height:1.3;margin:3px 0}
select{appearance:auto;background:var(--bg);color:inherit;border:1px solid var(--edge);padding:8px;font:inherit;border-radius:8px;cursor:pointer}
.metrics{margin:18px 0 6px;padding:14px 0;border-block:1px solid var(--edge)}
.metrics div{flex:1 1 125px}
strong{font-size:17px;display:block}
svg{display:block;width:100%;margin:12px 0;overflow:visible}
footer{padding-top:12px;border-top:1px solid var(--edge)}
summary{cursor:pointer}
table{width:100%;text-align:right;font-size:13px}
th:first-child{text-align:left}
[role=status]{color:var(--pivot)}
[role=status]:empty{display:none}
@container(max-width:480px){.metrics div:first-child{flex-basis:100%}strong{font-size:15px}nav{width:100%}select{flex:1}}
`,
  );
  const card = add(root, 'section', undefined, {
    class: options.theme === 'light' ? 'light' : 'dark',
    'aria-label': 'Pivot levels',
  });
  const header = add(card, 'header');
  const title = add(header, 'div');
  add(title, 'small', `${exchange.toUpperCase()}  /  ${exchange === 'hyperliquid' ? 'PERPETUAL' : 'SPOT'}`);
  add(title, 'h2', `${asset} / ${['coinbase', 'kraken', 'hyperliquid'].includes(exchange) ? 'USD' : 'USDT'}`);
  const controls = add(header, 'nav', undefined, { 'aria-label': 'Chart settings' });
  function select(label, values, selected) {
    const menu = add(controls, 'select', undefined, { 'aria-label': label });
    for (const value of values) add(menu, 'option', value[0].toUpperCase() + value.slice(1), { value });
    if (values.includes(selected)) menu.value = selected;
    menu.onchange = refresh;
    return menu;
  }
  const period = select('Period', ['daily', 'weekly'], options.period);
  const method = select('Method', ['classic', 'camarilla', 'woodie'], options.method);
  const status = add(card, 'p', 'Loading levels…', { role: 'status' });
  const output = add(card, 'div');
  const fmt = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 4, minimumFractionDigits: 2 });
  const date = (t) => new Date(t).toISOString().slice(0, 10);
  function plot(d, container) {
    const w = Math.max(305, Math.round(container.clientWidth || 690));
    const end = w - 126;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    container.replaceChildren(svg);
    function draw(name, attrs, text) {
      const node = document.createElementNS(svg.namespaceURI, name);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
      if (text !== undefined) node.textContent = text;
      svg.append(node);
      return node;
    }
    svg.setAttribute('viewBox', `0 0 ${w} 326`);
    svg.setAttribute('role', 'img');
    svg.setAttribute(
      'aria-label',
      `${asset} daily candles with ${d.period} ${d.method} levels. Current ${fmt(d.price)}`,
    );
    draw('title', {}, 'Completed daily candles and pivot levels');
    draw(
      'desc',
      {},
      Object.entries(d.levels)
        .map(([k, v]) => `${k} ${fmt(v)}`)
        .join(', '),
    );
    const rows = d.candles.slice(w < 500 ? -14 : -30);
    const lines = Object.entries({ ...d.levels, Now: d.price }).sort((a, b) => b[1] - a[1]);
    const min = Math.min(...rows.map((r) => r.low), lines.at(-1)[1]);
    const max = Math.max(...rows.map((r) => r.high), lines[0][1]);
    const y = (v) => (max === min ? 146 : 18 + (256 * (max - v)) / (max - min));
    const line = (x1, y1, x2, y2, stroke, attrs = {}) => draw('line', { x1, y1, x2, y2, stroke, ...attrs });
    const label = (x, y, text, fill, attrs = {}) =>
      draw('text', { x, y, fill, 'font-size': 12, ...attrs }, text);
    const days = 1 + (rows.at(-1).time - rows[0].time) / 86400000;
    const step = end / days;
    rows.forEach((r, i) => {
      const x = step * (0.5 + (r.time - rows[0].time) / 86400000);
      if (!i || i === rows.length - 1 || (w > 470 && i === Math.floor(rows.length / 2))) {
        line(x, 7, x, 288, 'var(--edge)');
        label(x, 312, date(r.time).slice(5), 'var(--muted)', {
          'text-anchor': !i ? 'start' : i === rows.length - 1 ? 'end' : 'middle',
        });
      }
      const fill = r.close >= r.open ? 'var(--up)' : 'var(--down)';
      line(x, y(r.low), x, y(r.high), fill);
      const body = draw('rect', {
        x: x - step * 0.3,
        y: y(Math.max(r.open, r.close)),
        width: step * 0.6,
        height: Math.max(1, Math.abs(y(r.close) - y(r.open))),
        fill,
        rx: 1,
      });
      const title = document.createElementNS(svg.namespaceURI, 'title');
      title.textContent = `${date(r.time)} UTC · O ${fmt(r.open)} H ${fmt(r.high)} L ${fmt(r.low)} C ${fmt(r.close)}`;
      body.append(title);
    });
    let previous = -12;
    lines.forEach(([name, value], i) => {
      const pos = y(value);
      const yy = Math.min(284 - 23 * (lines.length - 1 - i), Math.max(previous + 23, pos));
      previous = yy;
      const color = `var(--${{ P: 'pivot', R: 'down', S: 'up', N: 'now' }[name[0]]})`;
      line(0, pos, end, pos, color, { 'stroke-dasharray': name === 'Now' ? 'none' : '4 4', opacity: 0.8 });
      line(end, pos, end + 16, yy, color);
      label(end + 20, yy + 4, name, color, { 'font-weight': 700 });
      label(w - 1, yy + 4, fmt(value), color, { 'text-anchor': 'end' });
    });
  }
  let observer;
  function render(d) {
    observer?.disconnect();
    output.replaceChildren();
    const metrics = add(output, 'div', undefined, { class: 'metrics' });
    function metric(label, text) {
      const box = add(metrics, 'div');
      add(box, 'small', label);
      add(box, 'strong', text);
    }
    metric(exchange === 'hyperliquid' ? 'Mid price' : 'Last price', fmt(d.price));
    for (const [direction, n] of [
      ['Below', d.below],
      ['Above', d.above],
    ])
      metric(
        direction + (n ? ` · ${n.name}` : ''),
        n ? `${fmt(n.distance)} (${n.percent.toFixed(2)}%)` : '—',
      );
    const chart = add(output, 'div');
    plot(d, chart);
    if (window.ResizeObserver) {
      observer = new ResizeObserver(() => plot(d, chart));
      observer.observe(chart);
    }
    const footer = add(output, 'footer');
    add(
      footer,
      'span',
      `${local ? 'Snapshot' : 'Updated'} · ${new Date(d.asOf).toISOString().slice(0, 16).replace('T', ' ')} UTC`,
    );
    add(footer, 'span', `Source · ${d.period === 'weekly' ? 'week of ' : ''}${date(d.source.time)}`);
    const details = add(output, 'details');
    add(details, 'summary', 'Level values');
    const table = add(details, 'table');
    for (const [key, value] of Object.entries(d.levels)) {
      const row = add(table, 'tr');
      add(row, 'th', key, { scope: 'row' });
      add(row, 'td', fmt(value));
    }
  }
  let sequence = 0,
    shown = '';
  async function refresh() {
    const current = ++sequence;
    const key = period.value + method.value;
    if (shown !== key) {
      observer?.disconnect();
      output.replaceChildren();
      shown = '';
    }
    status.textContent = 'Loading levels…';
    try {
      let data = local?.[key];
      if (!local) {
        const url = new URL('/api/levels', script.src);
        url.search = new URLSearchParams({ exchange, asset, period: period.value, method: method.value });
        const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(20000) });
        data = await response.json();
      }
      if (sequence !== current) return;
      if (data.error) throw new Error(data.error);
      render(data);
      shown = key;
      status.textContent =
        Date.now() - data.asOf > 120000 || date(Date.now()) !== date(data.asOf)
          ? 'Stale data · check snapshot time'
          : '';
    } catch (e) {
      if (current === sequence)
        status.textContent =
          (shown ? 'Stale data · ' : '') +
          (e.message.startsWith('Incomplete') ? e.message : 'Venue data unavailable');
    }
  }
  refresh();
  const timer = setInterval(() => {
    if (!host.isConnected) {
      clearInterval(timer);
      observer?.disconnect();
      return;
    }
    refresh();
  }, 60000);
})();
