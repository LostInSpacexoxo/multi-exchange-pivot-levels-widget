import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { exportHtml, serve } from '../dist/index.js';
import { mock } from './mock.mjs';

async function setup(t) {
  const state = await mock();
  t.after(state.close);
  const server = await serve(0);
  t.after(() => server.close());
  assert.equal(server.address().address, '127.0.0.1');
  return { url: `http://127.0.0.1:${server.address().port}`, state };
}
async function waitFor(fn) {
  for (let i = 0; i < 100; i++) {
    if (fn()) return fn();
    await delay(15);
  }
  assert.fail('Render timed out');
}
test('loopback serves only validated public routes, defaults, errors and cache', async (t) => {
  const { url, state } = await setup(t);
  for (const [path, status] of [
    ['/execute', 404],
    ['/api/levels?unknown=x', 400],
    ['/iframe?theme=%22%3E%3Cscript%3E', 400],
    ['/iframe?asset=BTC&asset=ETH', 400],
    ['/api/levels?method=invalid', 400],
  ]) {
    assert.equal((await fetch(url + path)).status, status);
  }
  assert.equal((await fetch(`${url}/api/levels`, { method: 'POST' })).status, 405);
  const result = await fetch(`${url}/api/levels`);
  assert.equal(result.headers.get('access-control-allow-origin'), '*');
  assert.equal((await result.json()).levels.P, 108);
  await fetch(`${url}/api/levels?period=weekly`);
  assert.equal(state.requests.length, 2);
  state.fail = 'candles';
  assert.equal((await fetch(`${url}/api/levels?exchange=okx`)).status, 502);
  const script = await (await fetch(`${url}/widget.js`)).text();
  assert.doesNotMatch(script, /api[_-]?key|execute|private|secret|innerHTML/i);
});
test('iframe page loads external script, switches settings and renders accessible SVG', async (t) => {
  const { url } = await setup(t);
  const path = `${url}/iframe?exchange=okx&theme=light`;
  const html = await (await fetch(path)).text();
  const dom = new JSDOM(html, {
    url: path,
    runScripts: 'dangerously',
    resources: 'usable',
    beforeParse(w) {
      w.fetch = (url) => fetch(String(url));
    },
  });
  t.after(() => dom.window.close());
  const root = await waitFor(() => dom.window.document.querySelector('main div')?.shadowRoot);
  await waitFor(() => root.querySelector('svg[role=img]'));
  assert.equal(root.querySelector('section').className, 'light');
  assert.match(root.textContent, /OKX/);
  assert.equal(root.querySelectorAll('rect').length, 19);
  const [period, method] = root.querySelectorAll('select');
  period.value = 'weekly';
  method.value = 'camarilla';
  method.dispatchEvent(new dom.window.Event('change'));
  assert.match(root.textContent, /Loading/);
  await waitFor(() => root.querySelector('svg')?.getAttribute('aria-label').includes('weekly camarilla'));
  assert.match(root.textContent, /R4/);
  dom.window.fetch = async () => ({ json: () => ({ error: 'Incomplete <img src=x>' }) });
  method.dispatchEvent(new dom.window.Event('change'));
  await waitFor(() => root.textContent.includes('Stale data'));
  assert.equal(root.querySelector('img'), null);
});
test('standalone static snapshot renders without requests and reports age', async (t) => {
  const state = await mock();
  t.after(state.close);
  const html = await exportHtml({ exchange: 'gateio', period: 'weekly', method: 'woodie' });
  assert.doesNotMatch(html, /<script[^>]+src=/);
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    beforeParse(w) {
      w.Date.now = () => Date.now() + 180000;
    },
  });
  t.after(() => dom.window.close());
  const root = dom.window.document.querySelector('main div').shadowRoot;
  assert.match(root.textContent, /Stale data/);
  assert.match(root.querySelector('svg').getAttribute('aria-label'), /weekly woodie/);
  assert.match(root.textContent, /109.50/);
  assert.equal(state.requests.length, 2);
});
