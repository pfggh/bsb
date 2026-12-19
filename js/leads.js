// js/leads.js — Leads & ads (admins only). Opened from the sidebar; data from the leads_ads edge function.
// One scrolling screen: the answer line, what is worth a look, channels, ads, then closed sections that already say
// their takeaway. Every count opens the people behind it; a person opens the chat in the desk.
(function () {
  'use strict';
  const C = window.DESK || {}, POLL_MS = 120000, TZ = 'Asia/Beirut', LS = 'la_state_v1';
  let U = null, root = null, timer = null, tipEl = null;
  const PERIODS = [['today', 'Today', '1'], ['yesterday', 'Yesterday', '2'], ['7d', '7 days', '3'], ['30d', '30 days', '4']];
  const SRC = {
    tiktok_ad: 'TikTok ads', meta_ad: 'Meta ads', google_ad: 'Google ads', page_other: 'Our pages, no ad tag',
    instagram_dm: 'Instagram messages', tiktok_dm: 'TikTok messages', whatsapp: 'New on WhatsApp, no ad', returning: 'Customers coming back',
  };
  const SRC_SHORT = { tiktok_ad: 'TikTok ad', meta_ad: 'Meta ad', google_ad: 'Google ad', page_other: 'Our page', instagram_dm: 'Instagram', tiktok_dm: 'TikTok message', whatsapp: 'WhatsApp', returning: 'Came back' };
  const AD_SRC = ['tiktok_ad', 'meta_ad', 'google_ad'];
  const PLAT = { tiktok: 'TikTok', meta: 'Meta', google: 'Google' };
  const STATUS = { bought: 'Bought', waiting: 'Waiting', unanswered: 'No answer', talking: 'Talking', silent_price: 'Quiet after the price', silent: 'Quiet' };
  const STATUS_SHOW = Object.assign({ ignored: 'No person answered' }, STATUS);   // old servers still send 'ignored'
  const STATUS_TONE = { bought: 'good', waiting: 'bad', unanswered: 'bad' };
  const VERDICT = { keep: 'Keep', watch: 'Watch', stop: 'Stop', early: 'Too early', off: 'Off', rejected: 'Rejected' };
  const SVC = { gpt: 'ChatGPT', anghami: 'Anghami', spotify: 'Spotify', netflix: 'Netflix', netflix_full: 'Netflix full', shahid: 'Shahid', shahid_full: 'Shahid full', gemini: 'Gemini', capcut: 'CapCut', canva: 'Canva', adobe: 'Adobe' };
  const DOW = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const DOW_LONG = ['', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'];
  const SECTIONS = { actions: true, channels: true, ads: true, drop: false, handling: false, when: false, people: true, help: false };

  const saved = (() => { try { return JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { return {}; } })();
  const st = {
    period: PERIODS.some((p) => p[0] === saved.period) ? saved.period : '7d',
    open: Object.assign({}, SECTIONS, saved.open || {}),
    data: null, sig: '', error: '', stale: '', loading: false, loadedAt: 0,
    openChannel: null, openAd: null, showOff: false,
    spend: null,            // {ad_key, usd, from, to, busy, error, where}
    ppl: { filter: { src: [], status: '', ad_key: '', q: '' }, rows: [], total: 0, loading: false, error: '', sig: '', cur: -1, key: '' },
    scroll: 0,
  };
  function persist() { try { localStorage.setItem(LS, JSON.stringify({ period: st.period, open: st.open })); } catch (e) { /* private mode */ } }

  // ---------- tiny DOM helpers (own copy: flattens any depth, skips null/false)
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.assign(e.dataset, v);
      else if (k === 'value') e.value = v;
      else if (k === 'disabled' || k === 'checked' || k === 'selected') e[k] = !!v;
      else e.setAttribute(k, v === true ? '' : String(v));
    }
    for (const kid of kids.flat(Infinity)) { if (kid == null || kid === false) continue; e.append(kid instanceof Node ? kid : document.createTextNode(String(kid))); }
    return e;
  }
  const NS = 'http://www.w3.org/2000/svg';
  function s(tag, attrs, ...kids) {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null && v !== false) e.setAttribute(k, String(v));
    for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) e.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    return e;
  }
  const ic = (n, c) => { try { return U && U.icon ? U.icon(n, c || 'sm') : null; } catch (e) { return null; } };

  // ---------- numbers and words
  const num = (x) => (typeof x === 'number' && isFinite(x) ? x : null);
  const arr = (x) => (Array.isArray(x) ? x : []);
  const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
  const nf = new Intl.NumberFormat('en-US');
  function int(x) { x = num(x); return x == null ? '–' : nf.format(Math.round(x)); }
  function usd(x) {   // whole above $100, else two decimals
    x = num(x); if (x == null) return '–';
    if (x === 0) return '$0';
    if (Math.abs(x) >= 100) return '$' + nf.format(Math.round(x));
    return '$' + (Math.round(x * 100) / 100).toFixed(Math.abs(x * 100 - Math.round(x) * 100) < 0.5 ? 0 : 2);
  }
  function cost(x) { x = num(x); if (x == null) return '–'; return x >= 20 ? '$' + nf.format(Math.round(x)) : '$' + x.toFixed(2); }
  function per(a, b) { a = num(a); b = num(b); return a == null || !b ? null : a / b; }
  function rate(n, base) {   // a share only when the base is big enough, else the raw "2 of 7"
    n = num(n); base = num(base);
    if (n == null || base == null) return '–';
    if (base < 10) return `${int(n)} of ${int(base)}`;
    const p = (n / base) * 100;
    return (p > 0 && p < 1 ? '<1' : Math.round(p)) + '%';
  }
  function mins(m) {
    m = num(m); if (m == null) return '–';
    if (m < 1) return 'under a minute';
    if (m < 60) return Math.round(m) + ' min';
    const hh = Math.floor(m / 60), mm = Math.round(m % 60);
    if (hh >= 24) { const d = Math.round(m / 1440); return d + (d === 1 ? ' day' : ' days'); }
    return hh + ' h' + (mm && hh < 10 ? ' ' + mm + ' min' : '');
  }
  const afterMins = (m) => (num(m) != null && num(m) < 1 ? 'within a minute' : 'after ' + mins(m));
  const fTime = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hourCycle: 'h12' });
  const fDay = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'short' });
  const fWeekday = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short' });
  const fKey = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  function clock(iso) { const d = iso ? new Date(iso) : null; return d && !isNaN(d) ? fTime.format(d).replace(/\s?([ap])m/i, ' $1m').toLowerCase() : '–'; }
  function dayOf(key) { return key ? new Date(key + 'T12:00:00Z') : null; }
  function dayName(key) { const d = dayOf(key); return d && !isNaN(d) ? fDay.format(d) : '–'; }
  function range(a, b) {   // "13–19 Dec", "30 Nov – 6 Dec", "19 Dec"
    if (!a || !b) return '';
    if (a === b) return dayName(a);
    const A = dayName(a).split(' '), B = dayName(b).split(' ');
    return A[1] === B[1] ? `${A[0]}–${B[0]} ${B[1]}` : `${dayName(a)} – ${dayName(b)}`;
  }
  function when(iso) {   // "2:05 pm" today, "Yesterday 9:10 pm", "16 Dec 4:00 pm"
    const d = iso ? new Date(iso) : null; if (!d || isNaN(d)) return '–';
    const today = fKey.format(new Date(nowMs())), k = fKey.format(d);
    const y = fKey.format(new Date(nowMs() - 86400000));
    return (k === today ? '' : k === y ? 'Yesterday ' : fDay.format(d) + ' ') + clock(iso);
  }
  function hourName(hh) { hh = ((hh % 24) + 24) % 24; return (hh % 12 || 12) + (hh < 12 ? ' am' : ' pm'); }
  function nowMs() { try { return U && U.now ? U.now() : Date.now(); } catch (e) { return Date.now(); } }
  function plural(n, one, many) { return `${int(n)} ${num(n) === 1 ? one : many || one + 's'}`; }

  function periodDates(p) {
    const t = fKey.format(new Date(nowMs()));
    const add = (k, n) => { const d = new Date(k + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    if (p === 'today') return { from: t, to: t };
    if (p === 'yesterday') { const y = add(t, -1); return { from: y, to: y }; }
    if (p === '30d') return { from: add(t, -29), to: t };
    return { from: add(t, -6), to: t };
  }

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

  async function load(manual) {
    if (!root || (st.loading && !manual)) return;
    const seq = ++loadSeq;
    st.loading = true; root.classList.add('busy');
    const want = st.period;
    try {
      const d = await call('report', periodDates(want));
      if (want !== st.period || seq !== loadSeq) return;
      if (!d || typeof d !== 'object') throw new Error('The answer was empty');
      st.error = ''; st.stale = ''; st.loadedAt = nowMs();
      const sig = JSON.stringify(d);
      if (sig !== st.sig || manual) { st.sig = sig; st.data = d; }
    } catch (e) {
      if (seq !== loadSeq) return;
      if (st.data) st.stale = 'Could not refresh: ' + ((e && e.message) || 'network error') + '. Showing the numbers from ' + clock(new Date(st.loadedAt).toISOString()) + '.';
      else st.error = (e && e.message) || 'Could not load';
    } finally {
      if (seq === loadSeq) { st.loading = false; if (root) root.classList.remove('busy'); draw(); }
    }
    if (seq === loadSeq && st.open.people && st.data) loadPeople(false);
  }

  function pplFilterBody() {
    const f = st.ppl.filter, out = {};
    if (f.src.length) out.src = f.src.slice();
    if (f.status) out.status = f.status;
    if (f.ad_key) out.ad_key = f.ad_key;
    if (f.q.trim()) out.q = f.q.trim();
    return out;
  }
  let pplSeq = 0, loadSeq = 0;
  async function loadPeople(reset, more) {
    if (!root) return;
    const key = st.period + JSON.stringify(pplFilterBody());
    if (reset || key !== st.ppl.key) { st.ppl.rows = []; st.ppl.total = 0; st.ppl.cur = -1; st.ppl.sig = ''; }
    st.ppl.key = key;
    const seq = ++pplSeq;
    st.ppl.loading = true; drawPeopleList();
    try {
      const offset = more ? st.ppl.rows.length : 0, limit = more ? 100 : Math.max(100, st.ppl.rows.length);
      const d = await call('people', Object.assign(periodDates(st.period), { filter: pplFilterBody(), limit, offset }));
      if (seq !== pplSeq) return;
      const rows = arr(d && d.rows);
      st.ppl.rows = more ? st.ppl.rows.concat(rows) : rows;
      st.ppl.total = num(d && d.total) == null ? st.ppl.rows.length : d.total;
      st.ppl.error = '';
    } catch (e) {
      if (seq !== pplSeq) return;
      st.ppl.error = (e && e.message) || 'Could not load';
    } finally {
      if (seq === pplSeq) { st.ppl.loading = false; drawPeopleList(); }
    }
  }

  // ---------- derived numbers
  const D = () => obj(st.data);
  const chans = () => arr(D().channels).filter((c) => c && typeof c === 'object' && c.key);
  const chan = (k) => chans().find((c) => c.key === k) || null;
  const adsAll = () => arr(D().ads).filter((a) => a && typeof a === 'object');
  function paidCost(which) {   // cost per buyer and $ back over the paid channels whose spend is known
    let sp = 0, b = 0, rev = 0, any = false; const missing = [];
    for (const c of chans()) {
      if (!c.paid) continue;
      const x = obj(c[which]);
      if (x.spend_known !== false && num(x.spend) != null) { sp += x.spend; b += num(x.buyers) || 0; rev += num(x.revenue) || 0; any = true; }
      else if ((num(x.leads) || 0) > 0) missing.push(c.key);
    }
    return { spend: any ? sp : null, buyers: b, revenue: rev, cost: any && b && sp > 0 ? sp / b : null, back: any && sp > 0 ? rev / sp : null, missing };
  }
  function change(cur, prev, baseCur, basePrev, goodUp) {   // only when both bases are big enough
    cur = num(cur); prev = num(prev);
    if (obj(D().period).compare === false) return null;   // nothing recorded before: no "vs before"
    if (cur == null || prev == null || !prev) return null;
    if ((num(baseCur) ?? cur) < 10 || (num(basePrev) ?? prev) < 10) return null;
    const p = ((cur - prev) / Math.abs(prev)) * 100;
    if (Math.abs(p) < 1) return { txt: 'same as before', tone: '' };
    const up = p > 0;
    const tone = goodUp == null ? '' : (up === goodUp ? 'good' : 'bad');
    return { txt: `${up ? '▲' : '▼'} ${Math.abs(p) >= 999 ? '999+' : Math.round(Math.abs(p))}%`, tone, title: `before: ${prev}` };
  }
  const partial = () => !!obj(D().period).partial;

  // ---------- tooltips (same idea as team.js: data-tip on any element)
  function tipOn(e) {
    const t = e.target && e.target.closest && e.target.closest('[data-tip]');
    if (!t || !root || !root.contains(t)) { if (tipEl) tipEl.hidden = true; return; }
    if (!tipEl) { tipEl = h('div', { class: 'tm-tip la-tip', role: 'tooltip' }); root.append(tipEl); }
    tipEl.hidden = false; tipEl.replaceChildren(...String(t.dataset.tip).split('\n').map((l, i) => (i ? h('div', null, l) : h('b', null, l))));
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
        h('p', { class: 'la-err' }, 'This page could not be drawn. ', h('button', { class: 'btn sm', onclick: () => { st.sig = ''; load(true); } }, 'Try again')))));
    }
  }
  function drawInner() {
    const old = root.querySelector('.la-body');
    const scroll = old ? old.scrollTop : st.scroll;
    const act = document.activeElement, focusKey = act && root.contains(act) ? act.dataset.k : null;
    const sel = focusKey && act && 'selectionStart' in act ? [act.selectionStart, act.selectionEnd] : null;
    const body = h('div', { class: 'tm-body la-body' }, h('div', { class: 'la-wrap' }, content()));
    root.replaceChildren(head(), body);
    if (tipEl) { tipEl = null; }
    drawPeopleList();
    body.scrollTop = scroll;
    if (focusKey) {
      const n = root.querySelector(`[data-k="${CSS.escape(focusKey)}"]`);
      if (n) { n.focus({ preventScroll: true }); if (sel && 'setSelectionRange' in n) { try { n.setSelectionRange(sel[0], sel[1]); } catch (e) { /* date inputs */ } } }
    }
  }

  function head() {
    const d = D(), p = obj(d.period);
    const updated = st.loadedAt ? 'updated ' + clock(new Date(st.loadedAt).toISOString()) : '';
    return h('header', { class: 'tm-head la-head' },
      h('div', { class: 'la-head-1' },
        h('button', { class: 'btn sm', type: 'button', onclick: close, 'aria-label': 'Back to chats' }, ic('back'), h('span', { class: 'la-hide-s' }, 'Back to chats'), h('kbd', { class: 'la-hide-s' }, 'Esc')),
        h('h2', null, 'Leads & ads'),
        h('div', { class: 'la-periods', role: 'group', 'aria-label': 'Period' },
          PERIODS.map(([k, l, key]) => h('button', { class: 'tm-tab' + (st.period === k ? ' on' : ''), type: 'button', 'aria-pressed': String(st.period === k),
            title: `Key ${key}`, onclick: () => setPeriod(k) }, l))),
        h('button', { class: 'icon-btn la-refresh', type: 'button', title: 'Refresh (R)', 'aria-label': 'Refresh', onclick: () => { st.sig = ''; load(true); } }, ic('refresh', ''))),
      h('div', { class: 'la-head-2' },
        p.from ? h('span', null, range(p.from, p.to), p.compare === false ? h('span', { class: 'la-muted' }, ' · nothing earlier to compare with') : p.prev_from ? h('span', { class: 'la-muted' }, `, compared with ${range(p.prev_from, p.prev_to)}`) : null) : null,
        updated ? h('span', { class: 'la-muted la-upd' }, updated) : null,
        st.stale ? h('span', { class: 'la-stale', role: 'status' }, 'Could not refresh', h('span', { class: 'la-hide-s' }, ' · showing ' + clock(new Date(st.loadedAt).toISOString()))) : null));
  }

  function content() {
    if (st.error && !st.data) {
      return h('div', { class: 'la-state' },
        h('p', { class: 'la-state-t' }, 'The numbers could not be loaded.'),
        h('p', { class: 'la-muted' }, st.error),
        h('button', { class: 'btn', type: 'button', onclick: () => { st.error = ''; draw(); load(true); } }, 'Try again'));
    }
    if (!st.data) return skeleton();
    return [answer(), actions(), channels(), adsSection(), dropSection(), handlingSection(), whenSection(), peopleSection(), helpSection(), footer()];
  }
  function skeleton() {
    return h('div', { class: 'la-skel', 'aria-busy': 'true', 'aria-label': 'Loading' },
      h('div', { class: 'la-sk-row' }, [1, 2, 3, 4, 5, 6].map(() => h('div', { class: 'la-sk-fig' }, h('i', { class: 'w40' }), h('i', { class: 'big' }), h('i', { class: 'w60' })))),
      h('i', { class: 'la-sk-line w70' }), h('i', { class: 'la-sk-strip' }),
      [1, 2, 3, 4].map(() => h('i', { class: 'la-sk-line' })));
  }

  // 1. the answer line
  function answer() {
    const t = obj(D().totals), cur = obj(t.cur), prev = obj(t.prev), all = obj(obj(t.all).cur);
    const pc = paidCost('cur'), pp = paidCost('prev');
    const metaMissing = pc.missing.includes('meta_ad');
    const sofar = partial() ? h('span', { class: 'la-sofar' }, 'so far') : null;
    const fig = (label, value, opts = {}) => h(opts.onclick ? 'button' : 'div', { class: 'la-fig' + (opts.cls ? ' ' + opts.cls : ''), type: opts.onclick ? 'button' : null, onclick: opts.onclick, title: opts.title, 'data-k': opts.k },
      h('span', { class: 'la-fig-l' }, label),
      h('span', { class: 'la-fig-v' }, value, opts.add ? h('span', { class: 'la-fig-add' }, opts.add) : null),
      h('span', { class: 'la-fig-s' + (opts.ch && opts.ch.tone ? ' ' + opts.ch.tone : '') }, opts.sub != null ? opts.sub : opts.ch ? [opts.ch.txt, h('span', { class: 'la-muted' }, ' vs before')] : h('span', { class: 'la-muted' }, '\u00a0')));
    const knownSpend = num(pc.spend);
    const spendVal = knownSpend == null ? (metaMissing ? 'not typed' : '–') : usd(knownSpend);
    const costOnly = pc.missing.length ? (pc.cost == null ? null : (chan('tiktok_ad') && !pc.missing.includes('tiktok_ad') ? 'TikTok' : '') ) : '';
    const onlyTxt = pc.missing.length ? 'without ' + pc.missing.map((k) => PLAT[k.replace('_ad', '')] || k).join(', ') : null;
    void costOnly;
    const figs = [
      fig('Spent on ads', spendVal, {
        add: metaMissing && knownSpend != null ? ' + Meta' : null,
        sub: metaMissing ? h('button', { class: 'la-link', type: 'button', onclick: () => openSpend(null), 'data-k': 'ans-meta' }, 'Type Meta spend') : null,
        ch: metaMissing ? null : change(knownSpend, pp.spend, 10, 10, null) }),
      fig('Leads from ads', int(cur.leads), { ch: change(cur.leads, prev.leads, cur.leads, prev.leads, true), onclick: () => peopleFilter({ src: AD_SRC.slice() }), title: 'See these people', k: 'ans-leads' }),
      fig('Buyers from ads', [int(cur.buyers), sofar], { ch: change(cur.buyers, prev.buyers, cur.buyers, prev.buyers, true), onclick: () => peopleFilter({ src: AD_SRC.slice(), status: 'bought' }), title: 'See the buyers', k: 'ans-buyers' }),
      fig('Money in from them', usd(cur.revenue), { ch: change(cur.revenue, prev.revenue, cur.buyers, prev.buyers, true) }),
      fig('A buyer cost', pc.cost == null ? '–' : cost(pc.cost), {
        title: pc.cost == null ? (pc.buyers ? 'No spend known' : 'No buyer from ads with known spend yet') : null,
        sub: onlyTxt && pc.cost != null ? h('span', { class: 'la-muted' }, onlyTxt) : null,
        ch: onlyTxt ? null : change(pc.cost, pp.cost, pc.buyers, pp.buyers, false) }),
      fig('Each $1 brought back', pc.back == null ? '–' : usd(pc.back), {
        cls: pc.back == null || pc.back >= 1 ? '' : 'down',   // under $1 back = losing money; above is not yet profit
        sub: onlyTxt && pc.back != null ? h('span', { class: 'la-muted' }, onlyTxt) : null,
        ch: onlyTxt ? null : change(pc.back, pp.back, pc.buyers, pp.buyers, true) }),
    ];
    const allTxt = num(all.sales) != null
      ? `All together you sold ${plural(all.sales, 'plan')} for ${usd(all.sales_revenue)} ${periodWord()}. ${plural(cur.buyers, 'buyer')} came from ads.`
      : num(all.buyers) != null ? `All together: ${plural(all.buyers, 'buyer')} and ${usd(all.revenue)} ${periodWord()}. Ads brought ${int(cur.buyers)} of them.` : null;
    return h('section', { class: 'la-answer', 'aria-label': 'The answer' },
      h('div', { class: 'la-figs' }, figs),
      allTxt ? h('p', { class: 'la-all' }, allTxt) : null,
      dailyStrip());
  }
  function periodWord() { return { today: 'today', yesterday: 'yesterday', '7d': 'these 7 days', '30d': 'these 30 days' }[st.period] || 'in this period'; }

  // the day-by-day strip: spend bars stacked by platform, buyers from ads written under each day
  function dailyStrip() {
    const p = obj(D().period), days = arr(D().daily).filter((x) => x && x.day);
    if (days.length < 4) return null;   // Today / Yesterday: two bars say nothing the figures above do not
    const plats = ['tiktok', 'meta', 'google'];
    const has = {}; let max = 0, anyNull = false;
    for (const d of days) {
      let tot = 0; const sp = obj(d.spend);
      for (const k of plats) { const v = num(sp[k]); if (v) { has[k] = true; tot += v; } if (k === 'meta' && sp[k] == null && (num(obj(d.leads).meta_ad) || 0) > 0) anyNull = true; }
      max = Math.max(max, tot);
    }
    const W = 1000, H = 64, n = days.length, gap = n > 30 ? 2 : 4, bw = (W - gap * (n - 1)) / n;
    const svg = s('svg', { class: 'la-strip', viewBox: `0 0 ${W} ${H + 2}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': 'Ad spend per day' });
    const nums = h('div', { class: 'la-strip-n', style: `grid-template-columns:repeat(${n},1fr)` });
    const labs = h('div', { class: 'la-strip-d', style: `grid-template-columns:repeat(${n},1fr)` });
    const step = n > 20 ? 7 : n > 10 ? 2 : 1;
    days.forEach((d, i) => {
      const x = i * (bw + gap), sp = obj(d.spend), cur = p.from ? d.day >= p.from : true;
      const g = s('g', { class: 'la-day' + (cur ? '' : ' prev') });
      let y = H; const parts = [];
      for (const k of plats) {
        const v = num(sp[k]) || 0; if (!v || !max) continue;
        const hh = Math.max(1.5, (v / max) * (H - 4));
        y -= hh; parts.push([k, y, hh]); y -= 1.5;
      }
      parts.forEach(([k, yy, hh], j) => {
        const top = j === parts.length - 1, r = Math.min(4, bw / 2, hh);
        g.append(s('path', { class: 'la-sp ' + k, d: top
          ? `M${x},${yy + hh}V${yy + r}Q${x},${yy} ${x + r},${yy}H${x + bw - r}Q${x + bw},${yy} ${x + bw},${yy + r}V${yy + hh}Z`
          : `M${x},${yy + hh}V${yy}H${x + bw}V${yy + hh}Z` }));
      });
      const b = obj(d.buyers), ab = AD_SRC.reduce((a, k) => a + (num(b[k]) || 0), 0);
      const ld = obj(d.leads), al = AD_SRC.reduce((a, k) => a + (num(ld[k]) || 0), 0);
      const tot = plats.reduce((a, k) => a + (num(sp[k]) || 0), 0);
      const isToday = d.day === p.today;
      const tip = [`${fWeekday.format(dayOf(d.day))} ${dayName(d.day)}${isToday ? ' (so far)' : ''}${cur ? '' : ' · period before'}`,
        `Spent ${usd(tot)}${sp.meta == null && (num(ld.meta_ad) || 0) ? ' + Meta (not typed)' : ''}`,
        plats.filter((k) => num(sp[k])).map((k) => `${PLAT[k]} ${usd(sp[k])}`).join(' · ') || null,
        `${plural(al, 'lead')} from ads, ${plural(ab, 'buyer')}`].filter(Boolean).join('\n');
      g.append(s('rect', { class: 'la-hit', x, y: 0, width: bw, height: H, 'data-tip': tip }));
      if (isToday) g.append(s('rect', { class: 'la-today', x, y: H, width: bw, height: 2 }));
      svg.append(g);
      nums.append(h('span', { class: (cur ? '' : 'prev ') + (ab ? 'on' : 'zero'), 'data-tip': tip }, ab ? String(ab) : '·'));
      labs.append(h('span', { class: isToday ? 'today' : '' }, isToday ? 'today' : i % step === 0 || i === n - 1 ? (n > 10 ? dayName(d.day).split(' ')[0] : dayName(d.day)) : ''));
    });
    svg.append(s('line', { class: 'la-base', x1: 0, x2: W, y1: H + 0.5, y2: H + 0.5 }));
    const legend = h('div', { class: 'la-legend' },
      plats.filter((k) => has[k]).map((k) => h('span', null, h('i', { class: 'la-sw ' + k }), PLAT[k])),
      anyNull ? h('span', { class: 'la-muted' }, 'Meta: not typed') : null,
      h('span', { class: 'la-legend-r' }, h('b', null, '3'), ' = buyers from ads that day'));
    return h('div', { class: 'la-daily' },
      h('div', { class: 'la-daily-h' }, h('span', null, 'Ad spend per day', p.prev_from ? h('span', { class: 'la-muted' }, ' · faded = the period before') : null), legend),
      svg, nums, labs);
  }

  // section frame: header is a button that says the takeaway; open state remembered
  function section(id, title, takeaway, body, opts = {}) {
    const open = !!st.open[id];
    return h('section', { class: 'la-sec' + (open ? ' open' : ''), id: 'la-' + id, 'data-sec': id },
      h('button', { class: 'la-sec-h', type: 'button', 'aria-expanded': String(open), 'data-k': 'sec-' + id, onclick: () => toggleSec(id) },
        h('span', { class: 'la-sec-t' }, h('h3', null, title), takeaway ? h('span', { class: 'la-sec-s' + (opts.tone ? ' ' + opts.tone : '') }, takeaway) : null),
        opts.right || null,
        h('span', { class: 'tm-chev' + (open ? ' up' : '') }, ic('chev'))),
      open ? h('div', { class: 'la-sec-b' }, typeof body === 'function' ? body() : body) : null);
  }
  function toggleSec(id, force) {
    st.open[id] = force == null ? !st.open[id] : !!force; persist();
    if (id === 'people' && st.open.people) loadPeople(false);
    draw();
  }

  // 2. worth a look
  function actions() {
    const list = arr(D().actions).filter((a) => a && a.text).slice(0, 5);
    if (!list.length) return h('section', { class: 'la-acts quiet', id: 'la-actions' }, h('p', { class: 'la-muted' }, 'Nothing needs you right now.'));
    return h('section', { class: 'la-acts', id: 'la-actions', 'aria-label': 'Worth a look' },
      h('h3', { class: 'la-h3' }, 'Worth a look'),
      h('ul', null, list.map((a, i) => {
        const tone = ['bad', 'warn', 'good', 'info'].includes(a.tone) ? a.tone : 'info';
        const target = actTarget(a.open);
        return h('li', { class: 'la-act ' + tone },
          h(target ? 'button' : 'div', { class: 'la-act-b', type: target ? 'button' : null, 'data-k': 'act-' + i, onclick: target || null },
            h('i', { class: 'la-dot ' + tone, 'aria-hidden': 'true' }),
            h('span', { class: 'la-act-t' }, String(a.text)),
            target ? h('span', { class: 'la-act-go', 'aria-hidden': 'true' }, '›') : null));
      })));
  }
  function actTarget(o) {
    if (!o) return null;
    if (o.section && SECTIONS[o.section] != null || o.section === 'actions') return () => { const id = String(o.section); if (SECTIONS[id] != null) { st.open[id] = true; persist(); } draw(); if (id === 'people') loadPeople(false); scrollTo('#la-' + id); };
    if (o === 'meta_spend' || o.spend || o.meta_spend || o.spend_box) return () => openSpend(typeof o.spend === 'string' && o.spend !== 'meta' ? o.spend : (o.ad_key && String(o.ad_key).startsWith('meta') ? o.ad_key : null));
    if (o.people && typeof o.people === 'object') return () => peopleFilter(o.people);
    const k = o.ad_key || o.ad; if (k) return () => openAdRow(String(k));
    if (o.channel) return () => openChannelRow(String(o.channel));
    return null;
  }

  // 3. channels
  function channels() {
    const list = chans();
    if (!list.length) return section('channels', 'Where leads come from', 'No leads in this period.', h('p', { class: 'la-muted' }, 'No leads in this period.'));
    const paid = list.filter((c) => c.paid), free = list.filter((c) => !c.paid);
    // takeaway: the cheapest buyer between paid channels with known spend
    const known = paid.map((c) => ({ c, cost: obj(c.cur).spend_known !== false && num(obj(c.cur).spend) > 0 ? per(obj(c.cur).spend, obj(c.cur).buyers) : null })).filter((x) => x.cost != null);
    let take = '';
    if (known.length >= 2) { known.sort((a, b) => a.cost - b.cost); take = `A buyer costs ${cost(known[0].cost)} on ${SRC[known[0].c.key]}, ${cost(known[known.length - 1].cost)} on ${SRC[known[known.length - 1].c.key]}.`; }
    else if (known.length === 1) take = `A buyer from ${SRC[known[0].c.key]} costs ${cost(known[0].cost)}.`;
    const wa = chan('whatsapp'), tt = chan('tiktok_ad');
    if (wa && tt && num(obj(tt.cur).leads) >= 10 && num(obj(wa.cur).leads) >= 10) {
      take += ` ${rate(obj(tt.cur).buyers, obj(tt.cur).leads)} of TikTok ad leads buy; ${rate(obj(wa.cur).buyers, obj(wa.cur).leads)} of people who find us without an ad.`;
    }
    const tbl = h('div', { class: 'la-tbl-wrap' }, h('table', { class: 'la-tbl la-ch' },
      h('thead', null, h('tr', null, h('th', null, 'Source'), h('th', { class: 'r' }, 'Spent'), h('th', { class: 'r' }, 'Leads'), h('th', { class: 'r la-bcol' }, 'Buyers'),
        h('th', { class: 'r' }, 'Money in'), h('th', { class: 'r' }, 'A buyer cost'), h('th', { class: 'r' }, 'Each $1 brought'), h('th', { class: 'la-x' }))),
      h('tbody', null, paid.map(chRow), free.length && paid.length ? h('tr', { class: 'la-split' }, h('td', { colspan: 8 }, h('span', null, 'Without paying'))) : null, free.map(chRow))));
    return section('channels', 'Where leads come from', take.trim() || null, tbl);
  }
  function chRow(c) {
    const x = obj(c.cur), open = st.openChannel === c.key, isMeta = c.key === 'meta_ad';
    const leads = num(x.leads) || 0;
    const sofar = null;
    let spentCell;
    if (!c.paid) spentCell = h('span', { class: 'la-muted' }, 'free');
    else if (x.spend_known !== false && num(x.spend) != null) spentCell = [usd(x.spend), isMeta ? h('button', { class: 'la-link sm', type: 'button', onclick: (e) => { e.stopPropagation(); openSpend(null); } }, 'edit') : null];
    else if (isMeta) spentCell = h('button', { class: 'la-type', type: 'button', 'data-k': 'meta-spent', onclick: (e) => { e.stopPropagation(); openSpend(null); }, title: 'We cannot read Meta spend. Type it once and every Meta cost here fills in.' }, 'Type it');
    else spentCell = h('span', { class: 'la-muted', title: 'Not known yet' }, 'not known');
    let buyersCell, money, cst, back;
    if (c.traceable === false) {
      buyersCell = h('span', { class: 'la-muted la-nomatch', title: 'These people write without a phone number, so their purchases cannot be matched to them.' }, "can't be matched");
      money = cst = back = h('span', { class: 'la-muted' }, '–');
    } else {
      const b = num(x.buyers);
      const share = leads >= 10 && b != null ? Math.min(1, b / leads) : null;
      buyersCell = h('span', { class: 'la-bc' }, h('span', { class: 'la-bn' }, int(b), sofar),
        h('span', { class: 'la-bshare' }, share == null ? (b != null && leads ? `${int(b)} of ${int(leads)}` : '') : rate(b, leads),
          share == null ? null : h('span', { class: 'la-meter' }, h('i', { style: `width:${Math.max(share > 0 ? 3 : 0, share * 100).toFixed(1)}%` }))));
      money = usd(x.revenue);
      const known = c.paid && x.spend_known !== false && num(x.spend) != null;
      cst = !c.paid ? h('span', { class: 'la-muted' }, '–') : known ? (num(x.buyers) && x.spend > 0 ? cost(x.spend / x.buyers) : !leads ? (x.spend ? h('span', { class: 'la-bad', title: 'Money spent and nobody wrote' }, 'no lead') : h('span', { class: 'la-muted' }, '–')) : h('span', { class: 'la-bad', title: 'Money spent and no buyer yet' }, 'no buyer')) : h('span', { class: 'la-muted', title: 'Spend not known' }, '–');
      back = !c.paid ? h('span', { class: 'la-muted' }, '–') : known && x.spend ? h('span', { class: x.revenue / x.spend >= 1 ? '' : 'la-bad' }, usd(x.revenue / x.spend)) : h('span', { class: 'la-muted' }, '–');
    }
    const tr = h('tr', { class: 'la-row' + (open ? ' open' : '') + (c.paid ? ' paid' : ''), tabindex: '0', 'data-ch': c.key, 'data-k': 'ch-' + c.key,
      onclick: () => openChannelRow(open ? null : c.key, true), onkeydown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) { e.preventDefault(); openChannelRow(open ? null : c.key, true); } } },
      h('td', { class: 'la-name' }, h('b', null, SRC[c.key] || String(c.key).replace(/_/g, ' '))),
      h('td', { class: 'r' }, spentCell),
      h('td', { class: 'r' }, h('button', { class: 'la-num', type: 'button', title: 'See these people', onclick: (e) => { e.stopPropagation(); peopleFilter({ src: [c.key] }); } }, int(x.leads))),
      h('td', { class: 'r la-bcol' }, buyersCell),
      h('td', { class: 'r' }, money), h('td', { class: 'r' }, cst), h('td', { class: 'r' }, back),
      h('td', { class: 'la-x' }, h('span', { class: 'tm-chev' + (open ? ' up' : '') }, ic('chev'))));
    const out = [tr];
    if (isMeta && st.spend && st.spend.where === 'channel') out.push(h('tr', { class: 'la-open-tr' }, h('td', { colspan: 8 }, spendBox())));
    if (open) out.push(h('tr', { class: 'la-open-tr' }, h('td', { colspan: 8 }, chDetail(c))));
    return out;
  }
  function steps(list) {   // "366 wrote to us → 194 wrote back in their own words → …"; a missing number is "–"
    const rows = list.filter(([, v, opt]) => !(opt === 'opt' && num(v) == null));
    return h('ol', { class: 'la-steps' }, rows.map(([l, v], i) => {
      const base = i ? num(rows[i - 1][1]) : null;
      return h('li', null, h('b', null, int(v)), ' ', l,
        i && base >= 10 && num(v) != null && v <= base ? h('span', { class: 'la-muted', title: 'share who went on from the step before' }, ` (${rate(v, base)})`) : null);
    }));
  }
  function stepList(x, page) {   // C1: the four steps, after the page steps for TikTok
    return [].concat(page ? [['opened our page', x.visits, 'opt'], ['tapped WhatsApp', x.taps, 'opt']] : [],
      [['wrote to us', x.leads], ['wrote back in their own words', x.talked], ['a person answered them', x.talked_person], ['bought', x.buyers]]);
  }
  function priceLine(x) {
    const p = num(x.price), l = num(x.leads);
    if (p == null || !l) return null;
    return h('p', { class: 'la-muted la-small la-price' }, p / l >= 0.9 ? `Nearly everyone gets the price list automatically (${int(p)} of ${int(l)}).` : `${int(p)} of ${int(l)} got the price.`);
  }
  function chDetail(c) {
    const x = obj(c.cur);
    const mix = arr(c.bought_mix).filter((m) => m && num(m.n));
    const adsAllC = adsAll().filter((a) => a.platform && c.key === a.platform + '_ad' && ((num(obj(a.cur).leads) || 0) >= 5 || (num(obj(a.cur).spend) || 0) >= 1))
      .sort((p, q) => (num(obj(q.cur).leads) || 0) - (num(obj(p.cur).leads) || 0));
    const ads = adsAllC.slice(0, 6), moreAds = adsAllC.length - ads.length;
    return h('div', { class: 'la-detail' },
      steps(stepList(Object.assign({}, x, c.traceable === false ? { buyers: null } : {}))), priceLine(x),
      h('dl', { class: 'la-facts' },
        mix.length ? [h('dt', null, 'They bought'), h('dd', null, mix.map((m) => `${SVC[m.svc] || m.svc} ${int(m.n)}`).join(' · '))] : null,
        num(x.wait_median_min) != null ? [h('dt', null, 'A person answered'), h('dd', null, `${afterMins(x.wait_median_min)} for half of them` + (num(x.wait_p90_min) != null ? `, within ${mins(x.wait_p90_min)} for 9 in 10` : ''))] : null,
        c.paid && x.spend_known !== false && num(x.spend) != null && num(x.leads) ? [h('dt', null, 'A lead cost'), h('dd', null, cost(x.spend / x.leads))] : null,
        num(x.unanswered) ? [h('dt', null, 'Nobody answered'), h('dd', null, h('button', { class: 'la-link la-bad', type: 'button', onclick: () => peopleFilter({ src: [c.key], status: 'unanswered' }) }, plural(x.unanswered, 'person', 'people') + ' wrote to us and nobody answered'))] : null,
        c.traceable === false ? [h('dt', null, 'Sales'), h('dd', null, "can't be matched: these people write without a phone number")] : null,
        num(x.new_buyers) != null && num(x.buyers) ? [h('dt', null, 'First time buying'), h('dd', null, `${int(x.new_buyers)} of ${int(x.buyers)} buyers`)] : null),
      ads.length ? h('div', { class: 'la-mini' }, h('span', { class: 'la-muted' }, 'Its ads: '), ads.map((a) => h('button', { class: 'la-chiplink', type: 'button', onclick: () => openAdRow(a.ad_key) }, verdictDot(a), adTitle(a), h('span', { class: 'la-muted' }, ' ' + int(obj(a.cur).leads)))),
        moreAds > 0 ? h('button', { class: 'la-link', type: 'button', onclick: () => scrollTo('#la-ads') }, `and ${moreAds} more`) : null) : null,
      h('div', { class: 'la-acts-row' }, h('button', { class: 'btn sm', type: 'button', onclick: () => peopleFilter({ src: [c.key] }) }, `See the ${plural(x.leads, 'person', 'people')}`)));
  }

  // 4. ads
  function verdictOf(a) {
    const v = obj(a.verdict), code = VERDICT[v.code] ? v.code : null, label = code ? VERDICT[code] : (v.code ? String(v.code) : '');
    let text = v.text ? String(v.text) : '';
    if (label && text.toLowerCase().startsWith(label.toLowerCase() + ' · ')) text = text.slice(label.length + 3);   // the chip already says it
    return { code, label, text };
  }
  function verdictDot(a) { const v = verdictOf(a); return h('i', { class: 'la-vdot ' + (v.code || 'none'), 'aria-hidden': 'true' }); }
  function adKnown(a, x) { return num(x.spend) != null && !(a.platform === 'meta' && a.spend_source === 'none' && !arr(a.manual).length); }
  function adRunning(a) { return typeof a.running === 'boolean' ? a.running : a.status === 'on'; }
  function ranTxt(a) {
    const s0 = a.started || a.first_day, e0 = a.ended || a.last_day;
    if (!s0) return '–';
    if (adRunning(a) || !e0) return 'since ' + dayName(s0);
    return range(s0, e0);
  }
  function adsSection() {
    const list = adsAll();
    if (!list.length) return section('ads', 'Your ads', 'No ad ran in this period.', h('p', { class: 'la-muted' }, 'No ad ran in this period.'));
    const small = (a) => { const x = obj(a.cur), v = verdictOf(a); return v.code !== 'rejected' && a.status !== 'rejected' && !((num(x.spend) || 0) >= 1) && (num(x.leads) || 0) < 5; };
    const shown = list.filter((a) => !small(a) || st.showOff || st.openAd === a.ad_key), hidden = list.length - shown.length;
    const cnt = {}; list.forEach((a) => { const c = verdictOf(a).code; if (c && !small(a)) cnt[c] = (cnt[c] || 0) + 1; });
    const take = [cnt.rejected ? `${cnt.rejected} rejected` : '', cnt.stop ? `${cnt.stop} to stop` : '', cnt.keep ? `${cnt.keep} worth keeping` : '', cnt.watch ? `${cnt.watch} to watch` : '', cnt.early ? `${cnt.early} too early to judge` : ''].filter(Boolean).join(', ');
    const tbl = h('div', { class: 'la-tbl-wrap' }, h('table', { class: 'la-tbl la-ads' },
      h('thead', null, h('tr', null, h('th', null, 'Ad'), h('th', null, 'Verdict'), h('th', { class: 'r' }, 'Spent'), h('th', { class: 'r' }, 'Leads'), h('th', { class: 'r' }, 'Buyers'),
        h('th', { class: 'r' }, 'A buyer cost'), h('th', { class: 'r la-since' }, 'Ran'), h('th', { class: 'la-x' }))),
      h('tbody', null, shown.map(adRow))));
    return section('ads', 'Your ads', take ? take[0].toUpperCase() + take.slice(1) + '.' : null, [tbl,
      hidden ? h('button', { class: 'la-more', type: 'button', onclick: () => { st.showOff = true; draw(); } }, `Show ${plural(hidden, 'small or stopped ad')}`) : null,
      st.showOff && list.some(small) ? h('button', { class: 'la-more', type: 'button', onclick: () => { st.showOff = false; draw(); } }, 'Hide the small or stopped ads') : null]);
  }
  function adTitle(a) {   // "Instagram post" alone says nothing: add the day it started
    const nm = a.name || a.headline || a.ad_key || 'Ad', d = a.started || a.first_day;
    return a.kind && nm === a.kind && d ? `${nm} of ${dayName(d)}` : nm;
  }
  function adRow(a) {
    const x = obj(a.cur), v = verdictOf(a), open = st.openAd === a.ad_key, isMeta = a.platform === 'meta';
    const known = adKnown(a, x);
    const sub = isMeta || a.kind
      ? [a.kind || PLAT[a.platform] || '', a.headline && a.headline !== a.name ? a.headline : null, (a.started || a.first_day) ? 'since ' + dayName(a.started || a.first_day) : null].filter(Boolean).join(' · ')
      : [PLAT[a.platform] || a.platform || '', a.campaign ? String(a.campaign).split(' - ')[0] : null].filter(Boolean).join(' · ');
    let costCell;
    if (known && num(x.spend) && num(x.buyers)) costCell = cost(x.spend / x.buyers);
    else if (v.code === 'stop' && known && num(x.spend)) costCell = h('span', { class: 'la-bad' }, 'no buyer');
    else costCell = h('span', { class: 'la-muted' }, '–');
    const tr = h('tr', { class: 'la-row' + (open ? ' open' : '') + (adRunning(a) ? '' : ' stopped'), tabindex: '0', 'data-ad': a.ad_key, 'data-k': 'ad-' + a.ad_key,
      onclick: () => openAdRow(open ? null : a.ad_key, true), onkeydown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) { e.preventDefault(); openAdRow(open ? null : a.ad_key, true); } } },
      h('td', { class: 'la-name' },
        h('b', null, adTitle(a)),
        h('span', { class: 'la-sub' }, sub,
          a.url && /^https:\/\//.test(a.url) ? h('a', { class: 'la-ext', href: a.url, target: '_blank', rel: 'noopener noreferrer', title: 'Open the ad’s post or page', onclick: (e) => e.stopPropagation() }, '↗') : null)),
      h('td', { class: 'la-vcell' }, v.label ? h('span', { class: 'la-verdict ' + (v.code || 'none') }, v.label) : null, v.text ? h('span', { class: 'la-vtext' }, v.text) : null),
      h('td', { class: 'r' }, known ? usd(x.spend) : isMeta ? h('button', { class: 'la-type', type: 'button', onclick: (e) => { e.stopPropagation(); openSpend(a.ad_key); } }, 'Type it') : h('span', { class: 'la-muted', title: 'Not known' }, '–')),
      h('td', { class: 'r' }, num(x.leads) ? h('button', { class: 'la-num', type: 'button', title: 'See these people', onclick: (e) => { e.stopPropagation(); peopleFilter({ ad_key: a.ad_key }); } }, int(x.leads)) : int(x.leads)),
      h('td', { class: 'r' }, int(x.buyers)),
      h('td', { class: 'r' }, costCell),
      h('td', { class: 'r la-since' }, ranTxt(a)),
      h('td', { class: 'la-x' }, h('span', { class: 'tm-chev' + (open ? ' up' : '') }, ic('chev'))));
    const out = [tr];
    if (st.spend && st.spend.where === 'ad:' + a.ad_key) out.push(h('tr', { class: 'la-open-tr' }, h('td', { colspan: 8 }, spendBox())));
    if (open) out.push(h('tr', { class: 'la-open-tr' }, h('td', { colspan: 8 }, adDetail(a))));
    return out;
  }
  function adDetail(a) {
    const x = obj(a.cur), l = obj(a.life), v = verdictOf(a);
    const st1 = stepList(x, a.platform === 'tiktok' || a.platform === 'google');
    const manual = arr(a.manual);
    return h('div', { class: 'la-detail' },
      a.reject_reason && !v.text.includes(a.reject_reason) ? h('p', { class: 'la-why' }, 'Reason given: ' + a.reject_reason) : null,
      num(x.impressions) ? h('p', { class: 'la-muted la-small la-price' }, `${int(x.impressions)} saw it, ${int(x.clicks)} clicked.`) : null,
      steps(st1), priceLine(x),
      h('dl', { class: 'la-facts' },
        h('dt', null, 'Since it started'), h('dd', null, [num(l.spend) != null && adKnown(a, l) ? usd(l.spend) + ' spent' : 'spend not known', plural(l.leads, 'lead'), plural(l.buyers, 'buyer'), num(l.revenue) ? usd(l.revenue) + ' in' : null].filter(Boolean).join(' · ')),
        h('dt', null, adRunning(a) ? 'Running' : 'Ran'), h('dd', null, `${ranTxt(a)}${num(a.days_on) ? ', ' + plural(a.days_on, 'day') + ' with spend or leads' : ''}${a.status === 'rejected' ? ' · rejected' : !adRunning(a) ? ' · off now' : ''}`),
        a.page ? [h('dt', null, 'Landing page'), h('dd', null, a.page)] : null,
        a.platform === 'meta' ? [h('dt', null, 'Typed spend'), h('dd', null, manual.length ? manual.map((m) => `${usd(m.usd)} for ${range(m.from, m.to)}`).join(' · ') : 'none yet ', h('button', { class: 'la-link', type: 'button', onclick: () => openSpend(a.ad_key) }, manual.length ? 'Add or change' : 'Type it'))] : null),
      h('div', { class: 'la-acts-row' }, num(x.leads) ? h('button', { class: 'btn sm', type: 'button', onclick: () => peopleFilter({ ad_key: a.ad_key }) }, `See the ${plural(x.leads, 'person', 'people')}`) : null));
  }

  // typing Meta spend: in place, never a modal
  function openSpend(adKey) {
    const p = periodDates(st.period);
    const where = adKey ? 'ad:' + adKey : 'channel';
    st.spend = { ad_key: adKey || '', usd: '', from: p.from, to: p.to, busy: false, error: '', where };
    if (adKey) { st.open.ads = true; } else st.open.channels = true;
    draw();
    const n = root && root.querySelector('[data-k="spend-usd"]');
    if (n) { n.focus(); n.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  }
  function spendBox() {
    const sp = st.spend, metaAds = adsAll().filter((a) => a.platform === 'meta');
    const typed = arr(D().spend_manual).filter((m) => m && (m.platform || 'meta') === 'meta')
      .concat(...metaAds.map((a) => arr(a.manual).map((m) => Object.assign({ ad_key: a.ad_key, _name: a.name }, m))));
    const seen = new Set(); const rows = typed.filter((m) => { if (m.id == null || seen.has(m.id)) return m.id == null; seen.add(m.id); return true; });
    const set = (k) => (e) => { sp[k] = e.target.value; sp.error = ''; };
    return h('form', { class: 'la-spend', onsubmit: (e) => { e.preventDefault(); saveSpend(); } },
      h('div', { class: 'la-spend-line' },
        h('label', null, 'I spent $', h('input', { type: 'text', inputmode: 'decimal', class: 'la-in la-usd', value: sp.usd, 'data-k': 'spend-usd', 'aria-label': 'Amount in dollars', placeholder: '0', oninput: set('usd'), autocomplete: 'off' })),
        h('label', null, 'on ', h('select', { class: 'la-in', 'data-k': 'spend-ad', onchange: set('ad_key') },
          h('option', { value: '', selected: !sp.ad_key }, 'All Meta ads'),
          metaAds.map((a) => h('option', { value: a.ad_key, selected: sp.ad_key === a.ad_key }, adTitle(a))))),
        h('label', null, 'from ', h('input', { type: 'date', class: 'la-in', value: sp.from, 'data-k': 'spend-from', onchange: set('from') })),
        h('label', null, 'to ', h('input', { type: 'date', class: 'la-in', value: sp.to, 'data-k': 'spend-to', onchange: set('to') })),
        h('button', { class: 'btn sm primary', type: 'submit', disabled: sp.busy, 'data-k': 'spend-save' }, sp.busy ? 'Saving…' : 'Save'),
        h('button', { class: 'btn sm', type: 'button', onclick: () => { st.spend = null; draw(); } }, 'Cancel')),
      sp.error ? h('p', { class: 'la-err', role: 'alert' }, sp.error) : h('p', { class: 'la-muted la-spend-hint' }, 'Type the amount from Meta Ads Manager for these days. It replaces nothing: each amount is kept until you remove it.'),
      rows.length ? h('ul', { class: 'la-typed' }, rows.map((m) => h('li', null,
        h('span', null, h('b', null, usd(m.usd)), ` on ${m.ad_key ? (m._name || (metaAds.find((a) => a.ad_key === m.ad_key) || {}).name || m.ad_key) : 'all Meta ads'}, ${range(m.from, m.to)}`,
          (m.by || m.actor) ? h('span', { class: 'la-muted' }, ` · typed by ${m.by || m.actor}`) : null),
        m.id != null ? h('button', { class: 'la-link', type: 'button', onclick: () => removeSpend(m.id) }, 'Remove') : null))) : null);
  }
  async function saveSpend() {
    const sp = st.spend; if (!sp || sp.busy) return;
    const v = Number(String(sp.usd).replace(/[$,\s]/g, ''));
    if (!isFinite(v) || v <= 0 || v > 100000) { sp.error = 'Type the amount in dollars, for example 40 or 12.50.'; draw(); return; }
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
  function toast(m, kind) { try { if (U && U.toast) U.toast(m, kind); } catch (e) { /* ignore */ } }

  // 5. where they drop
  function dropSection() {
    const f = obj(D().funnel), t = obj(f.tiktok), m = obj(f.meta), pages = arr(f.pages).filter((p) => p && p.page);
    let take = null;
    if (num(t.visits) >= 30 && num(t.taps) != null) take = `${Math.round((1 - t.taps / t.visits) * 100)} of 100 visitors leave our page without tapping WhatsApp.`;
    else if (num(m.leads) >= 10 && num(m.talked) != null) take = `${rate(m.talked, m.leads)} of Meta ad leads write back in their own words.`;
    const bars = (rows) => {
      const max = Math.max(1, ...rows.map(([, v]) => num(v) || 0));
      return h('div', { class: 'la-bars' }, rows.map(([l, v], i) => {
        const prev = i ? num(rows[i - 1][1]) : null;
        return h('div', { class: 'la-bar' },
          h('span', { class: 'la-bar-l' }, l),
          h('span', { class: 'la-bar-t' }, num(v) ? h('i', { style: `width:${Math.max(0.6, (v / max) * 100).toFixed(2)}%` }) : null),
          h('span', { class: 'la-bar-v' }, int(v)),
          h('span', { class: 'la-bar-k la-muted', title: 'share who went on from the step before' }, i && prev >= 10 && num(v) != null && v <= prev ? rate(v, prev) : ''));
      }));
    };
    const four = (x) => [['Wrote to us', x.leads], ['Wrote back in their own words', x.talked], ['A person answered them', x.talked_person], ['Bought', x.buyers]];
    const any = num(t.visits) || num(t.leads) || num(m.leads);
    return section('drop', 'Where they drop', take, any ? h('div', { class: 'la-cols' },
      num(t.leads) || num(t.visits) ? h('div', null, h('h4', null, 'TikTok ads'),
        num(t.impressions) ? h('p', { class: 'la-muted la-small' }, `${int(t.impressions)} saw the ad, ${int(t.clicks)} clicked.`) : null,
        bars([['Opened our page', t.visits], ['Tapped WhatsApp', t.taps]].filter(([, v]) => num(v) != null).concat(four(t))), priceLine(t)) : null,
      num(m.leads) ? h('div', null, h('h4', null, 'Meta ads'), h('p', { class: 'la-muted la-small' }, 'Meta does not tell us who saw or clicked; we start when they write.'),
        bars(four(m)), priceLine(m)) : null,
      pages.length ? h('div', { class: 'la-span' }, h('h4', null, 'Our landing pages'), h('div', { class: 'la-tbl-wrap' }, h('table', { class: 'la-tbl la-small-tbl' },
        h('thead', null, h('tr', null, h('th', null, 'Page'), h('th', { class: 'r' }, 'Visitors'), h('th', { class: 'r' }, 'Tapped WhatsApp'), h('th', { class: 'r' }, 'Wrote to us'), h('th', { class: 'r' }, 'Bought'))),
        h('tbody', null, pages.map((p) => h('tr', null, h('td', null, h('b', null, p.page)), h('td', { class: 'r' }, int(p.visits)),
          h('td', { class: 'r' }, int(p.taps), h('span', { class: 'la-muted' }, ' ' + (num(p.visits) >= 10 ? rate(p.taps, p.visits) : ''))),
          h('td', { class: 'r' }, int(p.leads)), h('td', { class: 'r' }, int(p.buyers)))))))) : null)
      : h('p', { class: 'la-muted' }, 'No ad traffic in this period.'));
  }

  // 6. how we treat ad leads
  function sumAd(k) { let n = null; for (const c of AD_SRC.map(chan).filter(Boolean)) { const v = num(obj(c.cur)[k]); if (v != null) n = (n || 0) + v; } return n; }
  function handlingSection() {
    const hd = obj(D().handling), waiting = arr(hd.waiting).filter((w) => w && w.contact);
    const adCh = AD_SRC.map(chan).filter(Boolean);
    const unanswered = sumAd('unanswered'), botOnly = sumAd('bot_only');
    const adWait = waitOf(adCh), wa = chan('whatsapp'), waWait = wa ? num(obj(wa.cur).wait_median_min) : null;
    const adWaiting = waiting.filter((w) => AD_SRC.includes(w.src));
    let take = null, tone = '';
    if (adWaiting.length) { take = `${plural(adWaiting.length, 'ad lead is', 'ad leads are')} waiting right now.`; tone = 'bad'; }
    else if (unanswered) { take = `${plural(unanswered, 'ad lead')} wrote to us and nobody answered.`; tone = 'bad'; }
    else if (adWait != null) take = `A person answers ad leads ${adWait < 1 ? 'within a minute' : 'after about ' + mins(adWait)}.`;
    const sap = obj(hd.silent_after_price), fu = obj(hd.followup), staff = arr(hd.by_staff).filter((x) => x && x.name);
    const link = (n, word, filter, cls) => h('button', { class: 'la-link' + (cls ? ' ' + cls : ''), type: 'button', onclick: () => peopleFilter(filter) }, plural(n, word));
    const body = () => [
      waiting.length ? h('div', { class: 'la-waiting' }, h('h4', null, 'Waiting right now'),
        h('ul', { class: 'la-wlist' }, waiting.map((w) => h('li', null, h('button', { class: 'la-wrow', type: 'button', onclick: () => goChat(w.contact) },
          h('span', { class: 'la-wmin ' + (num(w.min) >= 15 ? 'bad' : '') }, mins(w.min)),
          h('span', { class: 'la-wname' }, w.name || maskless(w.contact)),
          h('span', { class: 'la-muted' }, [SRC_SHORT[w.src] || w.src, w.ad].filter(Boolean).join(' · ')),
          h('span', { class: 'la-open-chat' }, 'Open chat'))))))
        : h('p', { class: 'la-muted' }, 'Nobody is waiting right now.'),
      h('dl', { class: 'la-facts wide' },
        h('dt', null, 'Wrote to us and nobody answered'), h('dd', null, unanswered == null ? '–' : unanswered ? link(unanswered, 'ad lead', { src: 'ads', status: 'unanswered' }, 'la-bad') : 'none'),
        h('dt', null, 'Handled by the automatic replies alone'), h('dd', null, botOnly == null ? '–' : [plural(botOnly, 'ad lead'), num(hd.bot_only_bought) != null ? `; ${int(hd.bot_only_bought)} of them bought` : '']),
        adWait != null ? [h('dt', null, 'A person answers after'), h('dd', null, mins(adWait), waWait != null ? h('span', { class: 'la-muted' }, ` (other new customers: ${mins(waWait)})`) : null)] : null,
        num(sap.ads) != null ? [h('dt', null, 'Got the price and went quiet'), h('dd', null, link(sap.ads, 'ad lead', { src: 'ads', status: 'silent_price' }), num(sap.all) != null ? h('span', { class: 'la-muted' }, ` (${int(sap.all)} from every source)`) : null)] : null,
        num(fu.touched) ? [h('dt', null, 'The follow-up bot wrote to'), h('dd', null, `${plural(fu.touched, 'ad lead')}; ${int(fu.bought_after)} then bought`)] : null),
      staff.length ? h('div', null, h('h4', null, 'Who answered ad leads first'), h('div', { class: 'la-tbl-wrap' }, h('table', { class: 'la-tbl la-small-tbl' },
        h('thead', null, h('tr', null, h('th', null, 'Person'), h('th', { class: 'r' }, 'Ad leads'), h('th', { class: 'r' }, 'Their wait'), h('th', { class: 'r' }, 'Buyers'), h('th', { class: 'r' }, 'Bought'), h('th', { class: 'r la-hide-s' }, 'Wait, all chats'))),
        h('tbody', null, staff.map((x) => h('tr', null, h('td', null, h('b', null, x.name)), h('td', { class: 'r' }, int(x.ad_leads)), h('td', { class: 'r' }, mins(x.ad_wait_median_min)),
          h('td', { class: 'r' }, int(x.ad_buyers)), h('td', { class: 'r' }, rate(x.ad_buyers, x.ad_leads)), h('td', { class: 'r la-hide-s la-muted' }, mins(x.all_wait_median_min)))))))) : null];
    return section('handling', 'How we treat ad leads', take, body, { tone });
  }
  function waitOf(list) {   // leads-weighted middle wait over the ad channels (good enough for one sentence)
    let w = 0, n = 0;
    for (const c of list) { const x = obj(c.cur), k = num(x.talked_person) ?? num(x.person_answered); if (num(x.wait_median_min) != null && k) { w += x.wait_median_min * k; n += k; } }
    return n ? w / n : null;
  }
  function maskless(c) { c = String(c || ''); return /^\d{8,}$/.test(c) ? '+' + c : c.replace(/^(ig|tt)_/, ''); }

  // 7. when they come
  function whenSection() {
    const w = obj(D().when), hours = arr(w.hours).filter((x) => x && num(x.h) != null), grid = arr(w.grid).filter((x) => x && num(x.dow) && num(x.h) != null);
    let take = null;
    if (hours.length) {
      const best = hours.slice().sort((a, b) => (num(b.ad_leads) || 0) - (num(a.ad_leads) || 0))[0];
      const byDay = {}; grid.forEach((g) => { byDay[g.dow] = (byDay[g.dow] || 0) + (num(g.ad_leads) || 0); });
      const bd = Object.entries(byDay).sort((a, b) => b[1] - a[1])[0];
      if (num(best.ad_leads)) take = `Busiest ${hourName(best.h).replace(/ (am|pm)/, '')}–${hourName(best.h + 1)}` + (bd && st.period !== 'today' && st.period !== 'yesterday' ? `, ${DOW_LONG[bd[0]] || ''}` : '') + '.';
    }
    const body = () => {
      if (!hours.length) return h('p', { class: 'la-muted' }, 'No ad leads in this period.');
      const max = Math.max(1, ...hours.map((x) => num(x.ad_leads) || 0));
      const byH = {}; hours.forEach((x) => { byH[x.h] = x; });
      const W = 960, H = 90, bw = W / 24 - 4;
      const svg = s('svg', { class: 'la-hours', viewBox: `0 0 ${W} ${H + 2}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': 'Ad leads per hour' });
      for (let i = 0; i < 24; i++) {
        const x = byH[i] || {}, v = num(x.ad_leads) || 0, b = num(x.ad_buyers) || 0, X = i * (W / 24) + 2;
        const hh = v ? Math.max(2, (v / max) * (H - 4)) : 0, hb = v ? (b / max) * (H - 4) : 0;
        const tip = `${hourName(i)}–${hourName(i + 1)}\n${plural(v, 'ad lead')}, ${plural(b, 'buyer')}${v >= 10 ? ` (${rate(b, v)})` : ''}` + (num(x.ad_wait_median_min) != null ? `\nA person answered ${afterMins(x.ad_wait_median_min)}` : '');
        if (hh) svg.append(s('rect', { class: 'la-hr', x: X, y: H - hh, width: bw, height: hh, rx: Math.min(3, bw / 2) }));
        if (hb) svg.append(s('rect', { class: 'la-hr-b', x: X, y: H - hb, width: bw, height: hb }));
        svg.append(s('rect', { class: 'la-hit', x: X - 2, y: 0, width: W / 24, height: H, 'data-tip': tip }));
      }
      svg.append(s('line', { class: 'la-base', x1: 0, x2: W, y1: H + 0.5, y2: H + 0.5 }));
      const axis = h('div', { class: 'la-haxis' }, [0, 6, 12, 18, 23].map((i) => h('span', { style: `left:${((i + 0.5) / 24) * 100}%` }, hourName(i))));
      const gmax = Math.max(1, ...grid.map((g) => num(g.ad_leads) || 0));
      const cell = {}; grid.forEach((g) => { cell[g.dow + ':' + g.h] = g; });
      const heat = grid.length && st.period !== 'today' && st.period !== 'yesterday' ? h('div', { class: 'la-heat' },
        h('h4', null, 'Ad leads by day and hour'),
        [1, 2, 3, 4, 5, 6, 7].map((d) => h('div', { class: 'la-heat-r' }, h('span', { class: 'la-heat-d' }, DOW[d]),
          h('div', { class: 'la-heat-c' }, Array.from({ length: 24 }, (_, hh) => {
            const g = cell[d + ':' + hh], v = g ? num(g.ad_leads) || 0 : 0, lvl = v ? Math.min(5, 1 + Math.floor((v / gmax) * 4.999)) : 0;
            return h('i', { class: 'tm-cell' + (lvl ? ' l' + lvl : ''), 'data-tip': `${DOW_LONG[d]} ${hourName(hh)}\n${plural(v, 'ad lead')}` + (g && num(g.all_leads) ? `, ${int(g.all_leads)} from every source` : '') });
          })))),
        h('div', { class: 'la-heat-r' }, h('span', { class: 'la-heat-d' }), h('div', { class: 'la-haxis' }, [0, 6, 12, 18, 23].map((i) => h('span', { style: `left:${((i + 0.5) / 24) * 100}%` }, hourName(i)))))) : null;
      return [h('div', { class: 'la-legend' }, h('span', null, h('i', { class: 'la-sw hr' }), 'Ad leads'), h('span', null, h('i', { class: 'la-sw hrb' }), 'of them bought')), svg, axis, heat];
    };
    return section('when', 'When they come', take, body);
  }

  // 8. the people
  function peopleSection() {
    const f = st.ppl.filter;
    const srcChips = [['', 'Every source'], ['ads', 'All ads'], ...Object.keys(SRC).filter((k) => k === 'page_other' ? !!chan(k) : k === 'google_ad' ? !!chan(k) : true).map((k) => [k, SRC_SHORT[k]])];
    const srcOn = (k) => (k === '' ? !f.src.length : k === 'ads' ? f.src.length === 3 && AD_SRC.every((x) => f.src.includes(x)) : f.src.length === 1 && f.src[0] === k);
    const body = () => h('div', { class: 'la-people' },
      h('div', { class: 'la-ptools' },
        h('div', { class: 'la-search' }, h('span', { class: 'la-sicon' }, ic('search')), h('input', { type: 'search', class: 'la-in', id: 'laSearch', 'data-k': 'ppl-q', placeholder: 'Name or number', value: f.q, 'aria-label': 'Search people',
          oninput: (e) => { f.q = e.target.value; clearTimeout(qTimer); qTimer = setTimeout(() => loadPeople(true), 300); } }), h('kbd', { class: 'la-hide-s' }, '/')),
        f.ad_key ? h('button', { class: 'la-chip on', type: 'button', onclick: () => { f.ad_key = ''; loadPeople(true); draw(); }, title: 'Remove this filter' }, 'Ad: ' + ((adsAll().find((a) => a.ad_key === f.ad_key) || {}).name || f.ad_key), ' ×') : null),
      h('div', { class: 'la-chips', role: 'group', 'aria-label': 'Source' }, srcChips.map(([k, l]) => h('button', { class: 'la-chip' + (srcOn(k) ? ' on' : ''), type: 'button', 'aria-pressed': String(srcOn(k)),
        onclick: () => { f.src = k === '' ? [] : k === 'ads' ? AD_SRC.slice() : [k]; loadPeople(true); draw(); } }, l))),
      h('div', { class: 'la-chips', role: 'group', 'aria-label': 'Status' }, [['', 'Any status'], ...Object.entries(STATUS)].map(([k, l]) => h('button', { class: 'la-chip' + (f.status === k ? ' on' : '') + (k && STATUS_TONE[k] ? ' t-' + STATUS_TONE[k] : ''), type: 'button', 'aria-pressed': String(f.status === k),
        onclick: () => { f.status = k; loadPeople(true); draw(); } }, l))),
      h('div', { class: 'la-plist', id: 'laPlist' }));
    const n = st.ppl.total;
    return section('people', 'The people', st.open.people && !st.ppl.loading && st.ppl.key ? `${plural(n, 'person', 'people')}, newest first.` : 'Every lead, newest first. Enter opens the chat.', body);
  }
  let qTimer = null;
  function drawPeopleList() {
    const box = root && root.querySelector('#laPlist'); if (!box) return;
    const P = st.ppl;
    const kids = [];
    if (P.error) kids.push(h('p', { class: 'la-err' }, 'The list could not be loaded: ' + P.error + ' ', h('button', { class: 'btn sm', type: 'button', onclick: () => loadPeople(true) }, 'Try again')));
    else if (!P.rows.length) kids.push(P.loading ? h('div', { class: 'la-skel' }, [1, 2, 3].map(() => h('i', { class: 'la-sk-line' }))) : h('p', { class: 'la-muted la-pempty' }, 'Nobody matches. Try "Every source" or "Any status".'));
    else {
      kids.push(h('ul', { class: 'la-prows', role: 'listbox', 'aria-label': 'People' }, P.rows.map((r, i) => personRow(r, i))));
      if (P.rows.length < P.total) kids.push(h('button', { class: 'la-more', type: 'button', disabled: P.loading, onclick: () => loadPeople(false, true) }, P.loading ? 'Loading…' : `Show more (${int(P.total - P.rows.length)} left)`));
    }
    box.replaceChildren(...kids);
    const sh = root.querySelector('#la-people .la-sec-s');
    if (sh && !P.loading && !P.error) sh.textContent = `${plural(P.total, 'person', 'people')}, newest first.`;
  }
  function personRow(r, i) {
    const stc = STATUS_SHOW[r.status] ? r.status : '';
    const sale = r.sale && typeof r.sale === 'object' ? r.sale : null;
    const who = r.first_staff ? `${r.first_staff} answered ${afterMins(r.staff_wait_min)}` : r.status === 'waiting' && num(r.waiting_min) != null ? `waiting ${mins(r.waiting_min)}` : r.status === 'unanswered' || r.status === 'ignored' ? 'nobody answered' : r.talked === false ? 'did not write back' : '';
    return h('li', { class: 'la-prow' + (st.ppl.cur === i ? ' cur' : ''), role: 'option', tabindex: '-1', 'aria-selected': String(st.ppl.cur === i), 'data-i': i,
      onclick: () => { st.ppl.cur = i; goChat(r.contact); } },
      h('span', { class: 'la-pt' }, when(r.opened_at)),
      h('span', { class: 'la-pwho' }, h('b', null, r.name || maskless(r.contact)), r.name ? h('span', { class: 'la-muted la-pnum' }, maskless(r.contact)) : null),
      h('span', { class: 'la-psrc' }, SRC_SHORT[r.src] || r.src || '', r.ad ? h('span', { class: 'la-muted' }, ' · ' + r.ad) : null),
      h('span', { class: 'la-pst' }, stc ? h('span', { class: 'la-status ' + (STATUS_TONE[stc] || '') }, STATUS_SHOW[stc]) : r.status ? h('span', { class: 'la-status' }, String(r.status)) : null),
      h('span', { class: 'la-pwhat la-muted' }, sale ? h('span', { class: 'la-good' }, `${sale.items || 'bought'} ${usd(sale.usd)}`) : who));
  }
  function goChat(contact) {
    if (!contact) return;
    try {
      const b = root && root.querySelector('.la-body'); st.scroll = b ? b.scrollTop : 0;
      close(true);
      if (U && U.openChat) U.openChat(String(contact)); else toast('Could not open the chat', 'error');
    } catch (e) { toast('Could not open the chat', 'error'); }
  }

  // 9. how to read this
  function helpSection() {
    const notes = arr(D().notes).filter((n) => n && n.text);
    return section('help', 'How to read this', 'What the words mean and what we cannot see.', h('div', { class: 'la-help' },
      h('dl', { class: 'la-facts wide' },
        h('dt', null, 'Lead'), h('dd', null, 'A person who wrote to us for the first time in this period, or came back after a week. Counted once even if they wrote many times.'),
        h('dt', null, 'From ads'), h('dd', null, 'They came from a TikTok, Meta or Google ad, or within 7 days of one. People who bought from us before are never counted as ad leads.'),
        h('dt', null, 'Wrote back in their own words'), h('dd', null, 'They wrote again after our first answer with real words: not the ready-made text of our page, a reaction, “ok” or “no thanks”.'),
        h('dt', null, 'No answer'), h('dd', null, 'They wrote real words, nobody of ours (bot or person) wrote after it for 2 hours, and they did not buy.'),
        h('dt', null, 'Buyer'), h('dd', null, 'A plan was added for their number within 7 days of writing. Leads of the last two days can still buy, so today’s numbers say “so far”.'),
        h('dt', null, 'A buyer cost'), h('dd', null, 'What we spent on ads divided by the buyers they brought. Only for ads whose spend we know.'),
        h('dt', null, 'Each $1 brought'), h('dd', null, 'Money in from those buyers for every dollar spent. Above $1.00 the ads pay for themselves.'),
        h('dt', null, 'Verdict'), h('dd', null, 'Keep, Watch, Stop or Too early. An ad is only judged after enough money and days; change one thing, then wait a day.')),
      notes.length ? h('ul', { class: 'la-notes' }, notes.map((n) => h('li', null, String(n.text)))) : null));
  }
  function footer() {
    const f = obj(D().fresh), sp = obj(f.spend);
    const bits = [f.leads_at ? 'Leads counted at ' + when(f.leads_at) : null, sp.tiktok ? 'TikTok spend read at ' + when(sp.tiktok) : null, sp.google ? 'Google at ' + when(sp.google) : null,
      'Meta spend ' + (f.meta_spend_typed_to ? 'typed up to ' + dayName(f.meta_spend_typed_to) : 'not typed')].filter(Boolean);
    return h('footer', { class: 'la-foot la-muted' }, bits.join(' · '), '. Keys: 1–4 period, R refresh, J/K move in the list, Enter opens the chat, / search, Esc back.');
  }

  // ---------- navigation inside the page
  function setPeriod(k) {
    if (st.period === k) return;
    st.period = k; persist(); st.data = null; st.sig = ''; st.stale = ''; st.openAd = null; st.openChannel = null; st.spend = null; st.ppl.key = '';
    draw(); load(true);
  }
  function scrollTo(sel) { const n = root && root.querySelector(sel); if (n) n.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  function peopleFilter(fl) {
    const f = st.ppl.filter, x = obj(fl);
    f.src = x.src === 'ads' ? AD_SRC.slice() : Array.isArray(x.src) ? x.src.map(String) : x.src ? [String(x.src)] : [];
    f.status = x.status && STATUS[x.status] ? x.status : '';
    f.ad_key = x.ad_key ? String(x.ad_key) : '';
    f.q = x.q ? String(x.q) : '';
    st.open.people = true; persist();
    draw(); loadPeople(true);
    scrollTo('#la-people');
  }
  function openAdRow(k, noScroll) {
    st.openAd = k; if (k) { st.open.ads = true; persist(); }
    draw(); if (k && !noScroll) scrollTo(`[data-ad="${CSS.escape(k)}"]`);
  }
  function openChannelRow(k, noScroll) {
    st.openChannel = k; if (k) { st.open.channels = true; persist(); }
    draw(); if (k && !noScroll) scrollTo(`[data-ch="${CSS.escape(k)}"]`);
  }
  function movePeople(d) {
    const rows = root.querySelectorAll('.la-prow'); if (!rows.length) return;
    st.ppl.cur = Math.max(0, Math.min(rows.length - 1, st.ppl.cur + d));
    rows.forEach((r, i) => { r.classList.toggle('cur', i === st.ppl.cur); r.setAttribute('aria-selected', String(i === st.ppl.cur)); });
    rows[st.ppl.cur].scrollIntoView({ block: 'nearest' });
  }

  function onKey(e) {
    if (!root) return;
    e.stopPropagation();   // desk shortcuts (V resolves a chat!) never fire behind this screen
    const t = e.target, typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    if (e.key === 'Escape') {
      e.preventDefault();
      if (typing) { t.blur(); return; }   // Esc first leaves the input
      if (st.spend) { st.spend = null; draw(); return; }
      close(); return;
    }
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    const p = PERIODS.find((x) => x[2] === k);
    if (p) { e.preventDefault(); setPeriod(p[0]); return; }
    if (k === 'r' || k === 'R') { e.preventDefault(); st.sig = ''; load(true); return; }
    if (k === '/') { e.preventDefault(); if (!st.open.people) toggleSec('people', true); const n = root.querySelector('#laSearch'); if (n) { n.focus(); n.scrollIntoView({ block: 'center' }); } return; }
    if ((k === 'j' || k === 'J' || k === 'k' || k === 'K') && st.open.people) { e.preventDefault(); movePeople(k.toLowerCase() === 'j' ? 1 : -1); return; }
    if (k === 'Enter' && st.ppl.cur >= 0 && st.open.people && !(t && t.closest && t.closest('button, a, tr[tabindex]'))) {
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
      timer = setInterval(() => { if (root && !document.hidden) load(false); }, POLL_MS);
    } catch (e) {
      try { console.warn('leads: open failed', e); } catch (x) { /* ignore */ }
      try { close(); } catch (x) { /* ignore */ }
      toast('Leads & ads could not open; reload the page', 'error');
    }
  }
  function close(keep) {
    if (!root) return;
    try { const b = root.querySelector('.la-body'); if (b) st.scroll = keep ? b.scrollTop : st.scroll; } catch (e) { /* ignore */ }
    if (!keep) st.scroll = 0;
    clearInterval(timer); timer = null;
    document.removeEventListener('keydown', onKey, true);
    root.remove(); root = null; tipEl = null; st.loading = false;
  }
  window.DeskLeads = { open, close: () => close(false), isOpen: () => !!root };
})();
