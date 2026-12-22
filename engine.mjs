// Sentence -> plan with checks -> app -> test -> repair, until every check passes or it runs out of tries.
import { open } from './browser.mjs';
const LLM = process.env.LLM || 'http://127.0.0.1:8080', MODEL = process.env.MODEL || '';
let model = MODEL;
export async function ask(messages, { max = 9000, temp = .3, signal, onText } = {}) {
  if (!model) model = (await (await fetch(LLM + '/v1/models', { signal })).json()).data[0].id;
  const r = await fetch(LLM + '/v1/chat/completions', { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, temperature: temp, max_tokens: max, stream: true, messages }) }); if (!r.ok) throw Error(`The model answered with error ${r.status}: ${(await r.text()).slice(0, 200)}`);
  let text = '', left = '', why = ''; const dec = new TextDecoder(); for await (const b of r.body) { left += dec.decode(b, { stream: true }); const l = left.split('\n'); left = l.pop(); for (const s of l) if (s.startsWith('data:') && !s.includes('[DONE]')) { const j = JSON.parse(s.slice(5)); if (j.error) throw Error(String(j.error.message || j.error).slice(0, 200)); const c = j.choices?.[0]; text += c?.delta?.content || ''; why = c?.finish_reason || why; onText?.(text.length); } }
  if (why === 'length') throw Error('The answer was too long and got cut off.'); return text.replace(/<think>[\s\S]*?<\/think>/g, '');
}
const json = t => { const a = t.indexOf('{'), b = t.lastIndexOf('}'); return JSON.parse(t.slice(a, b + 1).replace(/,(\s*[}\]])/g, '$1')); };
export const page = t => { const m = t.match(/<!doctype html[\s\S]*<\/html>/i); if (!m) throw Error('no complete page in the answer'); return m[0]; };
const DO = { type: 3, choose: 3, press: 3, click: 2, wait: 2, reload: 1 }, SEE = { text: 3, not: 3, count: 3, shown: 2, hidden: 2 };
/** Keeps only checks that do something and then look at the result. */
export const good = c => c && typeof c.say === 'string' && Array.isArray(c.steps) && c.steps.length < 40 && c.steps.every(s => Array.isArray(s) && (DO[s[0]] || SEE[s[0]]) === s.length && s.every(x => ['string', 'number'].includes(typeof x)) && !(s[0] === 'text' && String(s[2]).trim() === '')) && c.steps.some(s => DO[s[0]] && s[0] !== 'wait') && c.steps.findLastIndex(s => ['text', 'not', 'count', 'shown', 'hidden'].includes(s[0])) > c.steps.findIndex(s => DO[s[0]] && s[0] !== 'wait');
const clean = l => (l || []).map(c => ({ say: String(c.say || '').slice(0, 140), steps: (c.steps || []).map(s => s.map?.(x => typeof x === 'number' ? String(x) : x) ?? s) })).filter(good);

const STEPS = `Steps, always arrays of strings. Targets are CSS selectors that use the ids:
["type","#id","text"] ["choose","#select","option"] ["click","#id"] ["press","#id","Enter"] ["wait","500"] ["reload"] (closes and reopens the app)
["text","#id","must contain this"] ["not","#id","must not contain this"] ["count","#list > li","2"] ["shown","#id"] ["hidden","#id"]
Rules for checks: every check starts with an empty, fresh app, does something and then looks at the result. Work out every number yourself and make sure it is right. Nothing that depends on today's date, chance or waiting longer than 3 seconds. A button inside a list item is "#list > li:nth-child(1) .delete". Use "text" only for what matters (a number or a word the user typed), never whole sentences or placeholder text.`;
const PLAN = `You plan small apps that run in one HTML page on a phone. Answer with JSON only:
{"name":"two or three words","about":"one short sentence","features":["..."],"ids":{"id":"what it is, with element type"},"classes":{"class":"button or part inside list items"},"checks":[{"say":"what a user would expect, in plain words","steps":[...]}]}
Plan exactly what is asked, plus what makes it pleasant to use. No internet, no accounts, no server. If the user enters things, the app remembers them (a check with ["reload"]). Write 4 to 6 checks, the most important first, including one for wrong or empty input. Write name, about and say in the language of the request.
${STEPS}`;
const BUILD = `You write complete small apps in ONE HTML file, for a phone screen of 390 pixels wide that also looks good on a computer. Rules:
- Start with <!DOCTYPE html>, end with </html>. All CSS and JavaScript inside. No internet: no links, no CDN, no web fonts, no outside images. Drawings only as inline SVG or canvas.
- Use exactly the ids and classes from the plan. List items are direct children of their list.
- Save what the user enters in localStorage and show it again when the page opens.
- Put text from the user in the page with textContent, never innerHTML.
- Results appear in the page itself, not in alert(). Wrong or empty input gives a short message that says what to do.
- Everything works by touch: buttons at least 44 pixels high, inputs with a label and a font of 16 pixels or more. Nothing wider than the screen.
- Look: calm and made for this subject. One strong colour that fits the subject, a light background, clear hierarchy, generous space. No gradients, no emoji, no boxes in boxes, no texts in capitals.
- The language of the request. Real, finished code: no TODO, no examples of data presented as real.
Answer with the file only.`;
const say = (role, content) => ({ role, content }), spec = p => JSON.stringify({ name: p.name, about: p.about, features: p.features, ids: p.ids, classes: p.classes });
const score = r => r.filter(x => x.ok).length, report = r => r.filter(x => !x.ok).map(x => `- ${x.say}: ${x.why}`).join('\n');

/** old: {plan, html} when an app is changed. tell(state) is called at every step. */
export async function make(text, { old, signal, tell = () => {}, tries = 5 } = {}) {
  const t0 = Date.now(), say1 = (step, more = {}) => tell({ step, ...more }), count = n => tell({ chars: n }), stop = () => { if (signal?.aborted) throw Error('Stopped.'); };
  say1(old ? 'Working out the change' : 'Working out what to make'); let plan;
  for (let i = 0; !plan; i++) try {
    const a = json(await ask(old ? [say('system', PLAN), say('user', `The app now: ${spec(old.plan)}\nIts checks: ${JSON.stringify(old.plan.checks.map((c, i) => ({ nr: i, ...c })))}\n\nThe user wants this change: ${text}\n\nAnswer with the same JSON for the app after the change. In "checks" only NEW checks for the change (1 to 3). Add "drop": numbers of old checks that the change makes wrong. Keep existing ids.`)] : [say('system', PLAN), say('user', text)], { signal, onText: count, temp: .2 + i * .2 })), checks = clean(a.checks); if (!checks.length) throw Error('no usable checks');
    if (old) { const drop = new Set((a.drop || []).map(Number)); checks.unshift(...old.plan.checks.filter((_, i) => !drop.has(i))); } if (!a.name || !a.ids) throw Error('incomplete plan'); plan = { name: String(old?.plan.name || a.name).slice(0, 40), about: String(a.about || '').slice(0, 160), features: a.features || [], ids: a.ids, classes: a.classes || {}, checks: checks.slice(0, 12) };
  } catch (e) { stop(); if (i >= 2 || /model answered|fetch failed/.test(e.message)) throw e; }
  tell({ plan }); const base = [say('system', BUILD), say('user', `${old ? `The app exists already. Change it.\n\nThe change: ${text}` : `Request: ${text}`}\n\nPlan: ${spec(plan)}\n\nThe finished app is tested like this: ${JSON.stringify(plan.checks)}${old ? `\n\nThe file now:\n${old.html}` : ''}`)];
  const b = await open(); let best = null, fixed = 0; const stuck = new Map();
  try {
    let msgs = base, temp = .3;
    for (let i = 1; i <= tries; i++) {
      stop(); say1(i === 1 ? (old ? 'Changing the app' : 'Writing the app') : `Repairing, try ${i} of ${tries}`, { round: i }); let html;
      try { html = page(await ask(msgs, { signal, onText: count, temp, max: 14000 })); } catch (e) { stop(); if (/model answered|fetch failed/.test(e.message)) throw e; temp = .6; tell({ note: 'An answer was not a complete page. Asking again.' }); continue; }
      say1('Trying it out'); let r = await b.test(html, plan.checks); tell({ results: r });
      // A check can be wrong too. After two failures of the same check, let the model judge it once; the change is shown.
      for (let k = 0; k < plan.checks.length; k++) if (!r[k + 2].ok) { const c = plan.checks[k], n = (stuck.get(k) || 0) + 1; stuck.set(k, n); if (n !== 2 || /hangs/.test(r[k + 2].why)) continue; stop(); say1('Looking at a check that keeps failing');
        try { const a = json(await ask([say('system', `You judge a failing test of an app. The app or the test can be wrong. The user's request decides. Only call the test wrong when it asks for something the request does not say or has a mistake in it (a wrong sum, a wrong selector, a missing step). ${STEPS}\nAnswer with JSON only: {"wrong":"app"} or {"wrong":"test","why":"short, plain words","steps":[corrected steps that still prove the same thing]}`), say('user', `Request: ${text}\nTest: ${JSON.stringify(c)}\nResult: ${r[k + 2].why}\n\nThe app:\n${html}`)], { signal, temp: .1, max: 1500 })), f = clean([{ say: c.say, steps: a.steps }])[0]; if (a.wrong === 'test' && f) { plan.checks[k] = { ...f, changed: String(a.why || '').slice(0, 160) }; fixed++; tell({ plan, note: `Check corrected: ${c.say}` }); } } catch { stop(); } }
      if (fixed) { r = await b.test(html, plan.checks); tell({ results: r }); if (best) best.r = await b.test(best.html, plan.checks); fixed = 0; }
      if (!best || score(r) >= score(best.r)) best = { html, r }; if (r.every(x => x.ok)) break;
      const from = score(r) >= score(best.r) ? { html, r } : best; temp = i > 2 ? .6 : .3;
      msgs = [base[0], say('user', `${base[1].content.split('\n\nThe file now:')[0]}\n\nThis is the file so far. It was tested and this went wrong:\n${report(from.r)}\n\nFind the cause of each one and correct it. Keep what works. Answer with the complete file.\n\n${from.html}`)];
    }
    if (!best) throw Error('The model gave no complete page.');
    // Look at the screen once, the way a person would. The new version only counts when nothing breaks.
    const ok = best.r.every(x => x.ok), show = plan.checks.find(c => c.steps.length > 2)?.steps || []; let shot = await b.picture(best.html, show);
    if (ok) try { stop(); say1('Looking at the screen'); const a = json(await ask([say('user', [{ type: 'text', text: `This is a phone screen of the app "${plan.name}" (${plan.about}), in use. List at most 3 clear visual mistakes: text that is cut off, overlaps or is hard to read, things touching the edge, crooked rows, big empty gaps, unclear buttons. Matters of taste do not count, and the page scrolls, so whatever continues below the bottom edge is fine. Answer with JSON only: {"mistakes":["what and where"]}. An empty list is fine.` }, { type: 'image_url', image_url: { url: 'data:image/png;base64,' + shot.toString('base64') } }])], { signal, temp: .1, max: 500 })), l = (a.mistakes || []).slice(0, 3);
      if (l.length) { tell({ note: 'Seen on the screen: ' + l.join('; ') }); say1('Tidying up the screen'); const html = page(await ask([base[0], say('user', `Plan: ${spec(plan)}\n\nThis app works. Correct only how it looks, and keep all behaviour, ids and classes:\n${l.map(x => '- ' + x).join('\n')}\n\nAnswer with the complete file.\n\n${best.html}`)], { signal, onText: count, max: 14000 })); say1('Trying it out'); const r = await b.test(html, plan.checks); if (r.every(x => x.ok)) { best = { html, r }; shot = await b.picture(html, show); } else tell({ note: 'The tidied version broke something, so the working one stays.' }); } } catch (e) { stop(); tell({ note: 'The look at the screen did not work: ' + e.message }); }
    return { plan, html: best.html, results: best.r, shot, ok: best.r.every(x => x.ok), seconds: Math.round((Date.now() - t0) / 1000) };
  } finally { await b.close(); }
}
if (process.argv[2] && import.meta.url.endsWith('/engine.mjs') && process.argv[1].endsWith('engine.mjs')) { const fs = await import('fs'); let last = 0; const r = await make(process.argv[2], { tell: s => { if (s.step) console.log(((Date.now() - (last ||= Date.now())) / 1000).toFixed(0).padStart(4) + 's ' + s.step); if (s.note) console.log('      ' + s.note); if (s.results) console.log(s.results.map(x => `      ${x.ok ? 'ok  ' : 'FAIL'} ${x.say}${x.ok ? '' : ' - ' + x.why}`).join('\n')); } }); fs.mkdirSync('try', { recursive: true }); fs.writeFileSync(`try/${process.argv[3] || 'a'}.html`, r.html); fs.writeFileSync(`try/${process.argv[3] || 'a'}.png`, r.shot); console.log(r.ok ? 'ALL PASS' : 'NOT ALL', r.seconds + 's', r.plan.name); process.exit(0); }
