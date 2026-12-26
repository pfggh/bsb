/* Teshrij Desk — the bot on the desk (switch for admins). The server says in which way it works (state.mode):
 *   auto     "Autopilot": the bot answers and acts by itself; the desk shows only what needs a person, and one slim line while it answers.
 *   approve  "AI drafts": a person approves every draft, as described here:
 * A bot drafts the answer and the action for a waiting customer; the person on the desk sees the draft above the message box
 * and presses Send, Edit or Dismiss. This file only shows the draft and passes the button on: the server (edge function
 * autopilot_desk) checks everything again and a separate worker sends. The sent message arrives through the desk's own refresh.
 * Rules: nothing here may ever break or slow the desk. Every way in is wrapped; when the function is slow, fails or answers
 * nonsense, all of it hides and asks again later. Drafts and customer texts stay in memory, never in localStorage.
 * app.js calls: start(ctx) · opened(contact) · closed() · markKey(contact) · mark(contact). */
(function () {
  'use strict';
  const C = window.DESK;
  const FN = `${C.supabaseUrl}/functions/v1/autopilot_desk`;
  const ON_MS = 15000, OFF_MS = 60000, READ_MS = 8000, ACT_MS = 15000, DONE_MS = 7000, NEW_CARD_MS = 500;
  const OPEN = new Set(['pending', 'armed', 'running']);

  let ctx = null;            // { h, icon, now, open(contact), redraw(), toast } from app.js
  let st = null;             // the last desk_state the server gave
  let items = [];            // open drafts of all chats (no texts)
  let cur = null;            // the chat on screen: { contact, slot, d, ui, n, … }
  let dark = true;           // true = show nothing (not known yet, or the function does not answer)
  let timer = 0, tickT = 0, countT = 0, busy = false, again = false, fails = 0, polledAt = 0, actedAt = 0, marksWere = '';
  const uis = new Map();     // draft id -> what the person did to that card (half-edited texts survive a chat switch)
  const closedIds = new Set();   // finished drafts whose result line was shown already
  const sw = { ask: '', aud: 'all', busy: false, err: '' };

  const $ = (s) => document.querySelector(s);
  const str = (v, n = 4500) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, n) : '');
  const list = (v) => (Array.isArray(v) ? v : []);
  const obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const auto = () => !!st && st.mode === 'auto';
  const visible = () => !!st && st.state === 'on' && st.visible === true;

  // ---- safety: an error in here hides the drafts, says so in the technical log, and is over
  function oops(e) {
    try { dark = true; paintAll(); } catch (x) { try { document.querySelectorAll('.dr-slot, .dr-bar, .dr-count').forEach((el) => { el.hidden = true; }); } catch (y) { /* nothing left to hide */ } }
    try { window.DeskApi.report('error', `drafts: ${(e && e.name) || 'error'}`, { stack: String((e && e.stack) || '').replace(/https?:\/\/[^\s)]*\//g, '').split('\n').slice(1, 6).join('\n') }); } catch (x) { /* never mind */ }
    try { plan(OFF_MS); } catch (x) { /* the next chat or a reload starts it again */ }
  }
  const safe = (fn, otherwise) => (...a) => {
    try { const r = fn(...a); return r && typeof r.catch === 'function' ? r.catch(oops) : r; } catch (e) { oops(e); return otherwise; }
  };

  // ---- the server
  class Bad extends Error { constructor(status, message) { super(message); this.name = 'Bad'; this.status = status; } }
  async function call(op, body, ms) {
    let token = ''; try { token = localStorage.getItem('desk_token') || ''; } catch (e) { /* signed out */ }
    if (!token) throw new Bad(401, '');
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-desk-token': token }, body: JSON.stringify({ op, ...body }), credentials: 'omit', signal: ctl.signal });
      let j = null; try { j = await r.json(); } catch (e) { /* not JSON */ }
      if (!r.ok) throw new Bad(r.status, obj(j) ? str(j.error, 400) : '');
      if (!obj(j)) throw new Bad(0, '');
      return j;
    } catch (e) { throw e instanceof Bad ? e : new Bad(0, ''); } finally { clearTimeout(t); }
  }
  // the sentence for the person: the server's own words when a rule said no, else ours
  function sentence(e, op) {
    if (e.message && [400, 403, 409, 413, 504].includes(e.status)) return e.message;
    // no clear answer: it may have gone through, so never "nothing was sent"
    return op === 'approve' || (e.status === 0 && op !== 'switch') ? 'No answer. Look at the chat before you send anything.' : 'That did not work. Try again.';
  }
  function cleanState(s) {
    if (!obj(s) || !['on', 'off', 'test'].includes(s.state)) throw new Bad(0, '');
    const w = obj(s.worker) ? s.worker : {};
    return { state: s.state === 'on' ? 'on' : 'off', mode: s.mode === 'auto' ? 'auto' : 'approve', audience: s.audience === 'admins' ? 'admins' : 'all', visible: s.visible === true, can_switch: s.can_switch === true, worker_ok: s.worker_ok === true,
      paused: w.paused === true, reason: str(w.pause_reason, 200), test: w.send === false, sent: Math.max(0, Number(s.sent_today) || 0) };
  }
  function cleanItems(a) {
    if (!Array.isArray(a)) throw new Bad(0, '');
    const byChat = new Map();   // one line per chat: the newest, as the server's "draft" gives it
    for (const x of a) {
      if (!obj(x) || !Number(x.id) || typeof x.contact !== 'string' || !x.contact) continue;
      const it = { id: Number(x.id), contact: x.contact, status: str(x.status, 30), attention: x.attention === true, note: !!x.note_card && x.note_card !== '0', auto: x.auto === true, at: Date.parse(x.msg_at) || 0, upd: str(x.updated_at, 60) };
      if (!OPEN.has(it.status) && !it.attention && it.status !== 'done') continue;
      const was = byChat.get(it.contact);
      if (!was || it.at > was.at || (it.at === was.at && it.id > was.id)) byChat.set(it.contact, it);
    }
    return [...byChat.values()];
  }
  function cleanDraft(d) {
    if (d == null) return null;
    if (!obj(d) || !Number(d.id) || !obj(d.view)) throw new Bad(0, '');
    const v = d.view, a = obj(v.action) ? v.action : null;
    return { id: Number(d.id), status: str(d.status, 30), attention: d.attention === true, upd: str(d.updated_at, 60), note_card: !!v.note_card, auto: v.auto === true, trust: str(v.trust, 20), task: str(v.task, 300), note: str(v.note, 2000), after: str(v.state, 200),
      problem: str(v.problem, 600), result: str(v.result, 600), fire: Date.parse(v.fire_at) || 0,
      action: a ? { what: str(a.what, 300), check: str(a.check, 500), ok: a.ok === true, about: str(a.about, 400), can: a.can !== false } : null,
      msgs: list(v.messages).filter(obj).map((m) => ({ text: str(m.text), made: !!m.delivery })),
      final: Array.isArray(v.final_texts) ? v.final_texts.map((x) => str(x)) : null, warnings: list(v.warnings).map((x) => str(x, 400)).filter(Boolean) };
  }

  // ---- the regular poll: every 15 s while drafts are shown to this person, otherwise once a minute; never in a hidden tab
  const every = () => (visible() ? (fails === 1 ? 5000 : ON_MS) : OFF_MS);
  function plan(ms = every()) { clearTimeout(timer); timer = setTimeout(safe(poll), ms); }
  async function poll() {
    clearTimeout(timer);
    if (document.hidden) return;             // coming back to the tab starts it again
    if (busy) { again = true; return; }
    busy = true; polledAt = Date.now();
    const asked = polledAt;
    try {
      const r = await call('open', {}, READ_MS), s = cleanState(r.state), it = cleanItems(r.open);
      fails = 0; dark = false;
      if (asked < actedAt) again = true;     // asked before the person's own button was through: it still says the old thing
      else { st = s; items = visible() ? it : []; checkCur(); }
    } catch (e) {
      if (!(e instanceof Bad)) throw e;
      if (++fails === 1) window.DeskApi.report('api', 'autopilot_desk', { status: e.status });
      if (fails > 1 || !visible()) dark = true;   // one missed answer is not worth a flicker
    } finally { busy = false; }
    paintAll();
    if (again) { again = false; plan(300); } else plan();
  }
  function back() {      // the tab is in front again
    if (document.hidden || !ctx) return;
    const left = (visible() ? 3000 : OFF_MS) - (Date.now() - polledAt);
    plan(Math.max(0, left));
  }

  // ---- the chat on screen
  const newUi = () => ({ edit: false, texts: null, why: false, other: false, otherText: '', busy: '', err: '', min: false });
  function uiOf(d) {
    let u = uis.get(d.id);
    if (!u) { u = newUi(); uis.set(d.id, u); if (uis.size > 40) uis.delete(uis.keys().next().value); }
    return u;
  }
  const own = (d) => d.msgs.filter((m) => !m.made).map((m) => m.text);
  const typed = (c) => !!(c.d && c.ui.edit && c.ui.texts && c.ui.texts.some((t, i) => t !== own(c.d)[i]));
  const inHand = () => !!cur && !!cur.d && (!!cur.ui.busy || cur.lost || typed(cur) || (!cur.d.auto && (cur.d.status === 'armed' || cur.d.status === 'running')));

  function opened(contact) {
    stopCur();
    cur = { contact, slot: null, d: null, ui: newUi(), n: 0, loading: false, key: '', shownAt: 0, lost: false, since: 0 };
    if (!ctx) return;
    const wrap = $('#composerWrap');
    if (!wrap) return;
    const slot = cur.slot = ctx.h('section', { class: 'dr-slot', 'aria-label': 'AI draft', hidden: true });
    // Send and the other buttons work with a click or tap only: they never take the keyboard's focus away from the message box
    slot.addEventListener('mousedown', (e) => { if (e.target.closest && e.target.closest('button')) e.preventDefault(); });
    const keys = (e) => {
      const t = e.target;
      if (/^(TEXTAREA|INPUT)$/.test(t.tagName)) { e.stopPropagation(); if (e.type === 'keydown' && e.key === 'Escape') t.blur(); }   // typing in a draft is never a desk shortcut
      else if (e.key === 'Enter' || e.key === ' ') e.preventDefault();
    };
    slot.addEventListener('keydown', keys); slot.addEventListener('keyup', keys);
    wrap.before(slot);
    // the card takes its room from the conversation: keep the newest message in view
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => { const box = $('#msgs'); if (box && box._stick) box.scrollTop = box.scrollHeight; }).observe(slot);
    // a short pause: walking through the list with J must not ask for every chat on the way
    const me = cur;
    if (visible() && !dark) setTimeout(safe(() => { if (cur === me) return fetchDraft(); }), 150);
  }
  function stopCur() { clearTimeout(tickT); clearInterval(countT); countT = 0; if (cur) { clearTimeout(cur.doneT); if (cur.d && cur.d.status === 'done') closedIds.add(cur.d.id); } }
  function closed() { stopCur(); cur = null; }

  function checkCur() {      // what the list of open drafts says about the chat on screen
    if (!cur || cur.ui.busy || cur.lost) return;
    const it = items.find((x) => x.contact === cur.contact && !closedIds.has(x.id));
    if (!it) return drop();
    const d = cur.d;
    if (!d || d.id !== it.id || d.status !== it.status || d.upd !== it.upd) return fetchDraft();
  }
  async function fetchDraft() {
    const me = cur;
    if (!me || me.loading || me.ui.busy) return;
    me.loading = true;
    const n = me.n;
    try {
      const r = await call('draft', { contact: me.contact }, READ_MS);
      if (!('draft' in r)) throw new Bad(0, '');
      const d = cleanDraft(r.draft);
      if (cur === me && me.n === n) take(d);
    } catch (e) { if (!(e instanceof Bad)) throw e; } finally { me.loading = false; }   // no answer: the next poll asks again
    if (cur === me) { paintCard(); tick(); }
  }
  function drop() {          // the draft is no longer open
    if (!cur || !cur.d || cur.lost) return;
    if (cur.d.status === 'done' && cur.doneT) return;   // its result line goes by itself
    if (typed(cur) && cur.d.status === 'pending') { cur.lost = true; return; }   // half-written words are never thrown away
    clearInterval(countT); countT = 0; cur.d = null; cur.ui = newUi();
  }
  function take(d) {
    if (cur.lost) return;
    if (!d || closedIds.has(d.id) || !(OPEN.has(d.status) || d.attention || d.status === 'done')) return drop();
    if (cur.d && cur.d.id !== d.id && typed(cur) && cur.d.status === 'pending') { cur.lost = true; return; }
    if (d.auto && typed(cur) && cur.d.status === 'pending') { cur.lost = true; return; }   // the bot took it while somebody was editing: their words stay
    const was = cur.d;
    if (!was || was.id !== d.id) { cur.ui = uiOf(d); cur.shownAt = Date.now(); clearTimeout(cur.doneT); cur.doneT = 0; }
    if (!was || was.id !== d.id || was.status !== d.status) {
      cur.since = Date.now();
      if (d.status !== 'pending') { cur.ui.why = false; if (cur.ui.busy !== 'undo') cur.ui.err = ''; }
      if (d.status === 'armed') {            // the server's time; when the clocks disagree, count from now
        const left = d.fire - ctx.now();
        cur.fireAt = Date.now() + (left > 300 && left < 10000 ? left : 2500);
      }
      if (d.status === 'done') {
        const me = cur; clearTimeout(cur.doneT);
        cur.doneT = setTimeout(safe(() => { closedIds.add(d.id); if (cur === me && me.d && me.d.id === d.id) { me.d = null; me.ui = newUi(); me.doneT = 0; paintCard(); checkCur(); } }), DONE_MS);
      }
    }
    cur.d = d;
  }
  function tick() {          // counting down or being sent: look every second
    clearTimeout(tickT);
    if (!cur || !cur.d || cur.lost || cur.d.attention || !(cur.d.auto ? OPEN : new Set(['armed', 'running'])).has(cur.d.status)) return;
    tickT = setTimeout(safe(() => (document.hidden ? tick() : fetchDraft())), Date.now() - cur.since > 120000 ? 5000 : cur.d.auto ? 2000 : 1000);
  }

  // ---- the buttons
  async function act(op, body = {}) {
    const me = cur;
    if (!me || !me.d || me.ui.busy) return;
    if (op === 'approve' && Date.now() - me.shownAt < NEW_CARD_MS) return;   // the card appeared under a click meant for something else
    const id = me.d.id, ui = me.ui;
    ui.busy = op; ui.err = ''; me.n++;
    paintCard();
    let answer = null, failed = null;
    try { answer = cleanDraft((await call(op, { id, ...body }, ACT_MS)).draft); }
    catch (e) { if (!(e instanceof Bad)) { ui.busy = ''; throw e; } failed = e; }
    actedAt = Date.now(); me.n++;
    if (failed) ui.err = sentence(failed, op);
    if (cur === me && me.d && me.d.id === id) {
      if (!failed && ['reject', 'dismiss', 'seen'].includes(op)) { ui.edit = false; ui.texts = null; }
      if (answer) take(answer);
      else if (!failed && ['reject', 'dismiss', 'seen'].includes(op)) { closedIds.add(id); drop(); }
      if (['reject', 'dismiss', 'seen'].includes(op) && !failed) { items = items.filter((x) => x.id !== id); paintMarks(); }
      ui.busy = '';
      paintCard();
      if (!answer) await fetchDraft();
      tick();
    } else {
      ui.busy = '';
      if (failed && op === 'approve') ctx.toast(`A draft was not sent: ${ui.err}`, 'error');   // the person is in another chat already
    }
    plan(failed ? 1500 : 400);
  }
  const send = (only) => act('approve', { texts: (cur.ui.edit && cur.ui.texts) || own(cur.d), ...(only ? { only_texts: true } : {}) });

  // ---- drawing: the card
  const btn = (text, cls, fn, off) => ctx.h('button', { class: `btn sm ${cls}`, type: 'button', disabled: !!off, onclick: safe(fn) }, text);
  function withLink(text) {  // {link} stands out: it becomes the customer's own link
    const out = [];
    text.split('{link}').forEach((part, i) => { if (i) out.push(ctx.h('span', { class: 'dr-link', title: 'Becomes the customer’s own link when it is sent' }, '{link}')); if (part) out.push(part); });
    return out;
  }
  const asleep = () => !!st && (!st.worker_ok || st.paused);
  function paintCard() {
    if (!cur || !cur.slot) return;
    const { slot, d, ui } = cur;
    const show = !!d && ((visible() && !dark) || inHand());
    if (slot.hidden === show) slot.hidden = !show;
    if (!show) { cur.key = ''; slot.replaceChildren(); return; }
    const key = JSON.stringify([d.id, d.status, d.attention, d.msgs, d.action, d.after, d.warnings, d.note, d.task, d.problem, d.result, d.trust, d.final, d.auto, d.auto && asleep(), auto(), cur.lost, ui.edit, ui.why, ui.other, ui.busy, ui.err, ui.min]);
    if (key !== cur.key) {
      const top = slot.querySelector('.dr-body') ? slot.querySelector('.dr-body').scrollTop : 0;
      cur.key = key;
      const parts = build(d, ui), box = $('#msgs'), low = box && box._stick;
      slot.replaceChildren(...parts);
      const b = slot.querySelector('.dr-body'); if (b) b.scrollTop = top;
      slot.querySelectorAll('textarea').forEach(grow);
      if (low) box.scrollTop = box.scrollHeight;   // the newest message stays in view
    }
    const off = slot.querySelector('.dr-asleep'); if (off) off.hidden = !st || st.worker_ok;
    clearInterval(countT); countT = 0;
    if (d.status === 'armed' && !cur.lost) { count(); countT = setInterval(safe(count), 200); }
  }
  function count() {
    const el = cur && cur.slot && cur.slot.querySelector('.dr-now');
    if (!el || !cur.d || cur.d.status !== 'armed') { clearInterval(countT); countT = 0; return; }
    const left = Math.ceil((cur.fireAt - Date.now()) / 1000), text = left > 0 ? `${cur.d.msgs.length ? 'Sending' : 'Starting'} in ${left}…` : cur.d.msgs.length ? 'Sending…' : 'Working…';
    if (el.textContent !== text) el.textContent = text;
    const u = cur.slot.querySelector('.dr-undo'); if (u) u.hidden = left <= 0;
  }
  const grow = (a) => { if (window.CSS && CSS.supports && CSS.supports('field-sizing', 'content')) return; a.style.height = 'auto'; a.style.height = `${Math.min(180, a.scrollHeight + 2)}px`; };
  const say = (text) => (/[.!?…]$/.test(text) ? text : `${text}.`);

  function build(d, ui) {
    const h = ctx.h, icon = ctx.icon, open = d.status === 'pending' && !cur.lost, wait = !!ui.busy;
    const err = ui.err ? h('p', { class: 'dr-err', role: 'alert', dir: 'auto' }, ui.err) : null;
    const line = (cls, ...kids) => [h('div', { class: `dr-line ${cls}` }, ...kids), err].filter(Boolean);
    const x = (label, fn) => h('button', { class: 'icon-btn sm dr-x', type: 'button', title: label, 'aria-label': label, disabled: wait, onclick: safe(fn) }, icon('x', 'sm'));
    if (d.status === 'done') return line('dr-done', icon('check', 'sm'), h('p', { dir: 'auto', role: 'status' }, d.result ? `Done: ${d.result}` : 'Done'));
    if (d.auto && !cur.lost && OPEN.has(d.status)) return line('dr-auto', h('p', { role: 'status' }, asleep() ? 'Autopilot is not running right now: this chat has no answer yet.' : 'Autopilot is answering…'));
    if (d.note_card && open) return line('dr-note', h('p', { dir: 'auto' }, h('b', null, 'Needs a person: '), [d.task, d.note].filter(Boolean).map(say).join(' ')), x('Close this note', () => act('dismiss')));

    const bad = d.attention && !OPEN.has(d.status), can = !d.action || d.action.can, mine = own(d);
    const tag = d.trust === 'weak' && open ? h('span', { class: 'dr-tag', title: 'The bot is often wrong in this kind of chat: read the whole draft before you send it' }, 'check carefully') : null;
    const head = h('div', { class: 'dr-head' }, h('b', null, bad ? (d.status === 'unclear' ? 'AI draft: not clear if it was sent' : 'AI draft: it did not work') : 'AI draft'), tag,
      open ? h('button', { class: 'link dr-min', type: 'button', 'aria-expanded': String(!ui.min), onclick: safe(() => { ui.min = !ui.min; paintCard(); }) }, ui.min ? 'Show' : 'Hide') : null);
    if (open && ui.min) return [head];

    // the texts: as they will look, or editable in place
    const texts = [], editing = (ui.edit && open) || cur.lost;
    let n = 0;
    const finals = !open && d.final && d.final.length ? d.final : null;
    if (finals && !editing) finals.forEach((t) => texts.push(h('div', { class: 'dr-msg', dir: 'auto' }, withLink(t))));
    else d.msgs.forEach((m) => {
      if (m.made) return texts.push(h('div', { class: 'dr-msg made', dir: 'auto' }, m.text));
      const i = n++;
      if (!editing) return texts.push(h('div', { class: 'dr-msg', dir: 'auto' }, withLink(m.text)));
      const a = h('textarea', { class: 'dr-edit', dir: 'auto', rows: 2, 'aria-label': mine.length > 1 ? `Message ${i + 1}` : 'Message', value: ui.texts ? ui.texts[i] : m.text });
      a.readOnly = cur.lost || wait;
      a.addEventListener('input', () => { if (ui.texts) ui.texts[i] = a.value; grow(a); });
      texts.push(a);
    });
    const fact = (name, ...kids) => h('div', { class: 'dr-fact' }, h('span', null, name), h('p', { dir: 'auto' }, ...kids));
    const facts = [
      d.action ? fact('Action', h('b', null, d.action.what), d.action.about ? ` (${d.action.about})` : '', d.action.check ? h('span', { class: d.action.ok ? 'dr-ok' : 'dr-no' }, ` ${d.action.check}`) : null) : null,
      d.after ? fact('Chat after', d.after) : null,
      d.note || d.task ? fact('Note', [d.task, d.note].filter(Boolean).map(say).join(' ')) : null,
      ...d.warnings.map((w) => h('p', { class: 'dr-warn', dir: 'auto' }, w)),
      !can && open ? h('p', { class: 'dr-warn' }, 'The bot cannot do this action. A person does it in the panel.') : null,
      editing && !cur.lost && mine.some((t) => t.includes('{link}')) ? h('p', { class: 'dr-hint' }, 'Keep {link} once: it becomes the customer’s own link.') : null];
    const parts = [head, h('div', { class: 'dr-body' }, texts, !d.msgs.length && !finals ? h('p', { class: 'dr-hint' }, 'No message: the bot would say nothing.') : null, cur.lost ? null : facts)];

    const foot = h('div', { class: 'dr-foot' }), put = (...k) => foot.append(...k.filter(Boolean));
    if (cur.lost) {
      parts.push(h('p', { class: 'dr-err', role: 'alert' }, 'This draft is no longer open: the customer wrote again or somebody answered. Your text is still here to copy.'));
      put(btn('Close', '', () => { uis.delete(d.id); cur.lost = false; cur.d = null; cur.ui = newUi(); paintCard(); checkCur(); }));
    } else if (d.status === 'armed') put(h('span', { class: 'dr-now', role: 'status' }), btn('Undo', 'dr-undo', () => act('undo'), wait));
    else if (d.status === 'running' && !bad) put(h('span', { class: 'dr-now', role: 'status' }, d.msgs.length ? 'Sending…' : 'Working…'));
    else if (bad) { parts.push(h('p', { class: 'dr-err', role: 'alert', dir: 'auto' }, d.problem || 'Look at the chat.')); put(btn('Close', '', () => act('seen'), wait)); }
    else if (ui.why) {
      const no = (op, reason) => () => act(op, reason ? { reason } : {});
      if (ui.other) {
        const i = h('input', { type: 'text', class: 'dr-other', dir: 'auto', placeholder: 'What is wrong?', 'aria-label': 'What is wrong?', maxlength: 300, value: ui.otherText, oninput: (e) => { ui.otherText = e.target.value; } });
        put(i, btn('Dismiss', 'primary', () => act('dismiss', { reason: ui.otherText.trim() ? `other: ${ui.otherText.trim()}` : 'other' }), wait), btn('Back', 'ghost', () => { ui.other = false; paintCard(); }, wait));
      } else put(h('span', { class: 'dr-q' }, 'Why?'), btn('Wrong answer', '', no('reject', 'wrong answer'), wait), btn('Wrong action', '', no('reject', 'wrong action'), wait), btn('Not needed', '', no('dismiss', 'not needed'), wait),
        btn('Other', '', () => { ui.other = true; paintCard(); const i = cur.slot.querySelector('.dr-other'); if (i) i.focus(); }, wait), btn('No reason', 'ghost', no('dismiss'), wait), btn('Back', 'ghost', () => { ui.why = false; paintCard(); }, wait));
    } else {
      if (ui.busy === 'approve') put(h('span', { class: 'dr-now', role: 'status' }, 'One moment…'));
      else if (can) put(btn(d.msgs.length ? 'Send' : d.action && d.action.ok ? 'Do it' : 'Mark the chat', 'primary dr-send', () => send(false), wait));
      else if (mine.length) put(btn('Send only the messages', 'primary dr-send', () => send(true), wait));
      if (mine.length) put(ui.edit ? btn('Cancel edit', '', () => { ui.edit = false; ui.texts = null; ui.err = ''; paintCard(); }, wait)
        : btn('Edit', '', () => { ui.edit = true; ui.texts = mine.slice(); ui.err = ''; paintCard(); const a = cur.slot.querySelector('textarea'); if (a) { a.focus(); a.setSelectionRange(a.value.length, a.value.length); } }, wait));
      put(btn('Dismiss', 'ghost', () => { ui.why = true; ui.other = false; paintCard(); }, wait));
    }
    if (open && auto() && d.problem) parts.push(h('p', { class: 'dr-err', dir: 'auto' }, d.problem));   // why the bot could not send it by itself
    if (open) parts.push(h('p', { class: 'dr-hint dr-asleep', hidden: true }, `${auto() ? 'Autopilot' : 'The drafter'} is not running right now: Send will not work until it is back.`));
    if (err) parts.push(err);
    parts.push(foot);
    return parts;
  }

  // ---- drawing: the chat list (a small word on each chat with a draft) and the counter that jumps to the next one
  const waiting = () => (visible() && !dark ? items.filter((x) => (x.status === 'pending' && !x.auto) || (x.attention && !OPEN.has(x.status))) : []);
  const itemOf = (contact) => (visible() && !dark ? items.find((x) => x.contact === contact && x.status !== 'done' && !(x.auto && OPEN.has(x.status))) : null);
  function markKey(contact) { const x = itemOf(contact); return x ? `${x.attention && !OPEN.has(x.status) ? 'bad' : x.note ? 'note' : 'draft'}` : ''; }
  function mark(contact) {
    const k = ctx && markKey(contact);
    if (!k) return null;
    const [text, tip] = { bad: ['Draft failed', 'The bot could not finish its answer: open the chat'], note: ['Needs a person', 'The bot left a note: this chat needs a person'], draft: ['Draft', 'An AI draft is waiting to be checked'] }[k];
    return ctx.h('span', { class: `fu-chip dr-mark ${k}`, title: tip }, text);
  }
  function paintMarks() {
    const now = JSON.stringify(items.map((x) => [x.contact, markKey(x.contact)]).filter((x) => x[1]).sort());
    if (now !== marksWere) { marksWere = now; ctx.redraw(); }
    paintBar();
  }
  function jump() {
    const L = waiting().sort((a, b) => a.at - b.at || a.id - b.id);   // the customer who waits longest first
    if (!L.length) return;
    const i = cur ? L.findIndex((x) => x.contact === cur.contact) : -1;
    ctx.open(L[(i + 1) % L.length].contact);
  }

  // ---- drawing: the counter next to the channel line, and for admins the switch under it
  let bar = null, counter = null;
  function mount() {
    const at = $('#ctxBar');
    if (!at || bar) return;
    // the counter shares the channel's line, so the list below never moves when it comes and goes
    const rowBox = ctx.h('div', { class: 'dr-ctx' });
    counter = ctx.h('button', { class: 'dr-count', type: 'button', hidden: true, onclick: safe(jump) });
    bar = ctx.h('div', { class: 'dr-bar', role: 'group', 'aria-label': 'AI drafts', hidden: true });
    at.replaceWith(rowBox); rowBox.append(at, counter); rowBox.after(bar);
  }
  function put(el, key, make) { if (el._k !== key) { el._k = key; el.replaceChildren(...make()); } }
  const seg = (label, opts, on, fn, off) => ctx.h('div', { class: 'dr-seg', role: 'group', 'aria-label': label }, opts.map(([k, t]) =>
    ctx.h('button', { type: 'button', class: k === on ? 'on' : null, 'aria-pressed': String(k === on), disabled: off, onclick: safe(() => { if (k !== on) return fn(k); }) }, t)));
  function status() {
    if (auto() && st.state !== 'on') return st.worker_ok ? ['Ready', false] : ['Not ready: the bot is not running', true];
    if (!st.worker_ok) return [auto() ? 'Autopilot is not running' : 'The drafter is not running', true];
    if (st.paused) return [`Paused${st.reason ? `: ${st.reason}` : ''}`, true];
    return [auto() ? 'Autopilot running' : 'Drafter running', false];
  }
  function paintBar() {
    if (!bar) return;
    const n = waiting().length;
    counter.hidden = !n;
    const says = `${auto() ? 'Needs a person' : 'Drafts'}: ${n}`;
    if (n && counter.textContent !== says) { counter.textContent = says; counter.title = auto() ? 'Go to the next chat that needs a person' : 'Go to the next chat with a draft'; }
    const show = !!st && st.can_switch && !dark;
    bar.hidden = !show;
    if (!show) return;
    const h = ctx.h, on = st.state === 'on', name = auto() ? 'Autopilot' : 'AI drafts', [say1, warn] = status();
    const rest = on ? ` · ${auto() ? `${n} need${n === 1 ? 's' : ''} a person` : `${n} waiting`} · ${st.sent} sent today${st.test ? ' · test: nothing is really sent' : ''}` : ' · the previous system answers';
    put(bar, JSON.stringify([on, st.mode, st.audience, say1, rest, sw]), () => [
      h('div', { class: 'dr-row' }, h('b', null, name), seg(name, [['off', 'Off'], ['on', 'On']], st.state, (k) => { sw.ask = k; sw.aud = st.audience; sw.err = ''; paintBar(); }, sw.busy)),
      sw.ask ? h('div', { class: 'dr-ask', role: 'alertdialog', 'aria-label': 'Are you sure?' },
        h('p', null, sw.ask === 'on' ? (auto() ? 'Switch on? The new agent answers customers and acts by itself: messages, links, replacements, sales. Version 2 stops.' : 'Switch on? Version 2 stops answering by itself; the new agent drafts and a person approves.') : 'Switch off? Back to the previous system.'),
        sw.ask === 'on' ? who(sw.aud, (k) => { sw.aud = k; paintBar(); }) : null,
        h('div', { class: 'dr-foot' }, btn(sw.busy ? 'One moment…' : sw.ask === 'on' ? 'Switch on' : 'Switch off', 'primary', () => flip(sw.ask, sw.ask === 'on' ? sw.aud : null), sw.busy), btn('Cancel', 'ghost', () => { sw.ask = ''; paintBar(); }, sw.busy)))
        : on ? who(st.audience, (k) => flip('on', k)) : null,
      sw.err ? h('p', { class: 'dr-err', role: 'alert' }, sw.err) : null,
      h('p', { class: 'dr-status', role: 'status' }, h('span', { class: warn ? 'dr-no' : null }, say1), rest)].filter(Boolean));
  }
  const who = (aud, fn) => ctx.h('div', { class: 'dr-row' }, ctx.h('span', null, auto() ? 'Who sees the bot’s notes' : 'Who sees the drafts'), seg(auto() ? 'Who sees the bot’s notes' : 'Who sees the drafts', [['all', 'Everyone'], ['admins', 'Only admins']], aud, fn, sw.busy));
  async function flip(state, audience) {
    if (sw.busy) return;
    sw.busy = true; sw.err = ''; paintBar();
    try {
      const r = await call('switch', { state, ...(audience ? { audience } : {}) }, ACT_MS);
      st = cleanState(obj(r.state) ? r.state : r);
      sw.ask = ''; if (!visible()) { items = []; checkCur(); }
    } catch (e) { if (!(e instanceof Bad)) { sw.busy = false; throw e; } sw.err = sentence(e, 'switch'); }
    sw.busy = false; actedAt = Date.now();
    paintAll(); plan(300);
  }
  function paintAll() { if (!ctx) return; paintCard(); paintMarks(); }

  function start(c) {
    if (ctx || C.demo) return;               // the local demo has no drafts
    ctx = c;
    mount();
    document.addEventListener('visibilitychange', safe(back));
    return poll();
  }
  window.DeskDrafts = { start: safe(start), opened: safe(opened), closed: safe(closed), markKey: safe(markKey, ''), mark: safe(mark, null) };
})();
