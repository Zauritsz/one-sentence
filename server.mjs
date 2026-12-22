#!/usr/bin/env node
// node server.mjs        then open http://localhost:8790
// Only this computer can open it, unless you add addresses: LISTEN=127.0.0.1,100.x.y.z
import fs from 'fs'; import http from 'http'; import path from 'path'; import { fileURLToPath } from 'url'; import { make } from './engine.mjs'; import { CSP, withStore } from './browser.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), ROOT = process.env.APPS || path.join(here, 'apps'), PORT = +process.env.PORT || 8790, LISTEN = (process.env.LISTEN || '127.0.0.1').split(','), run = process.env.FAKE ? (await import(process.env.FAKE)).make : make;
fs.mkdirSync(ROOT, { recursive: true }); const dir = id => path.join(ROOT, id), has = id => /^[a-z0-9]{6,20}$/.test(id) && fs.existsSync(path.join(dir(id), 'app.json')), read = id => JSON.parse(fs.readFileSync(path.join(dir(id), 'app.json'), 'utf8')), put = (f, s) => { fs.writeFileSync(f + '.tmp', s); fs.renameSync(f + '.tmp', f); }, write = a => put(path.join(dir(a.id), 'app.json'), JSON.stringify(a, null, 1)), html = (id, v) => fs.readFileSync(path.join(dir(id), `v${v}.html`), 'utf8'), store = id => { try { return JSON.parse(fs.readFileSync(path.join(dir(id), 'data.json'), 'utf8')); } catch { return {}; } };
const all = () => fs.readdirSync(ROOT).filter(has).map(read).sort((a, b) => b.t - a.t), live = new Map(), queue = []; let busy = null;
for (const a of all()) if (a.state === 'working') { a.state = a.v ? 'ready' : 'failed'; a.error = 'The program was closed while it was working on this.'; write(a); }
async function next() {
  if (busy || !queue.length) return; const j = queue.shift(), a = read(j.id), L = live.get(j.id); busy = j; L.step = 'Starting'; L.since = Date.now();
  try {
    const old = a.v ? { plan: a.plan, html: html(a.id, a.v) } : null, r = await run(j.text, { old, signal: j.stop.signal, tell: s => { if (s.step) { L.step = s.step; L.chars = 0; L.log.push(s.step); } if (s.note) L.log.push(s.note); if (s.plan) L.plan = structuredClone(s.plan); if (s.results) L.results = s.results; if (s.chars) L.chars = s.chars; } });
    if (old && !r.ok && a.results.every(x => x.ok)) throw Error('The change did not pass its checks, so your app stays as it was. ' + r.results.filter(x => !x.ok).map(x => x.say).join('; '));
    const v = Math.max(0, ...a.versions.map(x => x.v)) + 1; put(path.join(dir(a.id), `v${v}.html`), r.html); put(path.join(dir(a.id), `v${v}.png`), r.shot);
    Object.assign(a, { v, plan: r.plan, results: r.results, state: 'ready', error: '', unproven: !!r.unproven, seconds: r.seconds, t: Date.now() }); a.versions.push({ v, text: j.text, plan: r.plan, results: r.results, t: a.t });
  } catch (e) { a.state = a.v ? 'ready' : 'failed'; a.error = /fetch failed|ECONNREFUSED/.test(e.message + e.cause?.code) ? 'The model is not running on this computer. Start it and try again.' : e.name === 'AbortError' ? 'Stopped.' : e.message; }
  write(a); live.delete(a.id); busy = null; next();
}
const add = (id, text) => { live.set(id, { step: queue.length || busy ? 'Waiting for the one before' : 'Starting', since: Date.now(), log: [], text }); queue.push({ id, text, stop: new AbortController() }); next(); };
const view = a => ({ ...a, live: live.get(a.id) ? { ...live.get(a.id), seconds: Math.round((Date.now() - live.get(a.id).since) / 1000) } : null, versions: a.versions.map(({ v, text, t }) => ({ v, text, t })) });
const hosts = new Set(['localhost', ...LISTEN]);
async function handle(q, r) {
  const u = new URL(q.url, 'http://x'), [, k, what, id] = u.pathname.split('/'), send = (c, b, t = 'application/json', h = {}) => r.writeHead(c, { 'content-type': t, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...h }).end(t === 'application/json' ? JSON.stringify(b) : b), no = (c, m) => send(c, { error: m });
  if (!hosts.has((q.headers.host || '').replace(/:\d+$/, ''))) return no(403, 'wrong address');                                       // stops other websites from reaching this program
  if (q.method === 'GET') {
    if (u.pathname === '/') return send(200, fs.readFileSync(path.join(here, 'ui.html')), 'text/html; charset=utf-8', { 'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" });
    if (k === 'api' && what === 'apps') return send(200, all().map(a => ({ id: a.id, name: a.plan?.name, text: a.text, v: a.v, state: a.state, ok: a.results?.every(x => x.ok), step: live.get(a.id)?.step })));
    if (!has(k === 'api' ? id : what)) return no(404, 'not found'); const a = read(k === 'api' ? id : what);
    if (k === 'api' && what === 'app') return send(200, view(a)); if (!a.v) return no(404, 'not ready');
    if (k === 'run') return send(200, withStore(html(a.id, a.v), store(a.id)), 'text/html; charset=utf-8', { 'content-security-policy': CSP });
    if (k === 'shot') return send(200, fs.readFileSync(path.join(dir(a.id), `v${a.v}.png`)), 'image/png'); if (k === 'file') return send(200, html(a.id, a.v), 'application/octet-stream', { 'content-disposition': `attachment; filename="${a.plan.name.normalize('NFKD').replace(/[^\w -]/g, '').trim() || 'app'}.html"` }); return no(404, 'not found');
  }
  if (q.method !== 'POST' || q.headers['x-one'] !== '1') return no(405, 'not allowed'); let b = ''; for await (const c of q) { b += c; if (b.length > 5e6) return no(413, 'too big'); } try { b = JSON.parse(b || '{}'); } catch { return no(400, 'not understood'); }
  const text = String(b.text || '').trim().slice(0, 2000);
  if (what === 'make') { if (text.length < 8) return no(400, 'Describe your app in a sentence.'); const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6); fs.mkdirSync(dir(id)); write({ id, text, v: 0, state: 'working', versions: [], t: Date.now() }); add(id, text); return send(200, { id }); }
  if (!has(id)) return no(404, 'not found'); const a = read(id);
  if (what === 'save') { if (typeof b.store !== 'object' || !b.store || !a.v) return no(400, 'nothing to save'); put(path.join(dir(id), 'data.json'), JSON.stringify(b.store)); return send(200, {}); }
  if (what === 'stop') { const i = queue.findIndex(j => j.id === id); if (i >= 0) { queue.splice(i, 1); live.delete(id); a.state = a.v ? 'ready' : 'failed'; a.error = 'Stopped.'; write(a); } else if (busy?.id === id) busy.stop.abort(); return send(200, {}); }
  if (live.has(id)) return no(409, 'Still working on this app.');
  if (what === 'change') { if (text.length < 4) return no(400, 'Say what should change.'); a.state = 'working'; a.error = ''; if (!a.v) a.text = text; write(a); add(id, text); return send(200, {}); }
  if (what === 'version') { const x = a.versions.find(x => x.v === +b.v); if (!x) return no(404, 'not found'); Object.assign(a, { v: x.v, plan: x.plan, results: x.results, unproven: false, error: '' }); write(a); return send(200, {}); } no(404, 'not found');
}
for (const h of LISTEN) http.createServer((q, r) => handle(q, r).catch(e => { console.error(e); if (!r.headersSent) r.writeHead(500, { 'content-type': 'application/json' }); r.end('{"error":"Something went wrong in the program."}'); })).listen(PORT, h, () => console.log(`Open http://${h === '127.0.0.1' ? 'localhost' : h}:${PORT}`));
