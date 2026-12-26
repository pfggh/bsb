// js/leads.js — Leads & ads v3 (admins only). Opened from the sidebar; data from the leads_ads edge function (op report2).
// Two views of the same period:
//   TikTok’s report (default) — what TikTok itself reports, in TikTok’s words: total, campaigns, ads, days (`reported`).
//   Our own count — what we count from the chats and sales in the desk: the three platforms, every ad, the sources
//   without ads, two sentences, and the people behind any number (they open the chat in the desk).
(function () {
  'use strict';
  const C = window.DESK || {}, POLL_MS = 120000, TZ = 'Asia/Beirut', LS = 'la_state_v2';
  let U = null, root = null, timer = null, tipEl = null;
  const PERIODS = [['today', 'Today', '1'], ['yesterday', 'Yesterday', '2'], ['7d', '7 days', '3'], ['30d', '30 days', '4']];
  const PLAT = { tiktok: 'TikTok', meta: 'Meta', google: 'Google' };
  const PLAT_MARK = { tiktok: 'T', meta: 'M', google: 'G' };
  const FREE = { instagram_dm: 'Instagram messages', tiktok_dm: 'TikTok messages', instagram_link: 'Instagram link', catalog: 'WhatsApp catalog', whatsapp: 'New on WhatsApp, no ad', returning: 'Customers coming back' };
  const SRC_SHORT = { tiktok_ad: 'TikTok ad', meta_ad: 'Meta ad', google_ad: 'Google ad', page_other: 'Our page', instagram_dm: 'Instagram', tiktok_dm: 'TikTok message',
    instagram_link: 'Instagram link', catalog: 'Catalog', whatsapp: 'WhatsApp', returning: 'Came back' };
  const VERDICT = { pays: 'Pays back', close: 'Close', losing: 'Losing', early: 'Too early', giveaway: 'Giveaway', unknown_cost: 'Cost not known', off: 'Off' };
  const AD_STATUS = { rejected: 'Rejected', paused: 'Paused', off: 'Off' };
  const ONLY = { wrote: 'who wrote', buyers: 'who bought', waiting: 'waiting for a person' };
  // the same seven figures everywhere; `s` is the short name used when rows stack on a phone
  const VIEWS = [['tiktok', 'TikTok’s report', 'T'], ['own', 'Our own count', 'O']];
  // TikTok's own figures under TikTok's own names: [key, heading, short name when rows stack, what it is]
  const TK = [
    ['spend', 'Spent', 'Spent', 'What TikTok charged. Ads Manager calls it Cost.'],
    ['impressions', 'Impressions', 'Impressions', 'How many times the ads were shown.'],
    ['clicks', 'Clicks', 'Clicks', 'Taps on an ad that lead to our page.'],
    ['ctr', 'CTR', 'CTR', 'Clicks out of every 100 impressions.'],
    ['cpc', 'CPC', 'CPC', 'Spent divided by clicks.'],
    ['cpm', 'CPM', 'CPM', 'What 1,000 impressions cost.'],
    ['conversions', 'Conversions', 'Conversions', 'How often the event an ad is set to get happened, as TikTok counts it.'],
    ['cost_per_conversion', 'Cost per conversion', 'Per conversion', 'Spent divided by conversions. Ads Manager calls it CPA.'],
    ['payments', 'Payments', 'Payments', 'Complete payment events that TikTok credits to the ads.'],
    ['cost_per_payment', 'Cost per payment', 'Per payment', 'Spent divided by payments.'],
    ['payment_value', 'Payment value', 'Value', 'The sale amounts sent to TikTok with those payments.'],
    ['roas', 'ROAS', 'ROAS', 'Payment value for every $1 spent.'],
  ];
  const TK_NIL = { ctr: 'No impressions', cpm: 'No impressions', cpc: 'No clicks', cost_per_conversion: 'No conversions', cost_per_payment: 'No payments', roas: 'Nothing spent' };
  const TK_COUNT = new Set(['impressions', 'clicks', 'conversions', 'payments']);
  const TK_LOW_FIRST = new Set(['cpc', 'cpm', 'cost_per_conversion', 'cost_per_payment']);   // a first click sorts these cheapest first
  const TK_STATUS = { rejected: 'Rejected', off: 'Off', deleted: 'Deleted' };
  const COLS = [['spend', 'Spent', 'Spent'], ['chats', 'Chats', 'Chats'], ['wrote', 'Wrote', 'Wrote'], ['buyers', 'New customers', 'New customers'],
    ['money', 'Money back', 'Money back'], ['cost', 'Cost per new customer', 'Cost per new'], ['back', 'Back per $1', 'Back per $1']];

  const saved = (() => { try { return JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { return {}; } })();
  const st = {
    period: PERIODS.some((p) => p[0] === saved.period) ? saved.period : '7d',
    view: saved.view === 'own' ? 'own' : 'tiktok',
    tkSort: { key: 'spend', dir: -1 }, tkAll: false, tkDaysAll: false,
    data: null, sig: '', error: '', stale: '', loading: false, loadedAt: 0,
    showOff: false, help: false,
    spend: null,            // {ad_key, usd, from, to, busy, error}
    ppl: { open: false, filter: {}, q: '', rows: [], total: 0, loading: false, error: '', cur: -1, key: '' },
    scroll: 0,
  };
  function persist() { try { localStorage.setItem(LS, JSON.stringify({ period: st.period, view: st.view })); } catch (e) { /* private mode */ } }

  // ---------- tiny DOM helper (own copy: flattens any depth, skips null/false)
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'value') e.value = v;
      else if (k === 'disabled' || k === 'checked' || k === 'selected' || k === 'open') e[k] = !!v;
      else e.setAttribute(k, v === true ? '' : String(v));
    }
    for (const kid of kids.flat(Infinity)) { if (kid == null || kid === false) continue; e.append(kid instanceof Node ? kid : document.createTextNode(String(kid))); }
    return e;
  }
  const ic = (n, c) => { try { return U && U.icon ? U.icon(n, c == null ? 'sm' : c) : null; } catch (e) { return null; } };

  // ---------- numbers and words
  const num = (x) => (typeof x === 'number' && isFinite(x) ? x : null);
  const arr = (x) => (Array.isArray(x) ? x : []);
  const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
  const nf = new Intl.NumberFormat('en-US');
  function int(x) { x = num(x); return x == null ? '–' : nf.format(Math.round(x)); }
  function usd(x) {   // whole above $100 and for whole dollars, else two decimals
    x = num(x); if (x == null) return '–';
    const a = Math.abs(x), sign = x < 0 ? '-' : '';
    if (a >= 100 || Math.abs(a - Math.round(a)) < 0.005) return sign + '$' + nf.format(Math.round(a));
    return sign + '$' + a.toFixed(2);
  }
  function usd2(x) { x = num(x); if (x == null) return '–'; return (x < 0 ? '-' : '') + '$' + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }   // to the cent, as TikTok shows it
  function cost(x) { x = num(x); if (x == null) return '–'; return x >= 20 ? '$' + nf.format(Math.round(x)) : '$' + x.toFixed(2); }
  function back(x) { x = num(x); return x == null ? '–' : '$' + x.toFixed(2); }
  function mins(m) {
    m = num(m); if (m == null) return '–';
    if (m < 1) return 'under a minute';
    if (m < 60) return Math.round(m) + ' min';
    const hh = Math.floor(m / 60), mm = Math.round(m % 60);
    if (hh >= 24) { const d = Math.round(m / 1440); return d + (d === 1 ? ' day' : ' days'); }
    return hh + ' h' + (mm && hh < 10 ? ' ' + mm + ' min' : '');
  }
  const fTime = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hourCycle: 'h12' });
  const fDay = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'short' });
  const fWd = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short' });
  const fKey = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  function clock(iso) { const d = iso ? new Date(iso) : null; return d && !isNaN(d) ? fTime.format(d).replace(/\s?([ap])m/i, ' $1m').toLowerCase() : '–'; }
  function dayName(key) { const d = key ? new Date(String(key).slice(0, 10) + 'T12:00:00Z') : null; return d && !isNaN(d) ? fDay.format(d) : '–'; }
  function range(a, b) {   // "13–19 Dec", "30 Nov – 6 Dec", "19 Dec"
    if (!a || !b) return '';
    if (a === b) return dayName(a);
    const A = dayName(a).split(' '), B = dayName(b).split(' ');
    return A[1] === B[1] ? `${A[0]}–${B[0]} ${B[1]}` : `${dayName(a)} – ${dayName(b)}`;
  }
  function when(iso) {   // "2:05 pm" today, "Yesterday 9:10 pm", "16 Dec 4:00 pm"
    const d = iso ? new Date(iso) : null; if (!d || isNaN(d)) return '–';
    const today = fKey.format(new Date(nowMs())), k = fKey.format(d), y = fKey.format(new Date(nowMs() - 86400000));
    return (k === today ? '' : k === y ? 'Yesterday ' : fDay.format(d) + ' ') + clock(iso);
  }
  function nowMs() { try { return U && U.now ? U.now() : Date.now(); } catch (e) { return Date.now(); } }
  function plural(n, one, many) { return `${int(n)} ${num(n) === 1 ? one : many || one + 's'}`; }
  const addDays = (k, n) => { const d = new Date(k + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  function periodDates(p) {
    const t = fKey.format(new Date(nowMs()));
    if (p === 'today') return { from: t, to: t };
    if (p === 'yesterday') { const y = addDays(t, -1); return { from: y, to: y }; }
    if (p === '30d') return { from: addDays(t, -29), to: t };
    return { from: addDays(t, -6), to: t };
  }
  function periodWords() { return { today: 'today', yesterday: 'yesterday', '7d': 'these 7 days', '30d': 'these 30 days' }[st.period] || 'in this period'; }
  function beforeWords() { return { today: 'yesterday', yesterday: 'the day before', '7d': 'the 7 days before', '30d': 'the 30 days before' }[st.period] || 'the period before'; }
  function maskless(c) { c = String(c || ''); return /^\d{8,}$/.test(c) ? '+' + c : c.replace(/^(ig|tt)_/, ''); }
  function toast(m, kind) { try { if (U && U.toast) U.toast(m, kind); } catch (e) { /* ignore */ } }

  // ---------- API (own endpoint: DeskApi.call() is hard-wired to /functions/v1/desk)
  async function call(op, body) {
    let t = ''; try { t = localStorage.getItem('desk_token') || ''; } catch (e) { /* none */ }
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 30000);
    try {
      const r = await fetch(C.demo ? '/api/leads_ads' : `${C.supabaseUrl}/functions/v1/leads_ads`, {
        method: 'POST', credentials: 'omit', signal: ctl.signal,
        headers: { 'Content-Type': 'application/json', 'x-desk-token': t }, body: JSON.stringify(Object.assign({ op }, body || {})) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error((d && d.error) || `The server answered ${r.status}`);
      return d;
    } catch (e) {
      try { if (U && U.api && U.api.report) U.api.report('api', 'leads_ads:' + op, { why: String(e && e.message).slice(0, 80) }); } catch (x) { /* ignore */ }
      if (e && e.name === 'AbortError') throw new Error('The server took too long to answer');
      throw e;
    } finally { clearTimeout(tm); }
  }

  let pplSeq = 0, loadSeq = 0;
  async function load(manual) {
    if (!root || (st.loading && !manual)) return;
    const seq = ++loadSeq;
    st.loading = true; root.classList.add('busy');
    const want = st.period;
    let changed = false;
    try {
      const d = await call('report2', periodDates(want));
      if (want !== st.period || seq !== loadSeq) return;
      if (!d || typeof d !== 'object' || !Array.isArray(d.platforms)) throw new Error('The answer was empty');
      const hadTrouble = !!(st.error || st.stale);
      st.error = ''; st.stale = ''; st.loadedAt = nowMs();
      const sig = JSON.stringify(d);
      changed = sig !== st.sig || manual || hadTrouble;
      if (changed) { st.sig = sig; st.data = d; }
    } catch (e) {
      if (seq !== loadSeq) return;
      changed = true;
      if (st.data) st.stale = (e && e.message) || 'network error';
      else st.error = (e && e.message) || 'Could not load';
    } finally {
      if (seq === loadSeq) {
        st.loading = false;
        if (root) { root.classList.remove('busy'); if (changed) draw(); else drawHeadOnly(); }
      }
    }
    if (seq === loadSeq && st.ppl.open && st.data && changed) loadPeople(false);
  }

  function pplBody() {
    const out = { v: 2 }, f = obj(st.ppl.filter);
    for (const k of Object.keys(f)) if (f[k] != null && f[k] !== '' && k !== 'q') out[k] = f[k];
    if (st.ppl.q.trim()) out.q = st.ppl.q.trim();
    return out;
  }
  async function loadPeople(reset, more) {
    if (!root || !st.ppl.open) return;
    const P = st.ppl, key = st.period + JSON.stringify(pplBody());
    if (reset || key !== P.key) { P.rows = []; P.total = 0; P.cur = -1; }
    P.key = key;
    const seq = ++pplSeq;
    P.loading = true; drawPeopleList();
    try {
      const offset = more ? P.rows.length : 0, limit = more ? 100 : Math.max(100, P.rows.length);
      const d = await call('people', Object.assign(periodDates(st.period), { filter: pplBody(), limit, offset }));
      if (seq !== pplSeq) return;
      const rows = arr(d && d.rows).filter((r) => r && typeof r === 'object');
      P.rows = more ? P.rows.concat(rows) : rows;
      P.total = num(d && d.total) == null ? P.rows.length : d.total;
      P.error = '';
    } catch (e) {
      if (seq !== pplSeq) return;
      P.error = (e && e.message) || 'Could not load';
    } finally {
      if (seq === pplSeq) { P.loading = false; drawPeopleList(); }
    }
  }

  // ---------- the data
  const D = () => obj(st.data);
  const plats = () => arr(D().platforms).filter((p) => p && typeof p === 'object' && p.key);
  const adsAll = () => arr(D().ads).filter((a) => a && typeof a === 'object' && a.ad_key);
  const freeAll = () => arr(D().free).filter((f) => f && typeof f === 'object' && f.key);
  const adName = (a) => String(a.name || a.ad_key || 'Ad');

  // ---------- tooltips (same idea as team.js: data-tip on any element; shows on hover, focus and tap)
  function tipOn(e) {
    const t = e.target && e.target.closest && e.target.closest('[data-tip]');
    if (!t || !root || !root.contains(t)) { if (tipEl) tipEl.hidden = true; return; }
    if (!tipEl || !root.contains(tipEl)) { tipEl = h('div', { class: 'tm-tip la-tip', role: 'tooltip' }); root.append(tipEl); }
    tipEl.hidden = false; tipEl.textContent = String(t.dataset.tip);
    const r = t.getBoundingClientRect(), w = tipEl.offsetWidth, hh = tipEl.offsetHeight;
    let x = r.left + r.width / 2 - w / 2; x = Math.max(8, Math.min(x, window.innerWidth - w - 8));
    let y = r.top - hh - 8; if (y < 8) y = r.bottom + 8;
    tipEl.style.left = x + 'px'; tipEl.style.top = y + 'px';
  }

  // ---------- drawing
  function draw() {
    if (!root) return;
    try { drawInner(); } catch (e) {
      try { console.warn('leads: draw failed', e); } catch (x) { /* ignore */ }
      root.replaceChildren(head(), h('div', { class: 'tm-body la-body' }, h('div', { class: 'la-wrap' },
        h('div', { class: 'la-state' }, h('p', { class: 'la-state-t' }, 'This page could not be drawn.'),
          h('button', { class: 'btn', type: 'button', onclick: () => { st.sig = ''; load(true); } }, 'Try again')))));
    }
  }
  function drawHeadOnly() { const old = root && root.querySelector('.la-head'); if (old) old.replaceWith(head()); }
  function drawInner() {
    const old = root.querySelector('.la-body');
    const scroll = old ? old.scrollTop : st.scroll;
    const act = document.activeElement, focusKey = act && root.contains(act) ? act.dataset.k : null;
    const sel = focusKey && act && 'selectionStart' in act ? [act.selectionStart, act.selectionEnd] : null;
    const body = h('div', { class: 'tm-body la-body' }, h('div', { class: 'la-wrap' }, content()));
    root.replaceChildren(head(), body);
    tipEl = null;
    drawPeopleList();
    body.scrollTop = scroll;
    if (focusKey) {
      const n = root.querySelector(`[data-k="${CSS.escape(focusKey)}"]`);
      if (n) { n.focus({ preventScroll: true }); if (sel && 'setSelectionRange' in n) { try { n.setSelectionRange(sel[0], sel[1]); } catch (e) { /* date inputs */ } } }
    }
  }

  function head() {
    const p = obj(D().period), f = obj(D().fresh);
    const updated = st.loadedAt ? 'updated ' + clock(new Date(st.loadedAt).toISOString()) : '';
    const prevTo = p.from ? addDays(p.from, -1) : '', prevFrom = p.from && num(p.days) ? addDays(p.from, -p.days) : '';
    return h('header', { class: 'tm-head la-head' },
      h('div', { class: 'la-head-1' },
        h('button', { class: 'btn sm', type: 'button', onclick: () => close(false), 'aria-label': 'Back to chats' }, ic('back'), h('span', { class: 'la-hide-s' }, 'Back to chats'), h('kbd', { class: 'la-hide-s' }, 'Esc')),
        h('h2', null, 'Leads & ads'),
        h('div', { class: 'la-views', role: 'group', 'aria-label': 'Whose numbers' },
          VIEWS.map(([k, l, key]) => h('button', { class: 'tm-tab' + (st.view === k ? ' on' : ''), type: 'button', 'aria-pressed': String(st.view === k), 'data-view': k,
            title: `Key ${key}`, onclick: () => setView(k) }, l))),
        h('div', { class: 'la-periods', role: 'group', 'aria-label': 'Period' },
          PERIODS.map(([k, l, key]) => h('button', { class: 'tm-tab' + (st.period === k ? ' on' : ''), type: 'button', 'aria-pressed': String(st.period === k),
            title: `Key ${key}`, onclick: () => setPeriod(k) }, l))),
        h('button', { class: 'icon-btn la-refresh', type: 'button', title: 'Refresh (R)', 'aria-label': 'Refresh', onclick: () => { st.sig = ''; load(true); } }, ic('refresh', ''))),
      h('div', { class: 'la-head-2' },
        p.from ? h('span', null, range(p.from, p.to), prevFrom ? h('span', { class: 'la-muted la-hide-s' }, `, changes are against ${range(prevFrom, prevTo)}`) : null) : h('span', null, ''),
        st.stale ? h('span', { class: 'la-stale', role: 'status', title: st.stale }, 'Could not refresh', h('span', { class: 'la-hide-s' }, '; showing the numbers from ' + clock(new Date(st.loadedAt).toISOString())),
          ' ', h('button', { class: 'la-link', type: 'button', onclick: () => { st.sig = ''; load(true); } }, 'Retry'))
          : f.stale === true && !arr(D().needs).some((n) => n && n.key === 'stale') ? h('span', { class: 'la-stale' }, st.view === 'tiktok' ? 'TikTok’s figures may be behind' : 'Ad spend may be behind')
            : updated ? h('span', { class: 'la-muted la-upd' }, updated) : null));
  }

  function content() {
    if (st.error && !st.data) {
      return h('div', { class: 'la-state' },
        h('p', { class: 'la-state-t' }, 'The numbers could not be loaded.'),
        h('p', { class: 'la-muted' }, st.error),
        h('button', { class: 'btn', type: 'button', 'data-k': 'retry', onclick: () => { st.error = ''; draw(); load(true); } }, 'Retry'));
    }
    if (!st.data) return skeleton();
    if (st.view === 'tiktok') return rep() ? [needs(), tkTop(), tkAdsSection(), tkDaysSection(), tkAlso(), tkHelp(), footer()] : [needs(), tkMissing(), footer()];
    return [needs(), platformsSection(), adsSection(), freeSection(), sentences(), peopleSection(), helpSection(), footer()];
  }
  function skeleton() {
    const tbl = (n) => h('div', { class: 'la-sk-tbl' }, Array.from({ length: n }, () => h('div', { class: 'la-sk-r' }, h('i', { class: 'w30' }), h('i', { class: 'w8' }), h('i', { class: 'w8' }), h('i', { class: 'w8' }), h('i', { class: 'w8' }))));
    return h('div', { class: 'la-skel', 'aria-busy': 'true', 'aria-label': 'Loading' }, h('i', { class: 'la-sk-line w50' }), tbl(3), h('i', { class: 'la-sk-line w20' }), tbl(5));
  }

  // 1. needs you
  function needs() {
    const list = arr(D().needs).filter((n) => n && n.text).slice(0, 4);
    if (!list.length) return h('p', { class: 'la-calm' }, 'Nothing needs you right now.');
    return h('section', { class: 'la-needs', 'aria-label': 'Needs you' },
      h('h3', { class: 'la-h' }, 'Needs you'),
      h('ul', { class: 'la-need-list' }, list.map((n) => {
        const kind = obj(n.target).kind, can = kind && kind !== 'none';
        const tone = n.tone === 'bad' || n.tone === 'warn' ? n.tone : 'info';
        const inner = [h('i', { class: 'la-dot ' + tone, 'aria-hidden': 'true' }), h('span', { class: 'la-need-t' }, String(n.text)), can ? h('span', { class: 'la-need-go', 'aria-hidden': 'true' }, ic('chev')) : null];
        return h('li', null, can ? h('button', { class: 'la-need', type: 'button', 'data-need': n.key || '', onclick: () => needGo(n) }, inner) : h('div', { class: 'la-need still' }, inner));
      })));
  }
  function waitContact(threadId) { const w = arr(obj(D().care).waiting_now).find((x) => x && x.thread_id === threadId); return w ? (w.contact || w.phone || '') : ''; }
  function needGo(n) {
    const t = obj(n.target);
    if (t.kind === 'chat') { const c = t.contact || t.phone || waitContact(t.thread_id); if (c) goChat(c); else peopleOpen({ only: 'waiting' }); }
    else if (t.kind === 'people') peopleOpen(Object.keys(obj(t.filter)).length ? t.filter : (t.ad_key ? { ad_key: t.ad_key } : {}));
    else if (t.kind === 'meta_spend') openSpend(t.ad_key || '');
    else if (t.kind === 'ad') showAd(t.ad_key);
  }

  // ---------- TikTok’s report: only what TikTok says (`reported` = ads.reported); nothing of ours is mixed in
  const rep = () => { const r = D().reported; return r && typeof r === 'object' && !Array.isArray(r) && r.total && typeof r.total === 'object' ? r : null; };
  const rows = (x) => arr(x).filter((r) => r && typeof r === 'object');
  const events = (x) => arr(x).filter((e) => e && e.event && num(e.n));
  function tkFmt(k, x) {
    x = num(x); if (x == null) return null;
    if (k === 'spend' || k === 'payment_value') return usd2(x);
    if (k === 'ctr') return x.toFixed(2) + '%';
    if (k === 'cpc' || k === 'cpm' || k === 'cost_per_conversion' || k === 'cost_per_payment') return '$' + x.toFixed(2);
    if (k === 'roas') return x.toFixed(2);
    return int(x);
  }
  // m = one row of TikTok figures; o = {prev: the period before (changes on Spent / Conversions / Payments), ev: a line under Conversions}
  function tkCells(m, o) {
    o = o || {}; m = obj(m); const prev = o.prev && typeof o.prev === 'object' ? o.prev : null;
    return TK.map(([k, , short]) => {
      const v = num(m[k]), txt = tkFmt(k, v);
      return td('tk-' + k, short,
        txt == null ? dash(TK_NIL[k] || 'TikTok did not report it') : h('span', { class: 'la-v' + (!v && TK_COUNT.has(k) ? ' la-zero' : '') + (k === 'roas' && v >= 1 ? ' la-good' : '') }, txt),
        prev && (k === 'spend' || k === 'conversions' || k === 'payments') ? change(v, prev[k], k === 'spend' ? null : true, k === 'spend' ? usd2 : int) : null,
        k === 'conversions' && o.ev ? h('span', { class: 'la-ev' }, o.ev) : null);
    });
  }
  function tkColgroup() { return h('colgroup', null, h('col', { class: 'la-col-name' }), TK.map((c) => h('col', { class: 'la-col-tk-' + c[0] }))); }
  function tkHead(first, sortable) {
    const s = st.tkSort;
    return h('thead', null, h('tr', null, h('th', { scope: 'col', class: 'la-c-name' }, first),
      TK.map(([k, label, , tip]) => {
        const on = sortable && s.key === k;
        return h('th', { scope: 'col', class: 'la-n', 'aria-sort': on ? (s.dir < 0 ? 'descending' : 'ascending') : null },
          sortable ? h('button', { class: 'la-sort', type: 'button', 'data-sort': k, 'data-tip': tip + ' Click to sort the ads by it.', onclick: () => tkSortBy(k) }, label, on ? h('span', { class: 'la-sort-i', 'aria-hidden': 'true' }, s.dir < 0 ? '▼' : '▲') : null)
            : h('span', { 'data-tip': tip, tabindex: '0' }, label));
      })));
  }
  function tkSortBy(k) {
    const s = st.tkSort;
    st.tkSort = s.key === k ? { key: k, dir: -s.dir } : { key: k, dir: TK_LOW_FIRST.has(k) ? 1 : -1 };
    draw();
  }
  const evWords = (list) => events(list).map((e) => `${int(e.n)} ${e.event}`).join(' · ');

  // 1. the total and the campaigns
  function tkTop() {
    const R = rep(), T = obj(R.total), camps = rows(R.campaigns);
    const evs = events(T.conv_events), mixed = evs.length > 1;
    const body = [h('tr', { class: 'la-r la-tk-total', 'data-tk': 'total' },
      h('td', { class: 'la-c-name' }, h('div', { class: 'la-pname' }, mark('tiktok'), h('b', null, 'All TikTok ads')),
        h('div', { class: 'la-asub' }, h('span', { class: 'la-muted' }, num(T.ads) ? `${plural(T.ads, 'ad')} ran ${periodWords()}` : `No ad ran ${periodWords()}`))),
      tkCells(T, { prev: R.prev, ev: mixed ? evWords(evs) : null }))];
    for (const c of camps) {
      const on = num(c.ads_on) || 0, rej = num(c.ads_rejected) || 0;
      body.push(h('tr', { class: 'la-r' + (on ? '' : ' is-off'), 'data-camp': String(c.id || '') },
        h('td', { class: 'la-c-name' },
          h('div', { class: 'la-aname' }, h('b', { dir: 'auto', title: String(c.full_name || c.name || '') }, String(c.name || 'Campaign'))),
          h('div', { class: 'la-asub' }, h('span', { class: 'la-muted' }, on ? `${plural(on, 'ad')} on now` : 'Not running now'),
            rej ? h('span', { class: 'la-status s-rejected' }, `${int(rej)} rejected`) : null)),
        tkCells(c, { ev: mixed ? events(c.conv_events).map((e) => e.event).join(', ') : null })));
    }
    return h('section', { class: 'la-sec', id: 'la-tk' },
      h('h3', { class: 'la-h' }, 'TikTok', h('span', { class: 'la-h-n' }, 'as TikTok reports it' + (evs.length === 1 ? ` · a conversion here is a ${evs[0].event}` : ''))),
      h('div', { class: 'la-panel' }, h('table', { class: 'la-t la-t-tk' }, tkColgroup(), tkHead('Campaign', false), h('tbody', null, body))));
  }

  // 2. every ad TikTok delivered in the period
  function tkAdRow(a, mixed) {
    const stt = TK_STATUS[a.status] ? a.status : '';
    const url = /^https?:\/\//i.test(String(a.url || '')) ? a.url : '';
    const name = String(a.name || a.ad_id || 'Ad');
    return h('tr', { class: 'la-r' + (stt ? ' is-' + stt : ''), 'data-tkad': String(a.ad_id || '') },
      h('td', { class: 'la-c-name' },
        h('div', { class: 'la-aname' }, h('b', { dir: 'auto', title: name }, name),
          url ? h('a', { class: 'la-ext', href: url, target: '_blank', rel: 'noopener noreferrer', title: 'Open the page this ad leads to', 'aria-label': 'Open the page this ad leads to, in a new tab' }, '↗') : null),
        h('div', { class: 'la-asub' }, a.campaign ? h('span', { class: 'la-muted', dir: 'auto' }, String(a.campaign)) : null,
          stt ? h('span', { class: 'la-status s-' + stt }, TK_STATUS[stt]) : null)),
      tkCells(a, { ev: mixed && a.conv_event ? String(a.conv_event) : null }));
  }
  function tkAdsSection() {
    const R = rep(), s = st.tkSort, mixed = events(obj(R.total).conv_events).length > 1;
    let ads = rows(R.ads).filter((a) => a.ad_id != null);
    if (!ads.length) return h('section', { class: 'la-sec', id: 'la-tk-ads' }, h('h3', { class: 'la-h' }, 'Ads'), h('p', { class: 'la-calm' }, `TikTok reports no ad delivered ${periodWords()}.`));
    if (s.key !== 'spend' || s.dir !== -1) {
      ads = ads.map((a, i) => [a, i]).sort((x, y) => {   // a missing figure is always last
        const a = num(x[0][s.key]), b = num(y[0][s.key]);
        if (a == null || b == null) return a == null && b == null ? x[1] - y[1] : a == null ? 1 : -1;
        return (a - b) * s.dir || x[1] - y[1];
      }).map((x) => x[0]);
    }
    const shown = st.tkAll ? ads : ads.slice(0, 12), more = ads.length - shown.length;
    return h('section', { class: 'la-sec', id: 'la-tk-ads' },
      h('h3', { class: 'la-h' }, 'Ads', h('span', { class: 'la-h-n' }, `${plural(ads.length, 'ad')} delivered ${periodWords()}`)),
      h('div', { class: 'la-panel' }, h('table', { class: 'la-t la-t-tk la-t-tkads' }, tkColgroup(), tkHead('Ad', true), h('tbody', null, shown.map((a) => tkAdRow(a, mixed)))),
        more > 0 || (st.tkAll && ads.length > 12) ? h('button', { class: 'la-more', type: 'button', 'data-k': 'tk-more', 'aria-expanded': String(st.tkAll), onclick: () => { st.tkAll = !st.tkAll; draw(); } },
          st.tkAll ? 'Show only the first 12' : `Show ${int(more)} more`) : null));
  }

  // 3. day by day, newest first
  function dayLabel(key) { const d = key ? new Date(String(key).slice(0, 10) + 'T12:00:00Z') : null; return d && !isNaN(d) ? `${fWd.format(d)} ${dayName(key)}` : '–'; }
  function tkDaysSection() {
    const R = rep(), days = rows(R.days).filter((d) => d.day).slice().reverse();
    if (days.length < 2) return null;
    const today = fKey.format(new Date(nowMs()));
    const shown = st.tkDaysAll ? days : days.slice(0, 7), more = days.length - shown.length;
    return h('section', { class: 'la-sec', id: 'la-tk-days' },
      h('h3', { class: 'la-h' }, 'By day'),
      h('div', { class: 'la-panel' }, h('table', { class: 'la-t la-t-tk la-t-tkdays' }, tkColgroup(), tkHead('Day', false),
        h('tbody', null, shown.map((d) => h('tr', { class: 'la-r', 'data-day': String(d.day) },
          h('td', { class: 'la-c-name' }, h('div', { class: 'la-fname' }, dayLabel(d.day), String(d.day) === today ? h('span', { class: 'la-muted' }, ' · so far') : null)),
          tkCells(d))))),
        more > 0 || (st.tkDaysAll && days.length > 7) ? h('button', { class: 'la-more', type: 'button', 'data-k': 'tk-days-more', 'aria-expanded': String(st.tkDaysAll), onclick: () => { st.tkDaysAll = !st.tkDaysAll; draw(); } },
          st.tkDaysAll ? 'Show only the last 7 days' : `Show ${int(more)} more days`) : null));
  }

  // 4. the rest of what TikTok counts, in one sentence
  function tkAlso() {
    const T = obj(rep().total), bits = [];
    if (num(T.video_views)) {
      const w = [num(T.views_2s) ? `${int(T.views_2s)} watched 2 seconds` : null, num(T.views_6s) ? `${int(T.views_6s)} watched 6 seconds` : null].filter(Boolean);
      bits.push(`${plural(T.video_views, 'video view')}${w.length ? ' (' + w.join(', ') + ')' : ''}`);
    }
    for (const [k, one, many] of [['likes', 'like'], ['comments', 'comment'], ['shares', 'share'], ['follows', 'new follower'], ['view_content', 'page view seen by the pixel', 'page views seen by the pixel'],
      ['add_to_cart', 'add to cart', 'adds to cart'], ['initiate_checkout', 'checkout started', 'checkouts started']]) if (num(T[k])) bits.push(plural(T[k], one, many));
    if (!bits.length) return null;
    return h('section', { class: 'la-lines' }, h('p', { class: 'la-line', id: 'la-tk-also' }, h('b', null, `Also counted by TikTok ${periodWords()}: `), bits.join(' · '), '.'));
  }

  // 5. how to read TikTok's report
  function tkHelp() {
    const R = rep(), evs = events(obj(R.total).conv_events), miss = num(R.missing_detail) || 0;
    return h('details', { class: 'la-help', id: 'la-tk-help', open: st.help, ontoggle: (e) => { st.help = e.target.open; } },
      h('summary', { class: 'la-fold' }, h('span', { class: 'la-fold-i' }, ic('chev')), h('b', null, 'How to read this')),
      h('dl', { class: 'la-facts' }, TK.map(([, label, , tip]) => [h('dt', null, label), h('dd', null, tip)])),
      h('ul', { class: 'la-notes' },
        h('li', null, 'Every figure on this view is TikTok’s own, read from the ad account. Nothing here is counted or estimated by us; our chats, customers and money are under “Our own count”.'),
        evs.length ? h('li', null, `A conversion is the event each ad is set to get. ${periodWords().replace(/^./, (c) => c.toUpperCase())}: ${evWords(evs)}.`) : null,
        h('li', null, 'TikTok keeps adding late conversions and payments to the day of the click for about a week, so the last days can still grow.'),
        h('li', null, 'A day is the ad account’s day (UTC+2, the same as Beirut in winter). When TikTok rejects an ad, the figures of its last day can stay a little short.'),
        miss ? h('li', null, `${plural(miss, 'day')} with spend could not be read in full; payments and video views leave ${miss === 1 ? 'it' : 'them'} out.`) : null));
  }
  function tkMissing() {
    return h('div', { class: 'la-state', id: 'la-tk-missing' },
      h('p', { class: 'la-state-t' }, 'TikTok’s report could not be read just now.'),
      h('p', { class: 'la-muted' }, 'Our own count is still here.'),
      h('button', { class: 'btn', type: 'button', 'data-k': 'tk-retry', onclick: () => { st.sig = ''; load(true); } }, 'Retry'), ' ',
      h('button', { class: 'btn', type: 'button', 'data-k': 'tk-own', onclick: () => setView('own') }, 'Show our own count'));
  }

  // ---------- cells shared by the three tables
  function dash(why) { return h('span', { class: 'la-dash', title: why || 'Not known' }, '–'); }
  function sameFilter(f) { return st.ppl.open && JSON.stringify(f) === JSON.stringify(st.ppl.filter); }
  function count(n, filter, what, o) {   // a people number: opens the list behind it
    o = o || {}; n = num(n);
    if (n == null) return dash(o.why || 'Not counted');
    if (!n) return h('span', { class: 'la-zero', 'data-tip': o.tip || null }, '0');
    const txt = (o.est ? '~' : '') + int(n);
    return h('button', { class: 'la-num' + (sameFilter(filter) ? ' on' : '') + (o.est ? ' est' : ''), type: 'button', 'data-tip': o.tip || null, 'data-f': JSON.stringify(filter),
      'aria-label': `${txt} ${what}${o.tip ? ' (' + o.tip + ')' : ''}. Show these people`, onclick: () => peopleOpen(filter) }, txt);
  }
  function change(cur, prev, goodUp, fmt) {   // a share only when both sides are big enough, else the plain "was 3"
    cur = num(cur); prev = num(prev);
    if (cur == null || prev == null) return null;
    const was = `${beforeWords()}: ${fmt(prev)}`;
    if (cur < 10 || prev < 10) return prev === cur ? null : h('span', { class: 'la-chg', title: was }, 'was ' + fmt(prev));
    const p = ((cur - prev) / prev) * 100;
    if (Math.abs(p) < 1) return h('span', { class: 'la-chg', title: was }, 'same as before');
    const up = p > 0, tone = goodUp == null ? '' : (up === goodUp ? ' good' : ' bad');
    return h('span', { class: 'la-chg' + tone, title: was }, `${up ? '▲' : '▼'} ${Math.abs(p) >= 999 ? '999+' : Math.round(Math.abs(p))}%`);
  }
  function td(key, short, ...kids) { const empty = !kids.flat(Infinity).some((k) => k != null && k !== false); return h('td', { class: 'la-n la-c-' + key + (empty ? ' la-nil' : ''), 'data-l': short }, kids); }
  // x = platform / ad / free row; f = its people filter; o = {prev, noMoney, free, spendCell, whyCost}
  function figures(x, f, o) {
    o = o || {};
    const known = x.spend_known !== false && num(x.spend) != null, prev = obj(o.prev);
    const estTip = x.est ? `Estimated by timing${num(x.platform_contacts) != null ? '; ' + (PLAT[x.platform || x.key] || 'the platform') + ' counted ' + plural(x.platform_contacts, 'contact') : ''}` : null;
    const bn = num(x.buyers_new), bo = num(x.buyers_old) || 0, ch = num(x.chats);
    const lateTip = bn && ch != null && bn > ch ? 'Counted on the day they paid; some of these chats started before this period' : null;
    const whyCost = o.whyCost || (!known ? 'Spend is not known, so there is no cost' : !bn ? 'No new customer in this period' : 'Not known');
    const whyBack = o.whyCost || (!known ? 'Spend is not known' : !(x.spend > 0) ? 'Nothing was spent' : 'Not known');
    const cells = [
      td('spend', COLS[0][2], o.free ? null : o.spendCell || (known ? [h('span', { class: 'la-v' }, usd(x.spend)), o.prev ? change(x.spend, prev.spend, null, usd) : null] : dash(x.spend_note || 'Spend is not known'))),
      td('chats', COLS[1][2], count(ch, f, 'chats', { est: !!x.est, tip: estTip }), o.prev ? change(ch, prev.chats, true, int) : null),
      td('wrote', COLS[2][2], count(x.wrote, Object.assign({}, f, { only: 'wrote' }), 'wrote in their own words')),
    ];
    if (o.untraceable) return cells.concat(h('td', { class: 'la-n la-c-none', colspan: '4' }, 'sales can’t be matched (no phone number)'));
    cells.push(
      td('buyers', COLS[3][2], h('span', { class: 'la-pair' }, count(bn, Object.assign({}, f, { only: 'buyers' }), 'new customers', { tip: lateTip }),
        bo ? h('button', { class: 'la-old', type: 'button', title: `${plural(bo, 'buyer')} who had bought from us before`, onclick: () => peopleOpen(Object.assign({}, f, { only: 'buyers' })) }, `+${int(bo)} existing`) : null),
        o.prev ? change(bn, prev.buyers_new, true, int) : null),
      td('money', o.free ? 'Money' : COLS[4][2], num(x.money) == null ? dash('Not known') : h('span', { class: 'la-v' + (x.money ? '' : ' la-zero'),
        title: num(x.money_new) != null && x.money ? `${usd(x.money_new)} of it from new customers` : null }, usd(x.money))),
      td('cost', COLS[5][2], o.free ? null : o.noMoney || num(x.cost_per_new_buyer) == null ? dash(whyCost) : h('span', { class: 'la-v' }, cost(x.cost_per_new_buyer))),
      td('back', COLS[6][2], o.free ? null : o.noMoney || num(x.back_per_dollar) == null ? dash(whyBack) : h('span', { class: 'la-v' + (x.back_per_dollar >= 1 ? ' la-good' : x.back_per_dollar ? '' : ' la-zero') }, back(x.back_per_dollar))));
    return cells;
  }
  function colgroup() { return h('colgroup', null, h('col', { class: 'la-col-name' }), h('col', { class: 'la-col-verdict' }), COLS.map((c) => h('col', { class: 'la-col-' + c[0] }))); }
  function thead(first, second, labels) {
    return h('thead', null, h('tr', null, h('th', { scope: 'col', class: 'la-c-name', colspan: second == null ? '2' : null }, first), second == null ? null : h('th', { scope: 'col', class: 'la-c-verdict' }, second),
      COLS.map((c) => h('th', { scope: 'col', class: 'la-n' }, labels && c[0] in labels ? labels[c[0]] : c[1]))));
  }
  const mark = (p) => h('span', { class: 'la-mark p-' + p, title: PLAT[p] || p, 'aria-label': PLAT[p] || p }, PLAT_MARK[p] || '?');

  // 2. platforms
  function platformsSection() {
    const rows = [];
    for (const p of plats()) {
      const quiet = (p.state === 'paused' || p.state === 'off') && !(num(p.spend) > 0) && !num(p.chats) && !num(p.buyers_new) && !num(p.buyers_old);
      const name = h('td', { class: 'la-c-name', colspan: '2' }, h('div', { class: 'la-pname' }, mark(p.key), h('b', null, PLAT[p.key] || p.key),
        !quiet && p.state_note ? h('span', { class: 'la-muted la-pnote' }, String(p.state_note)) : null));
      if (quiet) { rows.push(h('tr', { class: 'la-r la-quiet', 'data-p': p.key }, name, h('td', { class: 'la-n la-c-none', colspan: '7' }, String(p.state_note || (p.state === 'paused' ? 'Paused' : 'Off'))))); continue; }
      const unknown = p.spend_known === false || num(p.spend) == null;
      const spendCell = p.key !== 'meta' ? null : unknown
        ? [h('span', { class: 'la-unk' }, 'not connected'), h('button', { class: 'la-type', type: 'button', 'data-k': 'type-meta', onclick: () => openSpend('') }, 'Type it')]
        : [h('span', { class: 'la-v' }, usd(p.spend)), h('button', { class: 'la-type quiet', type: 'button', 'data-k': 'type-meta', title: 'Meta spend is typed by hand. Add or remove an amount', onclick: () => openSpend('') }, p.spend_note === 'typed' ? 'typed' : 'change')];
      rows.push(h('tr', { class: 'la-r', 'data-p': p.key }, name, figures(p, { platform: p.key }, { prev: p.prev, spendCell,
        whyCost: unknown && p.key === 'meta' ? 'Meta Ads is not connected and no spend is typed for these days' : null })));
      if (st.spend && p.key === 'meta') rows.push(h('tr', { class: 'la-open-tr' }, h('td', { colspan: '9' }, spendBox())));
    }
    if (st.spend && !plats().some((p) => p.key === 'meta')) rows.push(h('tr', { class: 'la-open-tr' }, h('td', { colspan: '9' }, spendBox())));
    return h('section', { class: 'la-sec', id: 'la-platforms' },
      h('h3', { class: 'la-h' }, 'Platforms'),
      h('div', { class: 'la-panel' }, h('table', { class: 'la-t la-t-plat' }, colgroup(), thead('', null), h('tbody', null, rows))));
  }

  // 3. ads
  function verdictCell(a) {
    const v = obj(a.verdict), give = a.purpose === 'giveaway' || v.key === 'giveaway';
    const key = give ? 'giveaway' : VERDICT[v.key] ? v.key : '';
    let txt = String(v.text || '');
    if (key && txt.toLowerCase().startsWith(VERDICT[key].toLowerCase())) txt = txt.slice(VERDICT[key].length).replace(/^[^:→$\d]{0,20}[:→]\s*/, '').replace(/^[\s,.;-]+/, '');   // "Too early to judge: $8 → …" under a "Too early" chip
    return h('td', { class: 'la-c-verdict' }, key ? h('span', { class: 'la-verdict v-' + key }, VERDICT[key]) : null,
      txt && txt.toLowerCase() !== (VERDICT[key] || '').toLowerCase() ? h('span', { class: 'la-vtext' }, txt) : null);
  }
  function adRow(a) {
    const give = a.purpose === 'giveaway' || obj(a.verdict).key === 'giveaway';
    const stt = AD_STATUS[a.status] ? a.status : '';
    const url = /^https?:\/\//i.test(String(a.url || '')) ? a.url : '';
    return h('tr', { class: 'la-r' + (stt ? ' is-' + stt : ''), 'data-ad': a.ad_key },
      h('td', { class: 'la-c-name' },
        h('div', { class: 'la-aname' }, h('b', { dir: 'auto', title: adName(a) + (a.since ? ' · running since ' + dayName(a.since) : '') }, adName(a)),
          url ? h('a', { class: 'la-ext', href: url, target: '_blank', rel: 'noopener noreferrer', title: 'Open the ad', 'aria-label': 'Open the ad in a new tab' }, '↗') : null),
        h('div', { class: 'la-asub' }, mark(a.platform), h('span', { class: 'la-muted', dir: 'auto' }, a.campaign ? String(a.campaign) : (PLAT[a.platform] || '')),
          stt ? h('span', { class: 'la-status s-' + stt }, AD_STATUS[stt]) : null)),
      verdictCell(a),
      figures(a, { ad_key: a.ad_key }, { noMoney: give, whyCost: give ? 'A giveaway is not judged on sales' : a.spend_known === false && a.platform === 'meta' ? 'Meta spend is not known for this ad' : null }));
  }
  const folded = (a) => a.status === 'off' && !(num(a.spend) > 0);   // off and nothing (known) spent in the period
  function adsSection() {
    const all = adsAll(), shown = all.filter((a) => !folded(a)), hidden = all.filter(folded);
    const rows = shown.map(adRow).concat(st.showOff ? hidden.map(adRow) : []);
    return h('section', { class: 'la-sec', id: 'la-ads' },
      h('h3', { class: 'la-h' }, 'Ads', all.length ? h('span', { class: 'la-h-n' }, `${int(all.length)} with spend, chats or sales ${periodWords()}`) : null),
      !all.length ? h('p', { class: 'la-calm' }, `No ad had spend, chats or sales ${periodWords()}.`)
        : h('div', { class: 'la-panel' }, h('table', { class: 'la-t la-t-ads' }, colgroup(), thead('Ad', 'How it is doing'), h('tbody', null, rows)),
          hidden.length ? h('button', { class: 'la-more', type: 'button', 'data-k': 'more-ads', 'aria-expanded': String(st.showOff), onclick: () => { st.showOff = !st.showOff; draw(); } },
            st.showOff ? 'Hide the ads that are off' : `Show ${int(hidden.length)} more`, st.showOff ? null : h('span', { class: 'la-muted' }, ' (off, no spend recorded)')) : null));
  }
  function flashRow(sel) {
    const n = root && root.querySelector(sel);
    if (!n) return false;
    n.scrollIntoView({ block: 'center', behavior: 'smooth' });
    n.classList.add('flash'); setTimeout(() => n.classList.remove('flash'), 2200);
    return true;
  }
  function showAd(k) {
    if (!k) return;
    if (st.view === 'tiktok') {   // the same ad in TikTok's list, when TikTok delivered it in this period
      const list = rep() ? rows(rep().ads) : [], i = list.findIndex((x) => x.ad_key === k);
      if (i >= 0) {
        if (!st.tkAll && (i >= 12 || st.tkSort.key !== 'spend' || st.tkSort.dir !== -1)) { st.tkAll = true; draw(); }
        if (flashRow(`tr[data-tkad="${CSS.escape(String(list[i].ad_id))}"]`)) return;
      }
      st.view = 'own'; persist(); draw();
    }
    const a = adsAll().find((x) => x.ad_key === k);
    if (a && folded(a) && !st.showOff) { st.showOff = true; draw(); }
    const n = root && root.querySelector(`tr[data-ad="${CSS.escape(String(k))}"]`);
    if (!n) return;
    n.scrollIntoView({ block: 'center', behavior: 'smooth' });
    n.classList.add('flash'); setTimeout(() => n.classList.remove('flash'), 2200);
  }

  // 4. without ads
  function freeSection() {
    const list = freeAll(); if (!list.length) return null;
    return h('section', { class: 'la-sec', id: 'la-free' },
      h('h3', { class: 'la-h' }, 'Without ads'),
      h('div', { class: 'la-panel' }, h('table', { class: 'la-t la-t-free' }, colgroup(), thead('', null, { spend: '', money: 'Money', cost: '', back: '' }),
        h('tbody', null, list.map((f) => h('tr', { class: 'la-r', 'data-free': f.key },
          h('td', { class: 'la-c-name', colspan: '2' }, h('div', { class: 'la-fname' }, String(f.label || FREE[f.key] || f.key))),
          figures(f, { free: f.key }, { free: true, untraceable: f.traceable === false })))))));
  }

  // 5 + 6. two sentences: the whole business, and how ad leads were answered
  function sentences() {
    const b = obj(D().business), c = obj(D().care), out = [];
    if (num(b.sales) != null || num(b.money) != null) {
      const lo = obj(b.left_out);
      const parts = [[b.from_new_chats, 'new chats'], [b.renewals, 'renewals'], [b.portal_no_phone, 'Netflix/Shahid portal']].filter((x) => num(x[0]) != null);
      out.push(h('p', { class: 'la-line', id: 'la-business' }, h('b', null, `All sales ${periodWords()}: `), `${plural(b.sales, 'sale')}, `,
        h('span', { class: num(lo.n) ? 'la-hint' : null, 'data-tip': num(lo.n) ? `${plural(lo.n, 'entry', 'entries')} worth ${usd(lo.money)} left out: the same sale typed twice within an hour, or a plan length that is not on the price list` : null,
          tabindex: num(lo.n) ? '0' : null }, usd(b.money)), ' at list price',
        parts.length ? [' — ', parts.map((x, i) => [i ? ' · ' : '', usd(x[0]), ' ', x[1]])] : null, '.',
        num(b.whish_received) != null ? ` Whish received ${usd(b.whish_received)}.` : null));
    }
    const waiting = arr(c.waiting_now).filter((w) => w && typeof w === 'object');
    if (num(c.wrote_day) != null || waiting.length) {
      const wd = num(c.wrote_day), wn = num(c.wrote_night);
      out.push(h('p', { class: 'la-line', id: 'la-care' }, h('b', null, 'Answering: '),
        wd ? `by day, ${int(c.answered_1h_day)} of ${int(wd)} ad leads who wrote got a person within an hour${num(c.median_wait_day_min) != null ? ` (typical wait ${mins(c.median_wait_day_min)})` : ''}.` : `no ad lead wrote by day ${periodWords()}.`,
        wn ? h('span', { title: 'Night is 10 pm to 10 am; nobody is expected to answer then' }, ` ${int(wn)} wrote at night.`) : null,
        waiting.length ? h('span', { class: 'la-waiting' }, ' Waiting now: ', waiting.map((w, i) => [i ? ', ' : '', h('button', { class: 'la-link la-wait', type: 'button', 'data-contact': w.contact || w.phone || '',
          onclick: () => goChat(w.contact || w.phone) }, h('span', { dir: 'auto' }, String(w.name || maskless(w.contact || w.phone)))), h('span', { class: 'la-muted' }, ` ${mins(w.mins)}${w.ad ? ', ' + w.ad : ''}`)]), '.') : null));
    }
    return out.length ? h('section', { class: 'la-lines' }, out) : null;
  }

  // 7. the people behind a number
  function filterTitle() {
    const f = obj(st.ppl.filter);
    let who = 'Everyone who opened a chat';
    if (f.ad_key) { const a = adsAll().find((x) => x.ad_key === f.ad_key); who = a ? adName(a) : String(f.ad_key); }
    else if (f.platform) who = (PLAT[f.platform] || f.platform) + ' ads';
    else if (f.free) { const r = freeAll().find((x) => x.key === f.free); who = String((r && r.label) || FREE[f.free] || f.free); }
    else if (f.only === 'waiting') who = 'Ad leads';
    return who + (ONLY[f.only] ? ', ' + ONLY[f.only] : f.ad_key || f.platform || f.free ? ', everyone who opened a chat' : '');
  }
  let qTimer = null;
  function peopleSection() {
    const P = st.ppl;
    if (!P.open) {
      return h('section', { class: 'la-sec la-ppl-closed', id: 'la-people' },
        h('button', { class: 'la-fold', type: 'button', 'data-k': 'ppl-open', 'aria-expanded': 'false', onclick: () => peopleOpen({}) }, h('span', { class: 'la-fold-i' }, ic('chev')), h('b', null, 'People'),
          h('span', { class: 'la-muted' }, 'Click any Chats, Wrote or New customers number to see who they are.')));
    }
    return h('section', { class: 'la-sec', id: 'la-people' },
      h('div', { class: 'la-ppl-h' },
        h('h3', { class: 'la-h' }, 'People', h('span', { class: 'la-h-n', id: 'laPplTitle', dir: 'auto' }, filterTitle())),
        h('div', { class: 'la-search' }, h('span', { class: 'la-sicon' }, ic('search')), h('input', { type: 'search', class: 'la-in', id: 'laSearch', 'data-k': 'ppl-q', placeholder: 'Name or number', value: P.q, 'aria-label': 'Search these people',
          oninput: (e) => { P.q = e.target.value; clearTimeout(qTimer); qTimer = setTimeout(() => loadPeople(true), 300); } }), h('kbd', { class: 'la-hide-s' }, '/')),
        h('button', { class: 'btn sm', type: 'button', 'data-k': 'ppl-close', onclick: peopleClose }, 'Close list')),
      h('div', { class: 'la-panel la-plist', id: 'laPlist' }));
  }
  function drawPeopleList() {
    const box = root && root.querySelector('#laPlist'); if (!box) return;
    const P = st.ppl, kids = [];
    if (P.error) kids.push(h('p', { class: 'la-err' }, 'The list could not be loaded: ' + P.error + ' ', h('button', { class: 'btn sm', type: 'button', onclick: () => loadPeople(true) }, 'Retry')));
    else if (!P.rows.length) kids.push(P.loading ? h('div', { class: 'la-skel la-sk-in' }, [1, 2, 3].map(() => h('i', { class: 'la-sk-line' }))) : h('p', { class: 'la-muted la-pempty' }, P.q.trim() ? 'Nobody matches that search.' : 'Nobody here in this period.'));
    else {
      kids.push(h('ul', { class: 'la-prows', role: 'listbox', 'aria-label': 'People, newest first' }, P.rows.map((r, i) => personRow(r, i))));
      if (P.rows.length < P.total) kids.push(h('button', { class: 'la-more', type: 'button', disabled: P.loading, onclick: () => loadPeople(false, true) }, P.loading ? 'Loading…' : `Show more (${int(P.total - P.rows.length)} left)`));
    }
    box.replaceChildren(...kids);
    const t = root.querySelector('#laPplTitle');
    if (t) t.textContent = filterTitle() + (!P.loading && !P.error && P.rows.length ? ` · ${plural(P.total, 'person', 'people')}, newest first` : '');
  }
  function personRow(r, i) {
    const sale = r.sale && typeof r.sale === 'object' ? r.sale : null;
    const wrote = r.wrote != null ? !!r.wrote : r.typed != null ? !!r.typed : r.talked != null ? !!r.talked : null;
    const waiting = num(r.waiting_min) != null;
    const what = sale ? h('span', { class: 'la-good' }, `Bought ${sale.items || ''} ${num(sale.usd) != null ? usd(sale.usd) : ''}`.replace(/\s+/g, ' ').trim(), sale.first === false ? h('span', { class: 'la-muted' }, ' · existing customer') : null)
      : waiting ? h('span', { class: 'la-bad' }, `Waiting ${mins(r.waiting_min)} for a person`)
        : r.first_staff ? `${r.first_staff} answered ${num(r.wait_min != null ? r.wait_min : r.staff_wait_min) != null ? ((r.wait_min != null ? r.wait_min : r.staff_wait_min) < 1 ? 'within a minute' : 'after ' + mins(r.wait_min != null ? r.wait_min : r.staff_wait_min)) : ''}`
          : wrote === false ? 'Did not write anything of their own' : wrote ? 'Wrote; no person has answered' : '';
    const src = r.ad || SRC_SHORT[r.src] || (r.src ? String(r.src).replace(/_/g, ' ') : '');
    return h('li', { class: 'la-prow' + (P_cur() === i ? ' cur' : ''), role: 'option', tabindex: '-1', 'aria-selected': String(P_cur() === i), 'data-i': i, 'data-contact': r.contact || '',
      onclick: () => { st.ppl.cur = i; goChat(r.contact); } },
      h('span', { class: 'la-pt' }, when(r.opened_at)),
      h('span', { class: 'la-pwho' }, h('b', { dir: 'auto' }, String(r.name || maskless(r.contact))), r.name ? h('span', { class: 'la-muted la-pnum' }, maskless(r.contact)) : null),
      h('span', { class: 'la-psrc la-muted', dir: 'auto' }, src),
      h('span', { class: 'la-pwhat' }, what));
  }
  const P_cur = () => st.ppl.cur;
  function goChat(contact) {
    if (!contact) return toast('This chat has no number to open', 'error');
    try {
      const b = root && root.querySelector('.la-body'); st.scroll = b ? b.scrollTop : 0;
      close(true);
      if (U && U.openChat) U.openChat(String(contact)); else toast('Could not open the chat', 'error');
    } catch (e) { toast('Could not open the chat', 'error'); }
  }
  function peopleOpen(filter) {
    const P = st.ppl;
    if (st.view !== 'own') { st.view = 'own'; persist(); }   // the people list belongs to our own count
    P.open = true; P.filter = Object.assign({}, obj(filter)); P.q = '';
    draw(); loadPeople(true);
    const n = root && root.querySelector('#la-people'); if (n) n.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  function peopleClose() { const P = st.ppl; P.open = false; P.rows = []; P.total = 0; P.key = ''; P.cur = -1; P.q = ''; P.filter = {}; pplSeq++; draw(); }
  function movePeople(d) {
    const rows = root.querySelectorAll('.la-prow'); if (!rows.length) return;
    st.ppl.cur = Math.max(0, Math.min(rows.length - 1, st.ppl.cur + d));
    rows.forEach((r, i) => { r.classList.toggle('cur', i === st.ppl.cur); r.setAttribute('aria-selected', String(i === st.ppl.cur)); });
    rows[st.ppl.cur].scrollIntoView({ block: 'nearest' });
  }

  // typing Meta spend: in place under the Meta row, never a modal
  function openSpend(adKey) {
    const p = periodDates(st.period);
    if (st.view !== 'own') { st.view = 'own'; persist(); }
    if (!st.spend) st.spend = { ad_key: adKey || '', usd: '', from: p.from, to: p.to, busy: false, error: '' };
    else st.spend.ad_key = adKey || st.spend.ad_key;
    draw();
    const n = root && root.querySelector('[data-k="spend-usd"]');
    if (n) { n.focus(); n.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  }
  function spendBox() {
    const sp = st.spend, metaAds = adsAll().filter((a) => a.platform === 'meta');
    const seen = new Set();
    const rows = arr(D().spend_manual).filter((m) => m && typeof m === 'object' && (m.platform || 'meta') === 'meta' && (m.id == null || (!seen.has(m.id) && seen.add(m.id))));
    const set = (k) => (e) => { sp[k] = e.target.value; sp.error = ''; };
    return h('form', { class: 'la-spend', onsubmit: (e) => { e.preventDefault(); saveSpend(); } },
      h('div', { class: 'la-spend-line' },
        h('label', null, 'I spent $', h('input', { type: 'text', inputmode: 'decimal', class: 'la-in la-usd', value: sp.usd, 'data-k': 'spend-usd', 'aria-label': 'Amount in dollars', placeholder: '0', oninput: set('usd'), autocomplete: 'off' })),
        h('label', null, 'on ', h('select', { class: 'la-in la-sel', 'data-k': 'spend-ad', onchange: set('ad_key') },
          h('option', { value: '', selected: !sp.ad_key }, 'All Meta ads'),
          metaAds.map((a) => h('option', { value: a.ad_key, selected: sp.ad_key === a.ad_key }, adName(a))))),
        h('label', null, 'from ', h('input', { type: 'date', class: 'la-in', value: sp.from, 'data-k': 'spend-from', onchange: set('from') })),
        h('label', null, 'to ', h('input', { type: 'date', class: 'la-in', value: sp.to, 'data-k': 'spend-to', onchange: set('to') })),
        h('button', { class: 'btn sm primary', type: 'submit', disabled: sp.busy, 'data-k': 'spend-save' }, sp.busy ? 'Saving…' : 'Save'),
        h('button', { class: 'btn sm', type: 'button', 'data-k': 'spend-cancel', onclick: () => { st.spend = null; draw(); } }, 'Cancel')),
      sp.error ? h('p', { class: 'la-err', role: 'alert' }, sp.error) : h('p', { class: 'la-muted la-spend-hint' }, 'Type the amount from Meta Ads Manager for these days. Each amount is kept until you remove it.'),
      rows.length ? h('ul', { class: 'la-typed' }, rows.map((m) => h('li', null,
        h('span', null, h('b', null, usd(m.usd)), ` on ${m.ad_key ? adName(metaAds.find((a) => a.ad_key === m.ad_key) || { name: m.ad_key }) : 'all Meta ads'}, ${range(m.from, m.to)}`,
          (m.by || m.actor) ? h('span', { class: 'la-muted' }, ` · typed by ${m.by || m.actor}`) : null),
        m.id != null ? h('button', { class: 'la-link', type: 'button', onclick: () => removeSpend(m.id) }, 'Remove') : null))) : null);
  }
  async function saveSpend() {
    const sp = st.spend; if (!sp || sp.busy) return;
    const v = Number(String(sp.usd).replace(/[$,\s]/g, ''));
    if (!String(sp.usd).trim() || !isFinite(v) || v <= 0 || v > 100000) { sp.error = 'Type the amount in dollars, for example 40 or 12.50.'; draw(); return; }
    if (!sp.from || !sp.to || sp.from > sp.to) { sp.error = 'The first day must be on or before the last day.'; draw(); return; }
    sp.busy = true; sp.error = ''; draw();
    try {
      await call('spend_set', { platform: 'meta', ad_key: sp.ad_key || null, from: sp.from, to: sp.to, usd: Math.round(v * 100) / 100 });
      st.spend = null; toast(`Saved: ${usd(v)} on Meta for ${range(sp.from, sp.to)}`);
      st.sig = ''; load(true);
    } catch (e) {
      sp.busy = false; sp.error = 'Not saved: ' + ((e && e.message) || 'network error') + '. What you typed is still here; try again.'; draw();
    }
  }
  async function removeSpend(id) {
    try { await call('spend_delete', { id }); toast('Removed'); st.sig = ''; load(true); }
    catch (e) { if (st.spend) { st.spend.error = 'Not removed: ' + ((e && e.message) || 'network error'); draw(); } else toast('Not removed: ' + ((e && e.message) || ''), 'error'); }
  }

  // 8. how to read this
  function helpSection() {
    const notes = arr(D().notes).filter((n) => n && n.text).slice(0, 6);
    return h('details', { class: 'la-help', id: 'la-help', open: st.help, ontoggle: (e) => { st.help = e.target.open; } },
      h('summary', { class: 'la-fold' }, h('span', { class: 'la-fold-i' }, ic('chev')), h('b', null, 'How to read this')),
      h('dl', { class: 'la-facts' },
        h('dt', null, 'Chats'), h('dd', null, 'People who opened a chat with us in these days and came from that ad or source. People, not messages. A number with ~ is estimated by timing, because that ad opens an empty chat we cannot tag.'),
        h('dt', null, 'Wrote'), h('dd', null, 'Of those, the people who typed something of their own. The ready-made text of an ad or page, a bare “hi”, “ok” or “thanks” does not count.'),
        h('dt', null, 'New customers'), h('dd', null, 'People who paid on a day in this period, had never bought from us, and came from that ad in the 30 days before paying. “+3 existing” are buyers who had bought before.'),
        h('dt', null, 'Money back'), h('dd', null, 'The list price of those sales, new and existing customers together. The same sale typed twice within an hour and odd plan lengths are left out.'),
        h('dt', null, 'Cost per new customer'), h('dd', null, 'What was spent divided by the new customers. Back per $1 is money back for every dollar spent: above $1.00 the ad paid for itself.')),
      notes.length ? h('ul', { class: 'la-notes' }, notes.map((n) => h('li', null, String(n.text)))) : null);
  }
  function footer() {
    const f = obj(D().fresh), sp = obj(f.spend_read_at);
    const bits = [f.refreshed_at ? 'Chats counted at ' + when(f.refreshed_at) : null, sp.tiktok ? 'TikTok spend read at ' + when(sp.tiktok) : null, sp.google ? 'Google at ' + when(sp.google) : null,
      sp.meta ? 'Meta at ' + when(sp.meta) : null].filter(Boolean);
    if (st.view === 'tiktok') {
      const at = rep() && rep().read_at;
      return h('footer', { class: 'la-foot la-muted' }, at ? 'TikTok’s figures read at ' + when(at) + '. ' : null, h('span', { class: 'la-hide-s' }, 'Keys: 1–4 period, T TikTok’s report, O our own count, R refresh, Esc back.'));
    }
    return h('footer', { class: 'la-foot la-muted' }, bits.length ? bits.join(', ') + '. ' : null, h('span', { class: 'la-hide-s' }, 'Keys: 1–4 period, T TikTok’s report, O our own count, R refresh, / search people, J/K move in the list, Enter opens the chat, Esc back.'));
  }

  // ---------- navigation inside the page
  function setView(v) {
    if (st.view === v || !VIEWS.some((x) => x[0] === v)) return;
    st.view = v; persist(); st.scroll = 0; st.spend = null;
    draw();
    const b = root && root.querySelector('.la-body'); if (b) b.scrollTop = 0;
  }
  function setPeriod(k) {
    if (st.period === k) return;
    st.period = k; persist(); st.data = null; st.sig = ''; st.stale = ''; st.error = ''; st.spend = null; st.ppl.key = '';
    draw(); load(true);
    if (st.ppl.open) loadPeople(true);
  }
  function onKey(e) {
    if (!root) return;
    e.stopPropagation();   // desk shortcuts (V resolves a chat!) never fire behind this screen
    const t = e.target, typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    if (e.key === 'Escape') {
      e.preventDefault();
      if (typing) { t.blur(); return; }   // Esc first leaves the input
      if (st.spend) { st.spend = null; draw(); return; }
      close(false); return;
    }
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    const p = PERIODS.find((x) => x[2] === k);
    if (p) { e.preventDefault(); setPeriod(p[0]); return; }
    if (k === 'r' || k === 'R') { e.preventDefault(); st.sig = ''; load(true); return; }
    if (k === 't' || k === 'T') { e.preventDefault(); setView('tiktok'); return; }
    if (k === 'o' || k === 'O') { e.preventDefault(); setView('own'); return; }
    if (k === '/') { e.preventDefault(); if (!st.ppl.open) peopleOpen({}); const n = root.querySelector('#laSearch'); if (n) n.focus(); return; }
    if ((k === 'j' || k === 'J' || k === 'k' || k === 'K') && st.ppl.open && st.view === 'own') { e.preventDefault(); movePeople(k.toLowerCase() === 'j' ? 1 : -1); return; }
    if (k === 'Enter' && st.ppl.cur >= 0 && st.ppl.open && st.view === 'own' && !(t && t.closest && t.closest('button, a, summary'))) {
      const r = st.ppl.rows[st.ppl.cur]; if (r) { e.preventDefault(); goChat(r.contact); }
    }
  }

  // ---------- open / close
  function open(helpers) {
    try {
      U = helpers || U || {};
      if (root) return;
      if (!U.me || U.me.role !== 'admin') return;
      root = h('div', { class: 'team-screen la-screen', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Leads & ads' });
      root.addEventListener('mouseover', tipOn); root.addEventListener('focusin', tipOn);
      root.addEventListener('mouseleave', () => { if (tipEl) tipEl.hidden = true; });
      document.body.append(root);
      document.addEventListener('keydown', onKey, true);
      draw();
      const b = root.querySelector('.la-body'); if (b && st.scroll) b.scrollTop = st.scroll;
      load(false);
      if (st.ppl.open) loadPeople(false);
      timer = setInterval(() => { if (root && !document.hidden) load(false); }, POLL_MS);
    } catch (e) {
      try { console.warn('leads: open failed', e); } catch (x) { /* ignore */ }
      try { close(false); } catch (x) { /* ignore */ }
      toast('Leads & ads could not open; reload the page', 'error');
    }
  }
  function close(keep) {
    if (!root) return;
    try { const b = root.querySelector('.la-body'); if (b && keep) st.scroll = b.scrollTop; } catch (e) { /* ignore */ }
    if (!keep) st.scroll = 0;
    clearInterval(timer); timer = null; clearTimeout(qTimer);
    document.removeEventListener('keydown', onKey, true);
    root.remove(); root = null; tipEl = null; st.loading = false; loadSeq++; pplSeq++;
  }
  window.DeskLeads = { open, close: () => close(false), isOpen: () => !!root };
})();
