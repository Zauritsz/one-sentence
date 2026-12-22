// Opens a page in a hidden browser, uses it like a person would and reports what went wrong. No internet for the page.
import fs from 'fs'; import os from 'os'; import path from 'path'; import http from 'http'; import { spawn } from 'child_process';
const E = process.env, list = d => { try { return fs.readdirSync(d); } catch { return []; } }, pw = E.LOCALAPPDATA ? path.join(E.LOCALAPPDATA, 'ms-playwright') : path.join(os.homedir(), process.platform === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright');
export const chrome = () => [E.CHROME, ...[E.PROGRAMFILES, E['PROGRAMFILES(X86)'], E.LOCALAPPDATA].filter(Boolean).flatMap(p => [p + '/Google/Chrome/Application/chrome.exe', p + '/Microsoft/Edge/Application/msedge.exe']), '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium',
  ...list(pw).filter(d => d.startsWith('chromium')).flatMap(d => ['chrome-win/headless_shell.exe', 'chrome-win/chrome.exe', 'chrome-linux/headless_shell', 'chrome-linux/chrome'].map(f => path.join(pw, d, f)))].find(p => p && fs.existsSync(p));
/** What a made app may do: run its own code, and nothing outside itself. */
export const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'; sandbox allow-scripts allow-forms allow-modals allow-downloads";
/** A locked-in page has no storage of its own, so it gets one that hands its contents to the program around it. */
export const withStore = (html, store = {}) => {
  const s = `<script>(()=>{const d=Object.assign(Object.create(null),${JSON.stringify(store).replace(/</g, '\\u003c')}),tell=()=>{window.__store=JSON.stringify(d);parent!==window&&parent.postMessage({store:{...d}},'*')};window.__store=JSON.stringify(d);
const m={getItem:k=>k in d?d[k]:null,setItem:(k,v)=>{d[k]=String(v);tell()},removeItem:k=>{delete d[k];tell()},clear:()=>{for(const k in d)delete d[k];tell()},key:i=>Object.keys(d)[i]??null};
const p=new Proxy(m,{get:(t,k)=>k==='length'?Object.keys(d).length:k in t?t[k]:d[k],set:(t,k,v)=>{t.setItem(k,v);return true},deleteProperty:(t,k)=>{t.removeItem(k);return true},ownKeys:()=>Object.keys(d),getOwnPropertyDescriptor:(t,k)=>k in d?{value:d[k],enumerable:true,configurable:true}:undefined});
Object.defineProperty(window,'localStorage',{value:p});Object.defineProperty(window,'sessionStorage',{value:p})})()</script>`;
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, m => m + s) : s + html;
};
/** "=2*(5+4)" -> 18. Digits and + - * / ( ) only; null for anything else. */
export const work = s => { if (!/^=[\d.+\-*/() ]+$/.test(s)) return null; try { const v = Function('return ' + s.slice(1))(); return Number.isFinite(v) ? v : null; } catch { return null; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
// runs inside the page
const act = async steps => {
  const wait = ms => new Promise(r => setTimeout(r, ms)), norm = s => String(s).replace(/\s+/g, ' ').trim().toLowerCase(), plain = s => norm(s).replace(/(\d)[,. ](?=\d{3}(\D|$))/g, '$1').replace(/(\d),(\d)/g, '$1.$2'), q = s => { try { return [...document.querySelectorAll(s)]; } catch { return []; } };
  const sum = s => /^=-?[\d.]+$/.test(s) ? Number(s.slice(1)) : null, nums = s => (plain(s).match(/-?\d+(\.\d+)?/g) || []).map(Number), has = (all, want) => { const v = sum(want); return v === null ? norm(all).includes(norm(want)) || plain(all).includes(plain(want)) : nums(all).some(n => Math.abs(Math.abs(n) - Math.abs(v)) < .0051); };
  const seen = e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && c.opacity !== '0'; }, read = e => /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) ? e.tagName === 'SELECT' ? e.selectedOptions[0]?.textContent ?? '' : e.value : e.innerText ?? e.textContent;
  const day = s => typeof s === 'string' ? s.replace(/\{today([+-]\d+)?\}/g, (_, n) => { const d = new Date(); d.setDate(d.getDate() + +(n || 0)); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }) : s;
  for (const [op, sel, raw] of steps) { const want = day(raw);
    if (op === 'wait') { await wait(Math.min(3000, +sel || 0)); continue; }
    if (['text', 'not', 'count', 'shown', 'hidden'].includes(op)) {
      let why; for (let t = 0; t < 12; t++) { const l = q(sel), v = l.filter(seen), all = l.map(read).join(' ');
        why = op === 'count' ? (v.length === +want ? '' : `${sel}: there are ${v.length}, should be ${want}`) : op === 'shown' ? (v.length ? '' : `${sel} is not visible`) : op === 'hidden' ? (v.length ? `${sel} is still visible` : '')
          : op === 'not' ? (has(all, want) ? `${sel} still says "${want}"` : '') : !l.length ? `${sel} does not exist` : has(all, want) ? '' : `${sel} says "${all.replace(/\s+/g, ' ').trim().slice(0, 120)}", should contain "${sum(want) === null ? want : +sum(want).toFixed(2)}"`; if (!why) break; await wait(120); }
      if (why) return why; continue;
    }
    const e = q(sel).find(seen) || q(sel)[0]; if (!e) return `${sel} does not exist, so it cannot be used (${op})`; if (e.disabled) return `${sel} is switched off, so it cannot be used (${op})`; if (!seen(e) && !/^(checkbox|radio|file)$/.test(e.type)) return `${sel} is not visible, so it cannot be used (${op})`;
    if (op === 'type') { e.focus(); const P = { INPUT: HTMLInputElement, TEXTAREA: HTMLTextAreaElement }[e.tagName]; if (P) Object.getOwnPropertyDescriptor(P.prototype, 'value').set.call(e, want); else e.textContent = want; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }
    else if (op === 'choose') { const o = [...e.options || []].find(o => norm(o.value) === norm(want) || norm(o.textContent) === norm(want)); if (!o) return `${sel} has no choice "${want}"`; e.value = o.value; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }
    else if (op === 'press') { e.focus?.(); for (const t of ['keydown', 'keyup']) e.dispatchEvent(new KeyboardEvent(t, { key: want, code: want, bubbles: true, cancelable: true })); if (want === 'Enter' && e.form) e.form.requestSubmit(); }
    else if (op === 'click') e.click(); else return `unknown step ${op}`;
    await wait(60);
  }
  return '';
};
const look = () => { const w = 390, wide = [...document.body.querySelectorAll('*')].filter(e => { const r = e.getBoundingClientRect(); if (!r.width || r.right <= w + 1) return false; for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)) return false; return true; })[0]; return { text: document.body.innerText.trim().length, wide: wide ? wide.tagName.toLowerCase() + (wide.id ? '#' + wide.id : '') : '' }; };

export async function open() {
  const exe = chrome(); if (!exe) throw Error('No Chrome, Edge or Chromium found on this computer. Put its path in the CHROME variable.');
  let html = '', store = {}; const srv = http.createServer((q, r) => { if (q.url !== '/') return r.writeHead(204).end(); r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP, 'cache-control': 'no-store' }).end(withStore(html, store)); }); await new Promise(r => srv.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${srv.address().port}/`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'one-')), p = spawn(exe, ['--headless', '--disable-gpu', '--no-first-run', '--mute-audio', '--remote-debugging-port=0', '--user-data-dir=' + dir, '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  let ws, n = 0, errors = []; const wait = new Map(), on = new Map(), close = async () => { try { ws?.close(); } catch {} srv.closeAllConnections?.(); srv.close(); if (p.exitCode === null) { p.kill(); await Promise.race([new Promise(r => p.once('exit', r)), sleep(2000)]); } try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 }); } catch {} };
  try {
    const at = await new Promise((ok, no) => { let s = ''; p.stderr.on('data', d => { s += d; const m = s.match(/listening on (ws:\S+)/); if (m) ok(m[1]); }); p.on('error', no); p.on('exit', () => no(Error('The test browser stopped.'))); setTimeout(() => no(Error('The test browser did not start.')), 15000).unref(); });
    const t = (await (await fetch(`http://${new URL(at).host}/json`)).json()).find(t => t.type === 'page'); ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(Error('No contact with the test browser.')); });
  } catch (e) { await close(); throw e; }
  const send = (method, params = {}, ms = 15000) => new Promise((ok, no) => { const id = ++n, k = setTimeout(() => { wait.delete(id); no(Error('the page hangs')); }, ms); wait.set(id, m => { clearTimeout(k); m.error ? no(Error(m.error.message)) : ok(m.result); }); ws.send(JSON.stringify({ id, method, params })); });
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { wait.get(m.id)?.(m); wait.delete(m.id); return; } const a = m.params;
    if (m.method === 'Runtime.exceptionThrown') { const x = a.exceptionDetails; errors.push(`${(x.exception?.description || x.text).split('\n')[0]} (line ${x.lineNumber + 1})`); } else if (m.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true, promptText: a.defaultPrompt || '' }).catch(() => {}); else if (m.method === 'Log.entryAdded' && a.entry.level === 'error' && !/favicon/.test(a.entry.url || '')) errors.push(a.entry.text.slice(0, 200)); else on.get(m.method)?.(); };
  for (const d of ['Page', 'Runtime', 'Log']) await send(d + '.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 1, mobile: true });
  const load = async s => { store = s; const done = new Promise(r => on.set('Page.loadEventFired', r)); await send('Page.navigate', { url }); await Promise.race([done, sleep(8000)]); await sleep(150); }, run = async (f, ...a) => { const r = await send('Runtime.evaluate', { expression: `(${f})(...${JSON.stringify(a)})`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.text); return r.result.value; };
  return { close,
    /** checks: [{say, steps}] -> [{say, ok, why}], the basics first */
    async test(page, checks) {
      html = page; errors = []; const out = []; await load({}); const l = await run(look), first = [...new Set(errors)];
      out.push({ say: 'opens without errors', ok: !first.length && l.text > 0, why: first.slice(0, 3).join('; ') || (l.text ? '' : 'the page is empty') }, { say: 'fits a phone screen', ok: !l.wide, why: l.wide && `${l.wide} is wider than the screen` });
      for (const c of checks) { let why = ''; errors = []; try { await load({}); let part = []; for (const s of [...c.steps, null]) { if (s && s[0] !== 'reload') { part.push(s.map(x => { const v = work(x); return v === null ? x : '=' + v.toFixed(4); })); continue; } if (part.length) why = await run(act, part); part = []; if (why || !s) break; await load(JSON.parse(await run(() => window.__store))); } } catch (e) { why = e.message; if (/hangs/.test(why)) { out.push({ say: c.say, ok: false, why }); break; } } const e = [...new Set(errors)][0]; if (e && !why) why = e; else if (e) why += ` (error: ${e})`; out.push({ say: c.say, ok: !why, why }); }
      for (const c of checks.slice(out.length - 2)) out.push({ say: c.say, ok: false, why: 'not reached: the page hangs' }); return out;
    },
    /** A picture of the page after some steps. */
    async picture(page, steps = []) { html = page; await load({}); await run(act, steps.filter(s => ['type', 'choose', 'click', 'press'].includes(s[0]))).catch(() => {}); return Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'); } };
}
