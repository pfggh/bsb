/* Teshrij Desk — one inbox for WhatsApp + Instagram + TikTok, one conversation per contact.
 *
 * Two kinds of labels, kept apart on purpose:
 *  - SYSTEM labels (set automatically, shown as square badges): every conversation episode is
 *    sales or support. Support stays open until someone resolves it with a fixed closing message
 *    (the server decides when that is allowed); sales carries a stage. Unsure ones wait in
 *    "Needs label". Staff can correct them.
 *  - MANUAL labels (the staff's own, colored pills): groups, "customer wrote again" rules, views.
 * Every staff member signs in with a personal access token; the server records who did what.
 * All rules live in SQL (schema desk); this file shows state and sends staff intent.
 */
(function () {
  'use strict';
  const C = window.DESK;
  const api = window.DeskApi;
  const $ = (s, el = document) => el.querySelector(s);

  // ------------------------------------------------------------------ helpers

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'style') el.setAttribute('style', v);
        else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else if (k === 'value') el.value = v;
        else if (k === 'checked' || k === 'disabled' || k === 'selected') el[k] = !!v;
        else el.setAttribute(k, v === true ? '' : String(v));
      }
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }

  const ICONS = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
    sort: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    left: '<path d="m15 18-6-6 6-6"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
    zoomin: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3M11 8v6M8 11h6"/>',
    zoomout: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3M8 11h6"/>',
    inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
    unread: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5" fill="currentColor"/>',
    all: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    nolabel: '<path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z" stroke-dasharray="3 3"/>',
    send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
    panel: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M15 3v18"/>',
    mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 5L2 7"/>',
    back: '<path d="m15 18-6-6 6-6"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2m-7.07-14.07 1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/>',
    zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
    ext: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
    ig: '<rect x="2" y="2" width="20" height="20" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor"/>',
    tt: '<path d="M12 3v12.5a3.5 3.5 0 1 1-3.5-3.5"/><path d="M12 3a5 5 0 0 0 5 5"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    chat: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
    life: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="m4.9 4.9 4.3 4.3m5.6 5.6 4.3 4.3m0-14.2-4.3 4.3m-5.6 5.6-4.3 4.3"/>',
    dollar: '<path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
    alarm: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M5 3 2 6m20 0-3-3"/>',
    hourglass: '<path d="M5 22h14M5 2h14M17 22v-4.2a2 2 0 0 0-.6-1.4L12 12l-4.4 4.4a2 2 0 0 0-.6 1.4V22M7 2v4.2a2 2 0 0 0 .6 1.4L12 12l4.4-4.4a2 2 0 0 0 .6-1.4V2"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    reply: '<path d="m9 17-5-5 5-5"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/>',
    mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4"/>',
    clip: '<path d="m21.4 11-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>',
    team: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
    belloff: '<path d="M8.7 3A6 6 0 0 1 18 8a21 21 0 0 0 .6 5M17 17H3s3-2 3-9a4.7 4.7 0 0 1 .3-2M10.3 21a1.9 1.9 0 0 0 3.4 0M2 2l20 20"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>',
    chart: '<path d="M3 3v18h18"/><path d="M8 17v-5M13 17V7M18 17v-8"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/>',
    warn: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/>',
    chev: '<path d="m6 9 6 6 6-6"/>',
    star: '<path d="m12 2.5 2.9 6 6.6.9-4.8 4.6 1.2 6.5-5.9-3.2-5.9 3.2 1.2-6.5-4.8-4.6 6.6-.9z"/>',
    day: '<path d="M12 3v4M5.2 8.2l2 2M18.8 8.2l-2 2M2 18h20M6.5 18a5.5 5.5 0 0 1 11 0M9 22h6"/>',
    radar: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12 18.4 5.6"/><circle cx="12" cy="12" r="1"/>',
    rules: '<path d="M10 6h11M10 12h11M10 18h11"/><path d="m3 6 1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/>',
    leads: '<path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  };
  function icon(name, cls = '') {
    const span = document.createElement('span');
    span.innerHTML = `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;
    return span.firstChild;
  }

  const TZ = 'Asia/Beirut';
  const fmtTime = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hourCycle: 'h12' });
  const fmtWeekday = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short' });
  const fmtDate = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'short' });
  const fmtDayLong = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
  const fmtDayLongY = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const fmtMonthY = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, month: 'short', year: 'numeric' });
  const fmtDayY = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' });
  const fmtFull = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h12' });
  // Formatters are built once: an Intl.DateTimeFormat costs far more than formatting with it.
  const fmtDayKey = new Intl.DateTimeFormat('en-CA', { timeZone: TZ });
  const dayKey = (d) => fmtDayKey.format(d);
  let dayRef = { min: -1, today: '', yday: '' };
  function todayKeys() {
    const m = Math.floor(now() / 60000);
    if (dayRef.min !== m) dayRef = { min: m, today: dayKey(new Date(now())), yday: dayKey(new Date(now() - 86400000)) };
    return dayRef;
  }
  const minute = () => Math.floor(now() / 60000);

  // (formatting dates is the slowest part of drawing the list: each answer is kept for its minute)
  let timeMemo = new Map(), timeMin = 0;
  function listTime(ts) {
    const m = minute();
    if (m !== timeMin) { timeMin = m; timeMemo = new Map(); }
    let v = timeMemo.get(ts);
    if (v === undefined) timeMemo.set(ts, v = listTimeNow(ts));
    return v;
  }
  function listTimeNow(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const k = dayKey(d), t = todayKeys();
    if (k === t.today) return fmtTime.format(d);
    if (k === t.yday) return 'Yesterday';
    if (now() - d.getTime() < 6 * 86400000) return fmtWeekday.format(d);
    return fmtDate.format(d);
  }
  function dayLabel(d, k = dayKey(d)) {
    const t = todayKeys();
    if (k === t.today) return 'Today';
    if (k === t.yday) return 'Yesterday';
    // older history goes back years: say which year once it is not this one
    return k.slice(0, 4) === t.today.slice(0, 4) ? fmtDayLong.format(d) : fmtDayLongY.format(d);
  }
  // Re-render guard: true when el already shows `key` (nothing to do).
  function same(el, key) {
    if (!el) return true;
    if (el._k === key) return true;
    el._k = key;
    return false;
  }
  // Puts `want` (an array of nodes) into `box` in that order with as few DOM moves as possible.
  // Nodes already in place are not touched, so media elements keep playing and focus/hover stay.
  function reconcile(box, want) {
    const keep = new Set(want);
    for (let n = box.firstChild; n;) { const nx = n.nextSibling; if (!keep.has(n)) n.remove(); n = nx; }
    let ref = box.firstChild;
    for (const el of want) {
      if (ref === el) { ref = el.nextSibling; continue; }
      box.insertBefore(el, ref);
    }
  }
  function inOrder(box, want) {
    if (box.childNodes.length !== want.length) return false;
    let n = box.firstChild;
    for (const el of want) { if (n !== el) return false; n = n.nextSibling; }
    return true;
  }
  function ago(ts) {
    const s = Math.max(0, (now() - Date.parse(ts)) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
    return fmtDate.format(new Date(ts));
  }
  function dur(ms) {
    const m = Math.max(0, Math.round(ms / 60000));
    if (m < 60) return `${m}m`;
    const hh = Math.floor(m / 60);
    if (hh < 48) return `${hh}h ${String(m % 60).padStart(2, '0')}m`;
    return `${Math.floor(hh / 24)}d ${hh % 24}h`;
  }
  function phoneLabel(contact) {
    const d = String(contact);
    if (d.startsWith('961') && d.length >= 10) return `+961 ${d.slice(3, d.length - 6)} ${d.slice(-6, -3)} ${d.slice(-3)}`;
    return `+${d}`;
  }
  // Lebanese numbers as staff type them: 961 70 123 456 -> 70123456, 961 3 123 456 -> 03123456.
  function localNumber(contact) {
    const d = String(contact || '').replace(/\D/g, '');
    if (!d.startsWith('961')) return d;
    const rest = d.slice(3);
    return rest.length === 7 && rest[0] === '3' ? '0' + rest : rest;
  }
  function copyNumber() {
    const c = S.active && S.active.data ? S.active.data.conv : null;
    if (!c || isSocial(c)) return toast(`${c && isTt(c) ? 'TikTok' : 'Instagram'} chats have no phone number`);
    const n = localNumber(c.contact);
    const done = () => toast(`Copied ${n}`, 'ok');
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(n).then(done, () => toast('Could not copy', 'error'));
    else { const ta = h('textarea', { style: 'position:fixed;opacity:0' }); ta.value = n; document.body.append(ta); ta.select(); try { document.execCommand('copy'); done(); } catch (e) { toast('Could not copy', 'error'); } ta.remove(); }
  }
  const isIg = (c) => c && (c.channel === 'ig' || /^ig_/.test(c.contact || ''));
  const isTt = (c) => c && (c.channel === 'tt' || /^tt_/.test(c.contact || ''));
  const isSocial = (c) => isIg(c) || isTt(c);   // no phone number: no copy / wa.me / subscriptions by number
  const realName = (n) => n && /[\p{L}\p{N}]/u.test(n) ? n : null;
  const displayName = (c) => realName(c.name) || (isTt(c) ? (c.handle ? '@' + c.handle : 'TikTok user') : isIg(c) ? (c.handle ? '@' + c.handle : 'Instagram user') : phoneLabel(c.contact));
  const subtitle = (c) => isTt(c) ? (c.handle ? '@' + c.handle : 'TikTok') : isIg(c) ? (c.handle ? '@' + c.handle : 'Instagram') : phoneLabel(c.contact);

  const AV_COLORS = ['#0ea5e9', '#8b5cf6', '#ec4899', '#f97316', '#14b8a6', '#6366f1', '#84cc16', '#ef4444', '#06b6d4', '#a855f7', '#f59e0b', '#10b981'];
  function avColor(key) { let x = 0; for (const ch of String(key)) x = (x * 31 + ch.charCodeAt(0)) >>> 0; return AV_COLORS[x % AV_COLORS.length]; }
  function initials(c) {
    const n = (c.name || c.handle || '').replace(/[^\p{L}\p{N} ]/gu, '').trim();
    if (!n) return isSocial(c) ? '@' : '#';
    const p = n.split(/\s+/).map((w) => Array.from(w));
    return ((p[0][0] || '') + (p.length > 1 ? p[p.length - 1][0] || '' : '')).toUpperCase();
  }
  function avatar(c, size = '') {
    return h('div', { class: `av ${size}`, style: `background:${avColor(c.contact || c.name)}` }, initials(c),
      size === 'sm' ? null : h('span', { class: `ch ${isTt(c) ? 'tt' : isIg(c) ? 'ig' : 'wa'}`, title: isTt(c) ? 'TikTok' : isIg(c) ? 'Instagram' : 'WhatsApp' }, icon(isTt(c) ? 'tt' : isIg(c) ? 'ig' : 'phone')));
  }

  // Small pills over the bottom of the chat list: one line, at most three, the same words never twice, a click removes one.
  function toastShow(el, ms) {
    const box = $('#toasts');
    for (const x of [...box.children]) if (x._key && x._key === el._key) x.remove();
    const plain = [...box.children].filter((x) => !x.classList.contains('toast-open') && !x.classList.contains('thanks'));
    while (plain.length > 2) plain.shift().remove();
    box.append(el);
    setTimeout(() => el.classList.add('out'), ms);
    setTimeout(() => el.remove(), ms + 250);
  }
  function toast(msg, kind = '') {
    const el = h('div', { class: `toast ${kind}`, role: kind === 'error' ? 'alert' : 'status', title: msg, onclick: () => el.remove() }, msg);
    el._key = `${kind}|${msg}`;
    toastShow(el, kind === 'error' ? 6000 : 1800);
  }
  // A message about ANOTHER chat with an "Open" button. The desk never switches chats by itself: that sent
  // replies typed for one customer into another customer's chat (2026-11-29, ChatGPT link to the wrong person).
  function toastOpen(msg, contact) {
    const el = h('div', { class: 'toast error toast-open', role: 'alert' }, h('span', null, msg),
      h('button', { class: 'btn sm', type: 'button', onclick: () => { el.remove(); openChat(contact); scrollRowIntoView(contact); } }, 'Open'));
    el.title = msg;
    el._key = `open|${contact}|${msg}`;
    toastShow(el, 12000);
  }
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));
  function store(key, val) {
    try {
      if (val === undefined) return JSON.parse(localStorage.getItem(key) || 'null');
      localStorage.setItem(key, JSON.stringify(val));
    } catch (e) { return null; }
    return val;
  }

  // ------------------------------------------------------------------ state

  const S = {
    me: null,
    labels: [], labelById: new Map(), views: [],
    counts: { labels: {}, views: {}, views_unread: {}, sys: {} },
    view: store('desk_view3') || 'unresolved',
    line: store('desk_line') || '',
    channelNames: {},
    moreOpen: store('desk_more') === true,
    q: '',
    chats: [], more: false, loadingMore: false, listSeq: 0,
    active: null,       // { contact, data, customer, draft } (unsent messages: outbox)
    canned: [], closers: [],
    skew: 0,
    details: store('desk_details2') === true,
    notify: store('desk_notify') === true,
    lastLate: 0,
    adminFlags: 0,      // admins: chats the AI check found and nobody answered yet
    metaVer: 0,         // bumps when labels / channel names change (rows and bars show them)
    listHover: false, listScrollAt: 0, listFrozen: false, listSig: null,
    sortOld: store('desk_sort_old') === true,  // list order: oldest message first (the arrow in the list head)
    sounds: store('desk_sounds') !== false,    // sale bell chime
    listPainted: false, listHadRows: false, animRows: false,
    here: new Map(),    // contact -> [{name, typing}]: colleagues who have that chat on screen right now
    kudosSeen: null,    // id of the last thank-you this page knows about (null until the server said)
    kudosToday: 0,      // my thank-yous today (the small number next to "My day")
    radarOpen: null,    // chats waiting in MY Radar (sidebar number; admins: the whole queue)
  };
  const now = () => Date.now() + S.skew;
  const sys = () => S.counts.sys || {};
  const slaMin = () => 10;

  function setMeta(meta) {
    S.labels = meta.labels || [];
    S.views = meta.views || [];
    S.labelById = new Map(S.labels.map((l) => [l.id, l]));
    S.channelNames = meta.channel_names || {};
    S.metaVer++;
  }
  function labelChip(id, xs = true) {
    const l = S.labelById.get(id);
    if (!l) return null;
    return h('span', { class: `chip${xs ? ' xs' : ''}`, style: `--c:${l.color}` }, l.name);
  }

  // Three views: Unresolved (unsolved support + sales not marked complete + everything unread), Sales (every
  // chat labelled sales, whatever its state) and All.
  // Labels and channels below them filter like in BSB. The number is the keyboard shortcut.
  const MAIN_VIEWS = [
    ['unresolved', 'inbox', 'Unresolved', () => S.counts.uncomplete, true, 'Unsolved support chats, sales chats not marked complete, and everything unread. Press V to solve / complete a chat.'],
    ['sales', 'dollar', 'Sales', () => null, false, 'Every chat labelled Sales: open, complete or closed'],
    ['all', 'all', 'All chats', () => null, false, 'Every conversation'],
  ];
  const ALL_VIEWS = MAIN_VIEWS;
  function viewName(v = S.view) {
    if (v === 'unlabelled') return 'No label';
    const sv = ALL_VIEWS.find((x) => x[0] === v);
    if (sv) return sv[2];
    if (/^v\d+$/.test(v)) return (S.views.find((x) => 'v' + x.id === v) || {}).name || 'View';
    if (/^l\d+$/.test(v)) return (S.labelById.get(Number(v.slice(1))) || {}).name || 'Label';
    return 'Inbox';
  }
  function viewCount(v = S.view) {
    const c = S.counts;
    if (v === 'unlabelled') return c.unlabelled;
    const sv = ALL_VIEWS.find((x) => x[0] === v);
    if (sv) return sv[3]();
    if (/^v\d+$/.test(v)) return (c.views || {})[v.slice(1)];
    if (/^l\d+$/.test(v)) return (c.labels || {})[v.slice(1)];
    return null;
  }
  const validView = (v) => ALL_VIEWS.some((x) => x[0] === v) || (/^l\d+$/.test(v) && S.labelById.has(Number(v.slice(1))));

  // Channels = the lines (WhatsApp numbers / BSB channels, Instagram @teshrij, TikTok tt@teshrij), like BSB.
  function lineName(l) {
    const n = (S.channelNames || {})[l];
    if (n) return n;
    if (/^@/.test(l)) return `Instagram ${l}`;
    if (/^tt@/.test(l)) return `TikTok ${l.slice(2)}`;
    if (/^\d{8,}$/.test(l)) return phoneLabel(l);
    return l;
  }
  // Short form for the chat rows: 71 083 892 / @teshrij
  function lineShort(l) {
    const n = (S.channelNames || {})[l];
    if (n) return n.slice(0, 16);
    if (/^@/.test(l)) return l;
    if (/^tt@/.test(l)) return 'TikTok';   // the row has the TikTok note icon; the full name is in the tooltip
    if (/^961\d{7,8}$/.test(l)) { const r = l.slice(3); return r.length === 8 ? `${r.slice(0, 2)} ${r.slice(2, 5)} ${r.slice(5)}` : `0${r.slice(0, 1)} ${r.slice(1, 4)} ${r.slice(4)}`; }
    return l;
  }
  const lineIcon = (l) => icon(/^@/.test(l) ? 'ig' : /^tt@/.test(l) ? 'tt' : 'phone');

  // System label vocabulary
  const PRODUCTS = { gpt: 'ChatGPT', gpt_private: 'ChatGPT private', anghami: 'Anghami', netflix: 'Netflix', shahid: 'Shahid', spotify: 'Spotify', gemini: 'Gemini', capcut: 'CapCut', canva: 'Canva', other: 'Other' };
  const STAGES = { unanswered: 'Unanswered', got_price: 'Got price', waiting_payment: 'Waiting payment', needs_followup: 'Needs follow-up', bought: 'Bought', lost: 'Lost' };
  const GATE_TEXT = {
    // desk v6 Solve (blocked outcomes; the server also sends the full message)
    last_send_failed: 'Your last message was NOT delivered: send it again before solving.',
    promise_open: 'We promised the customer something and have not delivered it.',
    not_support: 'Only support episodes are resolved.',
    not_open: 'This episode is already closed.',
    never_replied: 'Nobody has replied to the customer yet.',
    customer_waiting: "The customer is waiting for an answer: reply first.",
    window_closed: 'The reply window is closed, so no closing message can be sent.',
    customer_quiet: 'The customer has not written in the last 4h (1h at night): V resolves without a message.',
    admin_unsolved: 'An admin marked this chat unsolved. Reply to the customer first.',
  };
  // Still to do: support until solved, sales (and not yet labelled chats) until marked complete.
  const isSalesLike = (t) => !!t && (t.kind === 'sales' || t.kind === 'pending' || t.kind === 'unsure');
  const todo = (t) => !!t && t.status === 'open' && (t.kind === 'support' || (isSalesLike(t) && !t.done_at));
  function waitMs(t) { return t && t.waiting && t.waiting_since ? now() - Date.parse(t.waiting_since) : 0; }
  // System tag: Support (Unsolved / Solved) or Sales. Nothing else.
  function sysBadge(t, big = false) {
    if (!t) return null;
    const cls = big ? 'sys big' : 'sys';
    if (t.kind === 'pending') return h('span', { class: `${cls} k-label`, title: 'The system is labelling this chat' }, icon('help', 'xs'), 'labelling…');
    if (t.kind === 'unsure') return h('span', { class: `${cls} k-label`, title: t.kind_reason || '' }, icon('help', 'xs'), 'Needs label');
    if (t.kind === 'ignore') return h('span', { class: `${cls} k-ignore`, title: t.kind_reason || '' }, 'Ignored');
    if (t.kind === 'support') {
      return t.status === 'open'
        ? h('span', { class: `${cls} k-support`, title: 'Support · unsolved: press V to solve' }, icon('life', 'xs'), 'Support · Unsolved')
        : h('span', { class: `${cls} k-done`, title: t.resolved_by ? `Solved by ${t.resolved_by}` : 'Solved' }, icon('check', 'xs'), 'Support · Solved');
    }
    if (t.kind === 'sales') {
      if (!big || t.status !== 'open') return h('span', { class: `${cls} k-sales` }, icon('dollar', 'xs'), 'Sales');
      return t.done_at
        ? h('span', { class: `${cls} k-done`, title: t.done_by ? `Marked complete by ${t.done_by}` : 'Complete' }, icon('check', 'xs'), 'Sales · Complete')
        : h('span', { class: `${cls} k-sales`, title: 'Sales · not complete: press V when nothing is left to do' }, icon('dollar', 'xs'), 'Sales · Open');
    }
    return null;
  }

  // ------------------------------------------------------------------ presence: "someone is already here"
  // Every boot / inbox / chat answer lists who else has which chat on screen (`here`). It is only
  // information: nothing is blocked. Rows and the chat head are patched in place, so a colleague
  // opening a chat never rebuilds a row or moves the list.

  const HERE_TTL = 30000;
  let hereSig = '', hereAt = 0;
  let serverNew = false;   // the server speaks this release (it sends `here`); older servers keep the new features silent
  const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || '';
  function setHere(list) {
    hereAt = Date.now();
    const map = new Map();
    for (const x of list) {
      if (!x || typeof x.contact !== 'string' || !x.contact || !firstName(x.name)) continue;
      const cur = map.get(x.contact) || [];
      if (!cur.some((y) => y.name === x.name)) cur.push({ name: String(x.name), typing: !!x.typing });
      map.set(x.contact, cur);
    }
    for (const v of map.values()) v.sort((a, b) => (b.typing - a.typing) || a.name.localeCompare(b.name));
    const sigv = JSON.stringify([...map].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
    if (sigv === hereSig) return;
    hereSig = sigv;
    S.here = map;
    paintHere();
  }
  const joinNames = (a) => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
  // "Charbel is here" / "Charbel is replying…" / "Charbel and Joseph are here"
  function hereText(who) {
    const typing = who.filter((x) => x.typing).map((x) => firstName(x.name));
    const rest = who.filter((x) => !x.typing).map((x) => firstName(x.name));
    const part = (names, what) => `${joinNames(names)} ${names.length > 1 ? 'are' : 'is'} ${what}`;
    return [typing.length ? part(typing, 'replying…') : '', rest.length ? part(rest, 'here') : ''].filter(Boolean).join(' · ');
  }
  function hereChip(contact) {
    const who = S.here.get(contact);
    if (!who || !who.length) return null;
    const el = h('span', { class: 'row-here' });
    fillHereChip(el, who);
    return el;
  }
  function fillHereChip(el, who) {
    const text = who.map((x) => firstName(x.name) + (x.typing ? ' ✎' : '')).join(', ');
    if (el.textContent !== text) el.textContent = text;
    el.classList.toggle('typing', who.some((x) => x.typing));
    el.title = `${hereText(who)} (this chat is open on their desk)`;
  }
  const hereRows = new Set();   // contacts whose row carries a chip
  function paintHere() {
    const touch = new Set([...hereRows, ...S.here.keys()]);
    hereRows.clear();
    for (const ct of touch) {
      const who = S.here.get(ct);
      if (who) hereRows.add(ct);
      const el = rowEls.get(ct);
      if (!el) continue;
      const old = el.querySelector('.row-here');
      if (!who) { if (old) old.remove(); continue; }
      if (old) { fillHereChip(old, who); continue; }
      const prev = el.querySelector('.row-prev');
      if (prev) prev.after(hereChip(ct));
    }
    paintHereHead();
  }
  function paintHereHead() {
    const el = document.getElementById('chatHere');
    if (!el) return;
    const who = S.active ? S.here.get(S.active.contact) : null;
    const text = who && who.length ? hereText(who) : '';
    if (el.textContent !== text) el.textContent = text;
    el.hidden = !text;
    el.classList.toggle('typing', !!(who && who.some((x) => x.typing)));
  }
  // nobody refreshed the list for 30 s (offline, tab asleep): stop saying who is where
  setInterval(() => { if (S.here.size && Date.now() - hereAt > HERE_TTL) setHere([]); }, 5000);

  // ------------------------------------------------------------------ thank-yous
  // A customer thanked the person who helped them: one quiet toast for that person, nothing else.
  // The list of quotes lives in My day. Only an id cursor is kept, and only in memory.

  function takeKudos(k, boot) {
    const last = Number(k.last_id) || 0;
    const today = Math.max(0, Number(k.today) || 0);
    S.kudosToday = today;
    // the first answer only sets the starting point: thank-yous from before this page opened are not replayed
    if (boot || S.kudosSeen === null) { S.kudosSeen = Math.max(S.kudosSeen || 0, last); api.setKudos(S.kudosSeen); return; }
    const fresh = (Array.isArray(k.new) ? k.new : []).filter((x) => x && Number(x.id) > S.kudosSeen);
    S.kudosSeen = Math.max(S.kudosSeen, last, ...fresh.map((x) => Number(x.id)));
    api.setKudos(S.kudosSeen);
    fresh.forEach((x, i) => thanksToast(x, today - (fresh.length - 1 - i)));
  }
  function thanksToast(x, nth) {
    const box = $('#toasts');
    if (box.querySelectorAll('.toast.thanks').length >= 2) return;   // never a pile: the rest are in My day
    const text = String(x.text || '').replace(/\s+/g, ' ').trim();
    const who = realName(x.name) || 'A customer';
    const el = h('button', { class: 'toast thanks', type: 'button', title: 'Open this chat', onclick: () => {
      el.remove();
      if (window.DeskMyDay) window.DeskMyDay.close();
      if (window.DeskTeam) window.DeskTeam.close();
      if (window.DeskLeads) window.DeskLeads.close();
      if (x.contact) openChat(String(x.contact));
    } },
      h('span', { class: 'thx-q', dir: 'auto' }, text ? `“${text.length > 140 ? text.slice(0, 139) + '…' : text}”` : 'Thank you'),
      h('span', { class: 'thx-by' }, nth > 0 ? `${who} · your ${ordinal(nth)} thank-you today` : who));
    box.append(el);
    setTimeout(() => el.classList.add('out'), 9000);
    setTimeout(() => el.remove(), 9400);
  }
  // Every answer passes here (see js/api.js). Fields an older server does not send are simply skipped.
  function onAnswer(op, d) {
    if (window.DeskTalk && (op === 'boot' || op === 'inbox')) window.DeskTalk.answer(op, d);   // is the owner talking to the team? (js/talk.js)
    if (op !== 'boot' && op !== 'inbox' && op !== 'chat') return;
    if (Array.isArray(d.here)) { serverNew = true; setHere(d.here); }
    if (op === 'chat' && Array.isArray(d.messages) && d.messages.some((m) => m && m.transcript !== undefined)) serverNew = true;
    if (op !== 'chat' && d.kudos && typeof d.kudos === 'object') takeKudos(d.kudos, op === 'boot');
    if (op === 'inbox' && d.sales && Array.isArray(d.sales.list)) {
      const first = Math.max(1, (Number(d.sales.n) || d.sales.list.length) - d.sales.list.length + 1);
      d.sales.list.forEach((x, i) => setTimeout(() => saleBell(x.contact, { product: x.product, n: first + i }), i * 3400));
    }
  }

  // ------------------------------------------------------------------ boot

  async function start() {
    applyTheme(store('desk_theme'));
    if (C.demo) $('#demoBadge').hidden = false;
    if (!api.hasToken()) return showLogin();
    $('#login').hidden = true;
    $('#app').hidden = false;
    bindUi();
    loadOutbox();
    S.listLoading = true; renderList();
    api.listen(onAnswer);
    DeskPush.listen(onPush, onPushLive);
    // the voice recorder's scripts, ahead of the first mic click
    setTimeout(() => { if (window.DeskVoice && window.DeskVoice.support().engines.includes('wasm')) window.DeskVoice.preload().catch(() => {}); }, 3000);
    try {
      const b = await api.call('boot', { view: /^(all|sales|unresolved|l\d+)$/.test(S.view) ? S.view : 'unresolved', line: S.line || null });
      S.me = b.me;
      if (b.admin) { S.adminFlags = b.admin.flags || 0; S.forwards = b.admin.forwards || 0; }
      if (typeof b.radar === 'number') S.radarOpen = b.radar;
      setMeta(b.meta);
      S.canned = b.canned || [];
      S.closers = b.closers || [];
      S.v6 = b.v6_mode || 'off'; // desk v6: 'live' = V answers with blocked / waiting / promised / solved
      S.skew = b.now ? Date.parse(b.now) - Date.now() : 0;
      renderStaff();
      if (!validView(S.view)) {
        S.view = 'unresolved';
        S.counts = b.counts;
        renderNav();
        await refreshList(true);
      } else {
        applyList(b, true);
      }
    } catch (e) {
      if (e.status === 401) { api.signOut(); return showLogin(e.message); }
      toast(`Could not load: ${e.message}`, 'error');
    }
    if (S.listLoading && !S.chats.length && !S.listErr) { S.listErr = S.me ? null : 'no connection'; renderList(); }
    outboxNotice();
    if (window.DeskDrafts) window.DeskDrafts.start({ h, icon, toast, now, open: (c) => { openChat(c); scrollRowIntoView(c); }, redraw: () => { if (S.chats.length) renderList(); } });   // AI drafts (js/drafts.js)
    const m = location.hash.match(/^#c=([0-9a-z_]+)$/i);
    if (m) openChat(m[1]);
    window.addEventListener('hashchange', () => { const x = location.hash.match(/^#c=([0-9a-z_]+)$/i); if (x) openChat(x[1]); });
    loopList();
    loopChat();
  }

  function showLogin(err) {
    $('#app').hidden = true;
    $('#login').hidden = false;
    $('#loginError').textContent = err && err !== 'Signed out' ? err : '';
    $('#loginForm').onsubmit = async (ev) => {
      ev.preventDefault();
      $('#loginError').textContent = '';
      try {
        await api.signIn($('#loginToken').value);
        location.reload();
      } catch (e) { $('#loginError').textContent = e.status === 401 ? 'This token is not valid or was revoked.' : e.message; }
    };
  }

  function applyTheme(t) {
    if (t === 'dark' || t === 'light') document.documentElement.dataset.theme = t;
    else delete document.documentElement.dataset.theme;
    const dark = t === 'dark' || (!t && matchMedia('(prefers-color-scheme: dark)').matches);
    const b = $('#themeBtn');
    if (b) b.replaceChildren(icon(dark ? 'sun' : 'moon'));
  }

  // ------------------------------------------------------------------ me / team

  function renderStaff() {
    const b = $('#staffBtn');
    const n = S.me ? S.me.name : '…';
    b.replaceChildren(...[h('div', { class: 'av sm', style: `background:${avColor(n)}` }, initials({ name: n })),
      h('span', null, n), S.me && S.me.role === 'admin' ? h('span', { class: 'role' }, 'admin') : null].filter(Boolean));
    $('#bellBtn').replaceChildren(icon(S.notify ? 'bell' : 'belloff'));
    $('#bellBtn').title = S.notify ? 'Alerts on: sound + notification when a support customer waits more than 10 min' : 'Alerts off';
  }
  function openAccount() {
    const isAdmin = S.me && S.me.role === 'admin';
    openModal(h('div', { class: 'sheet narrow' },
      h('div', { class: 'sheet-head' }, h('h3', null, S.me ? S.me.name : 'Account'), h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: closeModal }, icon('x'))),
      h('div', { class: 'sheet-body' },
        h('p', { class: 'hint' }, `Signed in with your personal access token${S.me ? ` (${S.me.role})` : ''}. Everything you do is saved under your name.`),
        h('div', { class: 'menu-list' },
          isAdmin ? h('button', { class: 'btn block', onclick: () => { closeModal(); openTracking(); } }, icon('chart', 'sm'), 'Team & quality') : null,
          isAdmin ? h('button', { class: 'btn block', onclick: openTeam }, icon('team', 'sm'), 'Team & access tokens') : null,
          isAdmin ? h('button', { class: 'btn block', onclick: () => { closeModal(); openManage(); } }, icon('sliders', 'sm'), 'Labels & views') : null,
          isAdmin ? h('button', { class: 'btn block', onclick: () => { closeModal(); openQuickManage(); } }, icon('zap', 'sm'), 'Quick replies') : null,
          isAdmin ? h('button', { class: 'btn block', onclick: () => { closeModal(); openRules(); } }, icon('rules', 'sm'), 'AI rules') : null,
          h('button', { class: 'btn block', onclick: (e) => {
            S.sounds = !S.sounds; store('desk_sounds', S.sounds);
            e.currentTarget.replaceChildren(icon(S.sounds ? 'bell' : 'belloff', 'sm'), S.sounds ? 'Sale bell sound: on' : 'Sale bell sound: off');
            if (S.sounds) chime();
          } }, icon(S.sounds ? 'bell' : 'belloff', 'sm'), S.sounds ? 'Sale bell sound: on' : 'Sale bell sound: off'),
          h('button', { class: 'btn block', onclick: () => { if (confirm('Sign out of the desk on this device?')) { api.signOut(); location.reload(); } } }, icon('logout', 'sm'), 'Sign out')))));
  }
  async function openTeam() {
    let list = [];
    const body = h('div', { class: 'sheet-body' });
    const signLink = (t) => `${location.origin}${location.pathname}#token=${t}`;
    const showToken = (name, token) => openModal(h('div', { class: 'sheet narrow' },
      h('div', { class: 'sheet-head' }, h('h3', null, `Access for ${name}`)),
      h('div', { class: 'sheet-body' },
        h('p', { class: 'hint' }, 'Send this link to them privately (it signs them in on that device). It is shown only once; if it is lost, make a new one.'),
        h('div', { class: 'token-box' }, h('code', null, signLink(token))),
        h('div', { class: 'menu-list' },
          h('button', { class: 'btn', onclick: () => { navigator.clipboard && navigator.clipboard.writeText(signLink(token)); toast('Sign-in link copied'); } }, icon('copy', 'sm'), 'Copy sign-in link'),
          h('button', { class: 'btn', onclick: () => { navigator.clipboard && navigator.clipboard.writeText(token); toast('Token copied'); } }, icon('key', 'sm'), 'Copy token only'))),
      h('div', { class: 'sheet-foot' }, h('button', { class: 'btn primary', onclick: openTeam }, 'Done'))), false);
    const save = async (payload, label) => {
      try {
        const r = await api.call('staff_save', payload);
        list = r.staff;
        if (r.token) return showToken(label, r.token);
        draw();
      } catch (e) { toast(e.message, 'error'); }
    };
    const draw = () => {
      const name = h('input', { type: 'text', placeholder: 'Name, e.g. Jeanpaul', maxlength: 40 });
      const role = h('select', null, h('option', { value: 'staff' }, 'Staff'), h('option', { value: 'admin' }, 'Admin'));
      body.replaceChildren(
        h('p', { class: 'hint' }, 'Each person signs in with their own token. Revoke a token and that person is signed out everywhere at their next click.'),
        h('div', { class: 'team' }, list.map((s) => h('div', { class: `team-row${s.active ? '' : ' off'}` },
          h('div', { class: 'av sm', style: `background:${avColor(s.name)}` }, initials({ name: s.name })),
          h('div', { class: 'team-main' }, h('b', null, s.name), h('span', { class: 'muted' },
            `${s.role} · token …${s.token_hint}${s.last_seen_at ? ' · seen ' + ago(s.last_seen_at) : ' · never used'}${s.active ? '' : ' · revoked'}`)),
          s.active ? [
            h('button', { class: 'btn sm', title: 'Make a new token (the old one stops working)', onclick: () => { if (confirm(`Make a new token for ${s.name}? The old one stops working.`)) save({ id: s.id, new_token: true }, s.name); } }, icon('key', 'sm'), 'New token'),
            h('button', { class: 'btn sm danger', disabled: S.me && s.id === S.me.id, onclick: () => { if (confirm(`Revoke ${s.name}'s access?`)) save({ id: s.id, active: false }); } }, 'Revoke'),
          ] : h('button', { class: 'btn sm', onclick: () => save({ id: s.id, active: true, new_token: true }, s.name) }, 'Restore'))),
        ),
        h('h5', null, 'Add someone'),
        h('div', { class: 'team-add' }, name, role, h('button', { class: 'btn primary', onclick: () => { if (name.value.trim()) save({ name: name.value, role: role.value }, name.value.trim()); } }, icon('plus', 'sm'), 'Create access')));
    };
    openModal(h('div', { class: 'sheet' },
      h('div', { class: 'sheet-head' }, h('h3', null, 'Team & access tokens'), h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: closeModal }, icon('x'))),
      body, h('div', { class: 'sheet-foot' }, h('button', { class: 'btn primary', onclick: closeModal }, 'Done'))), true);
    body.replaceChildren(h('p', { class: 'hint' }, 'Loading…'));
    try { list = await api.call('staff_list'); draw(); } catch (e) { body.replaceChildren(h('p', { class: 'error' }, e.message)); }
  }

  // The admin's tracking panel lives in js/team.js.
  function openTracking(tab) {
    if (!window.DeskTeam) return toast('The team panel did not load; reload the page', 'error');
    window.DeskTeam.open({ h, icon, toast, api, avColor, initials, dur, ago, now, displayName, openChat, TZ, openRadar }, { tab });
  }
  // Radar: every finished chat of the last 24 hours, for everyone to look over (js/radar.js).
  // Admin V = good (gone for everyone); employee V = checked (gone from their own Radar); C = send back.
  function openRadar() {
    if (!window.DeskRadar) return toast('Radar did not load; reload the page', 'error');
    if (!S.me) return;
    closeSide();
    window.DeskRadar.open({ h, icon, toast, api, now, openChat, TZ, me: S.me, onCount: (n) => { S.radarOpen = n; renderNav(); } });
  }
  // AI rules: what every automatic agent does, its switches, limits and today's numbers (js/rules.js). Admins only:
  // the server refuses the data to anyone else, the button is just not drawn for them.
  function openRules() {
    if (!S.me || S.me.role !== 'admin') return;
    if (!window.DeskRules) return toast('The AI rules page did not load; reload the page', 'error');
    closeSide();
    window.DeskRules.open({ h, icon, toast, api, now, TZ, me: S.me });
  }
  // Leads & ads: where leads come from, what a buyer costs per channel and ad, who is waiting (js/leads.js). Admins only.
  function openLeads() {
    if (!S.me || S.me.role !== 'admin') return;
    if (!window.DeskLeads) return toast('The Leads & ads page did not load; reload the page', 'error');
    closeSide();
    try { window.DeskLeads.open({ h, icon, toast, api, now, openChat, TZ, me: S.me }); } catch (e) { toast('Leads & ads could not open; reload the page', 'error'); }
  }
  // Chats the AI follow-up answered because staff took over 3 hours: the owner's list (admins only).
  async function openForwards() {
    if (!S.me || S.me.role !== 'admin') return;
    closeSide();
    const body = h('div', { class: 'sheet-body' }, h('p', { class: 'hint' }, 'Loading…'));
    openModal(h('div', { class: 'sheet' },
      h('div', { class: 'sheet-head' }, h('h3', null, 'Forwarded to you by the AI'), h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: closeModal }, icon('x'))),
      body, h('div', { class: 'sheet-foot' }, h('button', { class: 'btn primary', onclick: closeModal }, 'Done'))), true);
    let items = [];
    const draw = () => {
      if (!items.length) return body.replaceChildren(h('p', { class: 'hint' }, 'Nothing is waiting for you. A chat lands here when the AI had to send the Whish number because nobody answered for over 3 hours.'));
      body.replaceChildren(h('p', { class: 'hint' }, 'The AI sent the Whish number in these chats because nobody answered for over 3 hours. “Seen” removes the red warning for the team.'),
        h('ul', { class: 'fwd-list' }, items.map((x) => h('li', { class: 'fwd' },
          h('div', { class: 'fwd-main' },
            h('b', { dir: 'auto' }, x.name && /[\p{L}\p{N}]/u.test(x.name) ? x.name : /^\d+$/.test(String(x.contact)) ? '+' + x.contact : 'Customer'),
            h('span', { class: 'fwd-meta' }, [`waited ${dur((Number(x.waited_min) || 0) * 60000)}`, x.staff ? `last staff: ${x.staff}` : 'no staff reply', x.created_at ? fmtFull.format(new Date(x.created_at)) : null,
              x.bought ? 'bought since' : null].filter(Boolean).join(' · ')),
            x.customer_line ? h('span', { class: 'fwd-line', dir: 'auto' }, `“${x.customer_line}”`) : null),
          h('div', { class: 'fwd-acts' },
            h('button', { class: 'btn sm', onclick: () => { closeModal(); openChat(String(x.contact)); } }, 'Open chat'),
            h('button', { class: 'btn sm primary', onclick: async (e) => {
              e.target.disabled = true;
              try { await api.call('owner_forward_seen', { id: x.id }); items = items.filter((y) => y.id !== x.id); S.forwards = items.length; renderNav(); draw(); refreshList(); if (S.active) { S.active.srvSig = null; pollChat(); } }
              catch (err) { e.target.disabled = false; toast(`Not saved: ${err.message}`, 'error'); }
            } }, 'Seen'))))));
    };
    try { items = (await api.call('owner_forwards')).items || []; S.forwards = items.length; renderNav(); draw(); }
    catch (e) { body.replaceChildren(h('p', { class: 'error' }, e.message)); }
  }
  // "My day": each person's own numbers, thank-yous and stars (js/myday.js). Private: nobody else's numbers.
  function openMyDay() {
    if (!window.DeskMyDay) return toast('My day did not load; reload the page', 'error');
    if (!S.me) return;
    closeSide();
    window.DeskMyDay.open({ h, icon, api, now, openChat, TZ, me: S.me });
  }
  // A newer desk was published: ask for a reload (old pages miss new features).
  // "Reload now" asks for a fresh copy of the page (?r=<version> in the address, so no cache can answer
  // with the old one) and notes which version it went for. If the page that comes back is still older
  // (the release has not reached this network yet), the bar stays away for VERSION_WAIT_MS instead of
  // coming straight back after every reload. "Later" hides it for the same time.
  const VERSION_WAIT_MS = 20 * 60 * 1000;
  let versionBar = null, versionLater = 0, versionStuckSaid = false;
  function checkVersion() {
    const web = Number(S.counts && S.counts.web) || 0, have = Number(C.version) || 0;
    const hide = () => { if (versionBar) { versionBar.remove(); versionBar = null; } };
    if (!web || !have || web <= have) return hide();
    const tried = store('desk_reload_try');
    if (tried && tried.web === web && Date.now() - tried.at < VERSION_WAIT_MS) {
      if (!versionStuckSaid) { versionStuckSaid = true; api.report('version', 'still old after reload', { have, web }); }
      return hide();
    }
    if (versionBar || Date.now() - versionLater < VERSION_WAIT_MS) return;
    api.report('version', 'bar shown', { have, web });
    versionBar = h('div', { class: 'update-bar', role: 'status' }, h('span', null, 'A new version of the desk is ready.'),
      h('button', { class: 'btn sm primary', type: 'button', onclick: () => {
        if (voice.phase !== 'idle' && !voiceMayLeave()) return;
        store('desk_reload_try', { web, at: Date.now() });
        api.report('version', 'reload', { have, web });
        const go = () => { const u = new URL(location.href); u.searchParams.set('r', String(web)); location.replace(u.href); };
        Promise.race([api.flushDiag(), new Promise((r) => setTimeout(r, 600))]).then(go, go);
      } }, 'Reload now'),
      h('button', { class: 'btn sm ghost', type: 'button', title: 'Ask me again in 20 minutes', onclick: () => { versionLater = Date.now(); hide(); } }, 'Later'));
    document.body.append(versionBar);
  }

  // ------------------------------------------------------------------ sidebar

  function navItem(key, ic, name, n, hot, title, keyHint) {
    return h('button', { class: `nav-item${S.view === key ? ' on' : ''}`, onclick: () => setView(key), title: title ? `${title}${keyHint ? ` (key ${keyHint})` : ''}` : null },
      typeof ic === 'string' ? icon(ic) : ic, h('span', { class: 'lbl' }, name),
      n ? h('span', { class: `n${hot ? ' hot' : ''}` }, n > 999 ? '999+' : n) : null,
      keyHint ? h('kbd', { class: 'nav-key' }, keyHint) : null);
  }
  function renderNav() {
    const c = S.counts;
    const isAdmin = S.me && S.me.role === 'admin';
    if (S.line && c.lines && !c.lines[S.line]) { S.line = ''; store('desk_line', ''); }
    // the sidebar is rebuilt only when something it shows changed (not on every 8 s poll)
    if (same($('#navMain'), JSON.stringify([c.uncomplete, c.labels, c.lines, S.view, S.line, S.metaVer, isAdmin, S.radarOpen, S.kudosToday, S.forwards || 0]))) return;
    // replaceChildren() prints a null argument as the word "null" (staff saw it under My day), so drop empties
    $('#navMain').replaceChildren(...[...MAIN_VIEWS.map(([key, ic, name, n, hot, title], i) => navItem(key, ic, name, n(), hot && n() > 0, title, String(i + 1))),
      h('button', { class: 'nav-item', title: 'Radar: finished chats of the last 24 hours to look over. V marks one checked, C sends it back to Unresolved.', onclick: openRadar },
        icon('radar'), h('span', { class: 'lbl' }, 'Radar'), S.radarOpen ? h('span', { class: 'n' }, S.radarOpen > 999 ? '999+' : S.radarOpen) : null),
      h('button', { class: 'nav-item', title: 'My day: your own numbers, thank-yous and stars. Only you see them. (key M)', onclick: openMyDay }, icon('day'), h('span', { class: 'lbl' }, 'My day'),
        S.kudosToday ? h('span', { class: 'n thx-n', title: `${S.kudosToday} thank-you${S.kudosToday > 1 ? 's' : ''} from customers today` }, `♥ ${S.kudosToday}`) : null,
        h('kbd', { class: 'nav-key' }, 'M')),
      isAdmin ? h('button', { class: 'nav-item', title: 'Who worked when, what they did, and the quality numbers (only admins see this)',
        onclick: () => { closeSide(); openTracking(); } }, icon('chart'), h('span', { class: 'lbl' }, 'Team & quality')) : null,
      isAdmin ? h('button', { class: 'nav-item', title: 'What every automatic agent does: its rules, exact messages, switches, limits and what it did today (only admins see this)',
        onclick: openRules }, icon('rules'), h('span', { class: 'lbl' }, 'AI rules')) : null,
      isAdmin ? h('button', { class: 'nav-item', title: 'Leads & ads: what ads cost, which bring buyers, who is waiting (only admins see this)',
        onclick: openLeads }, icon('leads'), h('span', { class: 'lbl' }, 'Leads & ads')) : null,
      isAdmin && S.forwards ? h('button', { class: 'nav-item', title: 'Chats the AI answered because nobody replied for over 3 hours', onclick: openForwards },
        icon('warn'), h('span', { class: 'lbl' }, 'Forwarded by AI'), h('span', { class: 'n hot' }, S.forwards > 99 ? '99+' : S.forwards)) : null].filter(Boolean));
    // labels: BSB lists every custom label as a filter
    const out = S.labels.map((l) => navItem('l' + l.id, h('span', { class: 'dot', style: `background:${l.color}` }), l.name, (c.labels || {})[l.id], false, `Chats labelled ${l.name}`));
    if (!S.labels.length) out.push(h('p', { class: 'hint', style: 'padding:0 10px' }, isAdmin ? 'No labels yet: add some with the ⚙ button.' : 'No labels yet.'));
    $('#navLabels').replaceChildren(...out);
    // channels (one entry per WhatsApp number / Instagram account)
    const lines = Object.entries(c.lines || {}).sort((x, y) => (y[1].recent - x[1].recent) || (y[1].uncomplete - x[1].uncomplete));
    const chItem = (line, name, n, ic) => {
      const b = h('button', { class: `nav-item${S.line === line ? ' on' : ''}`, title: line ? `Only chats on ${name}` : 'Chats on every channel', onclick: () => setLine(line) },
        ic, h('span', { class: 'lbl' }, name), n ? h('span', { class: 'n' }, n > 999 ? '999+' : n) : null);
      if (line && isAdmin) b.append(h('span', { class: 'nav-edit', role: 'button', title: 'Rename this channel', onclick: (e) => { e.stopPropagation(); renameLine(line); } }, '✎'));
      return b;
    };
    $('#navChannels').replaceChildren(chItem('', 'All channels', null, icon('all')),
      ...lines.map(([line, v]) => chItem(line, lineName(line), v.uncomplete, lineIcon(line))));
    const todo = c.uncomplete || 0;
    document.title = todo ? `(${todo}) Teshrij Desk` : 'Teshrij Desk';
    $('#manageBtn').hidden = !isAdmin;
  }
  function closeSide() { $('#app').classList.remove('side-open'); $('#scrim').hidden = true; }
  // The rows of the lists seen in the last 5 minutes: going back to one shows it at once, the server's answer follows.
  const listCache = new Map();
  const listKey = () => `${S.view}|${S.line}|${S.sortOld ? 1 : 0}`;
  function switchList(change) {
    if (!S.q && S.chats.length && !S.listLoading) listCache.set(listKey(), { at: Date.now(), chats: S.chats, more: S.more });
    change();
    closeSide();
    renderNav();
    const hit = S.q ? null : listCache.get(listKey());
    const ok = hit && Date.now() - hit.at < 5 * 60000;
    S.chats = ok ? hit.chats.filter((x) => !hiding.has(x.contact)) : [];
    S.more = ok ? hit.more : false;
    S.listLoading = !S.chats.length;
    $('#list').scrollTop = 0;
    renderList();
    refreshList(true);
  }
  function setView(key) { switchList(() => { if (S.q) { S.q = ''; $('#search').value = ''; } S.view = key; store('desk_view3', key); }); }
  function setLine(line) { switchList(() => { S.line = line; store('desk_line', line); }); }
  async function renameLine(line) {
    const name = prompt(`Name for ${lineName(line)} (empty = default name):`, (S.channelNames || {})[line] || '');
    if (name === null) return;
    try { setMeta(await api.call('channel_name', { line, name })); renderNav(); renderList(); } catch (e) { toast(e.message, 'error'); }
  }

  // ------------------------------------------------------------------ list

  function listArgs(extra = {}) { return { view: S.view, line: S.line || null, q: S.q, ...extra }; }
  // S.chats is always newest first (the server's order, held still while someone works the list);
  // what the list shows and J/K/V walk through is this, so the arrow only flips the view.
  const ordered = () => (S.sortOld ? S.chats.slice().reverse() : S.chats);
  // The user is "on" the list while the pointer is over it or it was scrolled in the last 4 s.
  const listBusyUser = () => S.listHover || Date.now() - S.listScrollAt < 4000;
  // Stable order: a poll does not shuffle rows the user is looking at. Rows keep their place
  // unless the customer wrote again (then they float up to their time slot, like a new chat);
  // the open chat never moves while it is open; new chats slot in by time. The plain server
  // order (last message first) comes back when nobody is working the list (no chat open,
  // pointer elsewhere).
  function mergeOrder(old, rows) {
    S.listFrozen = false;
    if (!old.length) return rows;
    const act = S.active ? S.active.contact : null;
    if (!act && !listBusyUser()) return rows;
    const fresh = new Map(rows.map((x) => [x.contact, x]));
    const out = [];
    const float = [];
    for (const o of old) {
      const n = fresh.get(o.contact);
      if (!n) { if (o.contact === act) out.push(o); continue; }
      fresh.delete(o.contact);
      if (o.contact !== act && n.last_in_at && n.last_in_at !== o.last_in_at) float.push(n);
      else out.push(n);
    }
    for (const n of rows) if (fresh.has(n.contact)) float.push(n);
    // keep the server's relative order among the floating rows
    const rank = new Map(rows.map((x, i) => [x.contact, i]));
    float.sort((x, y) => rank.get(x.contact) - rank.get(y.contact));
    for (const f of float) {
      const i = out.findIndex((x) => x.contact !== act && x.last_at < f.last_at);
      out.splice(i < 0 ? out.length : i, 0, f);
    }
    S.listFrozen = out.length !== rows.length || out.some((x, i) => x !== rows[i]);
    return out;
  }
  function applyList(b, replace, reset = false) {
    S.listLoading = false; S.listErr = null;
    if (b.counts) S.counts = b.counts;
    if (b.admin) { S.adminFlags = b.admin.flags || 0; S.forwards = b.admin.forwards || 0; }
    if (typeof b.radar === 'number') S.radarOpen = b.radar;
    checkVersion();
    if (b.now) S.skew = Date.parse(b.now) - Date.now();
    // a chat being completed (undo bar showing) is already gone from the list
    const rows = (b.chats || []).filter((x) => !hiding.has(x.contact));
    keepReading(rows, b._asked || 0);
    if (replace) {
      S.listRows = new Set(rows.map((x) => x.contact));   // what the server matched (the open chat is kept in the list even when it does not)
      const keep = S.active ? S.chats.find((x) => x.contact === S.active.contact) : null;
      const old = S.chats;
      S.chats = reset ? rows : mergeOrder(old, rows);
      if (reset) S.listFrozen = false;
      // A refresh asks for every loaded row up to 300. When its answer is full, the rows below its oldest one
      // (pushed down by new chats, or beyond 300) were not re-checked: they stay below instead of vanishing (the
      // list used to jump and load them again). Unresolved never keeps one that is already done.
      if (!reset && rows.length && rows.length >= (b._limit || 60)) {
        const edge = Math.min(...rows.map((x) => Date.parse(x.last_at)));
        const have = new Set(S.chats.map((x) => x.contact));
        for (const o of old) {
          if (Date.parse(o.last_at) >= edge || have.has(o.contact) || hiding.has(o.contact)) continue;
          if (S.view === 'unresolved' && !o.unread && !todo(o.sys)) continue;
          S.chats.push(o); have.add(o.contact);
        }
      }
      if (keep && !S.chats.some((x) => x.contact === keep.contact)) {
        const i = S.chats.findIndex((x) => x.last_at < keep.last_at);
        S.chats.splice(i < 0 ? S.chats.length : i, 0, keep);
      }
      S.more = !S.view.startsWith('sys_') && rows.length >= (b._limit || 60);
    }
    renderNav();
    renderList();
    alertIfLate();
    if (DeskPush.live()) warmSoon();
  }
  // One inbox request at a time: calls made while one is running are folded into one follow-up.
  // poll = a timer refresh: it sends the signature of the list it has, and the server answers
  // "unchanged" (counts only) when the list is the same. Anything the user did asks for the
  // full list (no signature), so it never waits for the next change to show.
  let listBusy = false, listAgain = null, listAt = 0, againTimer = null;
  async function refreshList(reset = false, poll = false) {
    if (listBusy && !reset) { listAgain = listAgain === false ? false : poll; return; }
    const seq = ++S.listSeq;
    listBusy = true;
    // oldest first needs the whole list at once (up to the server's 300), so nothing is missing on top
    // a refresh re-checks every row already loaded (up to the server's 300), so chats that left the list go
    const limit = S.sortOld ? 300 : reset ? 60 : Math.min(300, Math.max(60, S.chats.length));
    // (no signature either when our order was held for the user and could now go back to the server's)
    const thaw = S.listFrozen && !S.active && !listBusyUser();
    const sentSig = poll && !reset && !thaw && S.listSig && S.listSig.limit === limit ? S.listSig.sig : null;
    const askedAt = listAt = Date.now();
    clearTimeout(againTimer);
    try {
      const args = listArgs({ limit });
      // st / cst = the server's stamps of the list and the numbers we show: it checks whether anything changed since,
      // and only then reads them again. A stamp counts only for the very same question (view, line, search, size).
      const key = JSON.stringify(args);
      Object.assign(args, { feed: 1 }, sentSig ? { sig: sentSig } : {}, sentSig && S.listSig.key === key && S.listSig.st ? { st: S.listSig.st } : {},
        S.countsSt && S.counts ? { cst: S.countsSt } : {});
      const b = await api.call('inbox', args);
      if (b.push !== undefined) DeskPush.configure(b.push);
      if (b.cst) S.countsSt = b.cst;
      if (seq !== S.listSeq) return;
      // a message is still on its way into the list (or the numbers are from just before a change): ask once more
      if (b.again > 0) againTimer = setTimeout(() => refreshList(false, true), Math.min(Math.max(b.again, 500), 10000));
      b._limit = limit; b._asked = askedAt;
      S.listQ = args.q;   // the search the rows on screen belong to (Enter in the search box waits for it)
      const same = !!(b.unchanged && sentSig && b.chats == null);
      S.listSig = b.sig ? { sig: b.sig, limit, key, st: b.st || null } : null;
      applyList(b, !same, reset);
      if (S.active && S.active.data) {
        const row = S.chats.find((x) => x.contact === S.active.contact);
        if (row && row.last_at !== S.active.data.conv.last_at) pollChat();
      }
    } catch (e) {
      if (e.status === 401) { if (window.DeskLeads) window.DeskLeads.close(); api.signOut(); return showLogin('Your access was revoked or expired'); }
      if (seq === S.listSeq) {
        $('#viewCount').title = `offline: ${e.message}`;
        if (S.listLoading) { S.listErr = e.message; renderList(); }   // nothing to show yet: say so instead of loading for ever
      }
    } finally {
      if (seq === S.listSeq) {
        listBusy = false;
        if (listAgain !== null) { const p = listAgain; listAgain = null; refreshList(false, p); }
      }
    }
  }
  async function loadMore() {
    if (S.sortOld || !S.more || S.loadingMore || !S.chats.length) return;
    S.loadingMore = true;
    const seq = S.listSeq;
    try {
      const b = await api.call('inbox', listArgs({ before: S.chats[S.chats.length - 1].last_at, limit: 60, counts: false }));
      if (seq !== S.listSeq) return;
      const have = new Set(S.chats.map((x) => x.contact));
      S.chats.push(...(b.chats || []).filter((x) => !have.has(x.contact)));
      S.more = (b.chats || []).length >= 60;
      renderList();
    } catch (e) { toast(e.message, 'error'); } finally { S.loadingMore = false; }
  }
  let listTimer = null;
  function loopList() {
    clearTimeout(listTimer);
    listTimer = setTimeout(async () => { await refreshList(false, true); loopList(); }, document.hidden ? C.pollHiddenMs : DeskPush.live() ? C.pollPushMs : C.pollMs);
  }
  // ---- live push (js/push.js): the server says what changed, the page asks for it at once. Bursts are folded: the first
  // change is fetched immediately, the next ones at most every `gap` ms. A hidden tab keeps to its own slow turns.
  const queued = { list: null, chat: null };
  function soon(what, last, gap, run) {
    if (queued[what]) return;
    const go = () => { queued[what] = null; if (!document.hidden) run(); };
    const wait = last + gap - Date.now();
    if (wait <= 0) go(); else queued[what] = setTimeout(go, wait);
  }
  // push name of a chat -> when it last changed: an answer asked for before that is already old when it arrives
  const pushedAt = new Map();
  let liveSince = 0;
  const outdated = (k, askedAt) => liveSince >= askedAt || (pushedAt.get(k) || 0) >= askedAt;
  function onPush(p) {
    if (Array.isArray(p.c)) {
      for (const k of p.c) { pushedAt.delete(k); pushedAt.set(k, Date.now()); }
      while (pushedAt.size > 300) pushedAt.delete(pushedAt.keys().next().value);
      for (const v of chatCache.values()) if (v.srvSig && p.c.includes(v.srvSig.pushKey)) v.dirty = true;
    }
    if (document.hidden) return;
    if (p.l) soon('list', listAt, 3000, () => refreshList(false, true));
    else if (p.h) soon('list', listAt, 5000, () => refreshList(false, true));
    if (S.active && S.active.pushKey && Array.isArray(p.c) && p.c.includes(S.active.pushKey)) soon('chat', chatAt, 1500, () => pollChat());
  }
  function onPushLive() { liveSince = Date.now(); for (const v of chatCache.values()) v.dirty = true; if (!document.hidden) { soon('list', listAt, 1000, () => refreshList(false, true)); if (S.active) soon('chat', chatAt, 1000, () => pollChat()); } loopList(); }

  function preview(c) {
    const out = c.last_dir === 'Outgoing';
    const text = cleanPreview(c.last_text);
    return h('span', { class: 'row-prev' },
      out ? h('span', { class: 'you' }, c.last_by && S.me && c.last_by !== S.me.name ? `${String(c.last_by).split(' ')[0]}: ` : 'You: ') : null,
      h('span', { class: 'row-prev-t', dir: 'auto' }, text || h('em', null, 'message')));
  }
  function cleanPreview(t) {
    return String(t || '')
      .replace(/^\[Outgoing Message\]$/, 'sent from the BSB app')
      .replace(/^👍 \*Reaction Received\*: (\S+)[\s\S]*/u, 'Reacted $1')
      .replace(/^↩️ \*Reply\*[\s\S]*?📝 \*Reply\*:\s*([\s\S]*?)\s*🔗[\s\S]*$/u, '↩ $1')
      .replace(/\*([^*\n]+)\*/g, '$1').replace(/\s+/g, ' ');
  }
  // List markers: Sales gets its tag; support gets no tag, only a dot while unsolved (green,
  // red once the customer has been waiting more than an hour). Unread keeps its number.
  const LATE_MS = 60 * 60 * 1000;
  function rowDot(c) {
    const unsolved = todo(c.sys);
    const support = unsolved && c.sys.kind === 'support';
    const late = support && c.last_in_at && now() - Date.parse(c.last_in_at) > LATE_MS;
    const why = !unsolved ? '' : !support ? `${c.sys.kind === 'sales' ? 'Sales chat' : 'Not labelled yet'} · not marked complete (V)` : late ? `Unsolved · customer last wrote ${dur(now() - Date.parse(c.last_in_at))} ago` : 'Unsolved support chat';
    if (c.unread) return h('span', { class: `badge-n${late ? ' late' : ''}`, title: why || 'Unread' }, c.unread_n > 99 ? '99+' : c.unread_n || '');
    if (unsolved) return h('span', { class: `badge-n dot${late ? ' late' : ''}`, title: why, 'aria-label': why });
    return null;
  }
  // Everything a row shows, as one string: a row is rebuilt only when this changes.
  function rowKey(c) {
    const unsolved = todo(c.sys);
    const late = unsolved && c.sys.kind === 'support' && c.last_in_at && now() - Date.parse(c.last_in_at) > LATE_MS;
    return JSON.stringify([unsolved, c.name, c.handle, c.channel, c.line, c.last_at, c.last_dir, c.last_by, c.last_text, c.unread, c.unread_n,
      c.sys && c.sys.kind, c.sys && c.sys.status, c.labels, c.last_in_at, listTime(c.last_at), !!late, S.metaVer, S.me && S.me.name, !!c.scheduled, c.fu_alert || '', heldBy(c) || '', c.sys && c.sys.hold ? c.sys.hold.reason || '' : '', v6Key(c), failedCount(c.contact),
      window.DeskWhish ? window.DeskWhish.chipKey(c.pay) : '', window.DeskDrafts ? window.DeskDrafts.markKey(c.contact) : '']);
  }
  // An admin sent this chat back and nobody has replied to the customer since.
  function heldBy(c) {
    const x = c.sys && c.sys.hold;
    return x && !x.replied ? x.by || 'An admin' : null;
  }
  function row(c) {
    const on = S.active && S.active.contact === c.contact;
    const sb = c.sys && c.sys.kind === 'sales' ? sysBadge(c.sys) : null;
    const warn = aiWarning(c);
    const held = aiHold(c.sys && c.sys.hold, warn) ? null : heldBy(c);
    const warnRed = warn && aiSeverity(warn) === 'red';
    return h('li', { class: `row${c.unread ? ' unread' : ''}${on ? ' on' : ''}${held || warnRed ? ' held' : ''}`, dataset: { contact: c.contact } },
      avatar(c),
      h('div', { class: 'row-main' },
        h('div', { class: 'row-top' }, h('span', { class: `row-name${realName(c.name) || isSocial(c) ? '' : ' num'}`, dir: 'auto' }, displayName(c)),
          c.line ? h('span', { class: 'row-line', title: `Channel: ${lineName(c.line)}` }, lineIcon(c.line), rowLine(c.line)) : null,
          h('span', { class: 'row-time', title: fmtFull.format(new Date(c.last_at)) }, listTime(c.last_at))),
        h('div', { class: 'row-mid' }, preview(c), hereChip(c.contact),
          window.DeskWhish ? window.DeskWhish.chip(c.pay) : null,
          window.DeskDrafts ? window.DeskDrafts.mark(c.contact) : null,
          thanked(c) ? h('span', { class: 'row-heart', title: 'The customer said thanks', 'aria-label': 'The customer said thanks' }, '❤️') : null,
          c.scheduled ? h('span', { class: 'row-sched', title: 'An automatic follow-up is scheduled for this chat', 'aria-label': 'Message scheduled' }, icon('clock', 'xs')) : null,
          sb, rowDot(c)),
        held ? h('div', { class: 'row-held', title: `${held} sent this chat back. Reply to the customer before completing it again.` },
          icon('warn', 'xs'), h('b', null, `Sent back by ${held}`), c.sys.hold.reason ? h('span', null, c.sys.hold.reason) : null) : null,
        warn ? h('div', { class: `row-aiwarn${warnRed ? '' : ' grey'}`, role: 'note' }, icon(warnRed ? 'warn' : 'zap', 'xs'), h('b', null, aiWarnText(warn))) : null,
        c.fu_alert || (c.v6 && ((c.v6.alerts || []).length || c.v6.state)) || (c.labels && c.labels.length) || failedCount(c.contact) ? h('div', { class: 'row-chips' },
          failedCount(c.contact) ? h('span', { class: 'fu-chip paid', title: 'A message you wrote here was not sent. Open the chat and press retry.' }, icon('warn', 'xs'), 'Not sent') : null,
          v6Chips(c),
          c.fu_alert === 'says_paid' ? h('span', { class: 'fu-chip paid', title: 'The customer says they paid. Check the payment and activate.' }, icon('warn', 'xs'), 'Says paid')
            : c.fu_alert === 'plan_chosen' ? h('span', { class: 'fu-chip', title: 'The customer chose a plan and is waiting for the payment details.' }, icon('check', 'xs'), 'Ready to pay') : null,
          (c.labels || []).map((id) => labelChip(id))) : null));
  }
  // ---- desk v6: the four alert chips and the waiting / promised markers (server: followup.v6_marks, live mode only).
  // Same chip shapes as before: red = act now (says paid, customer waiting), plain = next step, dashed = parked.
  const V6_ALERT = {
    says_paid: { cls: 'fu-chip paid', ic: 'warn', text: 'Says paid', tip: 'The customer says they paid. Check the payment and activate.' },
    customer_waiting: { cls: 'fu-chip paid', ic: 'clock', text: 'Customer waiting', tip: 'The customer asked something and nobody answered yet.' },
    ready_to_pay: { cls: 'fu-chip', ic: 'check', text: 'Ready to pay', tip: 'The customer chose a plan or asked how to pay and has no payment details yet.' },
    promise_open: { cls: 'fu-chip', ic: 'clock', text: 'Promise open', tip: 'We promised something ("let me check", "code coming") and have not delivered it.' },
  };
  function v6Key(c) { return c.v6 ? JSON.stringify([c.v6.state || '', c.v6.remind_at || '', (c.v6.alerts || []).map((a) => a.kind), c.v6.ai_warning ? [c.v6.ai_warning.text, c.v6.ai_warning.at, c.v6.ai_warning.severity || ''] : 0]) : ''; }
  // v7: the AI follow-up had to send the Whish number because nobody answered a ready-to-pay customer for over 3 hours.
  // The sentence is the owner's and comes from the server word for word (followup.v6_marks, key ai_warning); the fallback
  // is the same sentence, for an answer that carries the mark without its text.
  const AI_WARN_TEXT = 'Answered by AI because you took over 3 hours. Sale almost lost. This chat has been forwarded to owner';
  const aiWarning = (x) => (x && x.v6 && x.v6.ai_warning && typeof x.v6.ai_warning === 'object' ? x.v6.ai_warning : null);
  // Colour by `severity` (work/followup/DESK_CONTRACT.md): 'red' = nobody of ours answered the customer's choice: the owner's
  // sentence, very strong red, the chat is forwarded to the owner. 'grey' = staff did answer, only the number was missing:
  // a small grey staff note, nothing is forwarded and there is nothing to mark as seen. A mark without severity is red
  // (the first version of the contract had none); an unknown value is grey, so the red sentence is never shown untrue.
  const AI_NOTE_TEXT = 'Whish number sent by AI: the customer chose a plan over 3 hours ago and had not received it.';
  const aiSeverity = (w) => (!w || w.severity == null || w.severity === 'red' ? 'red' : 'grey');
  const aiWarnText = (w) => (w && typeof w.text === 'string' && w.text.trim() ? w.text.trim() : aiSeverity(w) === 'red' ? AI_WARN_TEXT : AI_NOTE_TEXT);
  // the hold the engine puts on the same chat repeats the sentence: it is shown once
  const aiHold = (hold, w) => !!(w && aiSeverity(w) === 'red' && hold && (hold.reason === aiWarnText(w) || hold.kind === 'ai_late_whish'));
  function aiWarnLine(w, d) {
    const admin = isAdmin();
    const bits = [w.at ? `AI message sent ${fmtTime.format(new Date(w.at))}` : null, Number(w.waited_min) ? `customer waited ${dur(Number(w.waited_min) * 60000)}` : null,
      w.staff ? `last staff: ${w.staff}` : null].filter(Boolean).join(' · ');
    if (aiSeverity(w) === 'grey') return h('div', { class: 'ai-warn grey', role: 'note' }, icon('zap'),
      h('div', { class: 'ai-warn-b' }, h('b', null, aiWarnText(w)), bits ? h('span', null, bits) : null));
    return h('div', { class: 'ai-warn', role: 'alert' }, icon('warn'),
      h('div', { class: 'ai-warn-b' }, h('b', null, aiWarnText(w)), bits ? h('span', null, bits) : null),
      admin && w.forward_id != null ? h('button', { class: 'btn sm', type: 'button', title: 'You have seen this: remove the warning for the team', onclick: async (e) => {
        e.target.disabled = true;
        try { await api.call('owner_forward_seen', { id: w.forward_id }); S.forwards = Math.max(0, (S.forwards || 0) - 1); renderNav(); if (S.active) { S.active.srvSig = null; pollChat(); } refreshList(); }
        catch (err) { e.target.disabled = false; toast(`Not saved: ${err.message}`, 'error'); }
      } }, 'Seen') : null);
  }
  function v6Marker(x) {
    if (!x || !x.state) return null;
    if (x.state === 'waiting_customer') return h('span', { class: 'sched-chip', title: `Solved as "waiting for the customer"${x.reason ? ': ' + x.reason : ''}. It comes back when they write.` }, icon('clock', 'xs'), 'Waiting');
    if (x.state === 'promised') return h('span', { class: 'sched-chip', title: `We promised something${x.reason ? ': ' + x.reason : ''}. Back to staff at the time shown, or when the customer writes.` },
      icon('clock', 'xs'), x.remind_at ? `Promised · back ${fmtTime.format(new Date(x.remind_at))}` : 'Promised');
    return null;
  }
  function v6Chips(c) {
    if (!c.v6) return null;
    const seen = new Set();
    const chips = (c.v6.alerts || []).filter((a) => V6_ALERT[a.kind] && !seen.has(a.kind) && seen.add(a.kind)).map((a) => {
      const d = V6_ALERT[a.kind];
      return h('span', { class: d.cls, title: a.reason ? `${d.tip} (${a.reason})` : d.tip }, icon(d.ic, 'xs'), d.text);
    });
    return [...chips, v6Marker(c.v6)];
  }
  // The customer's last words are a thank-you or "it works" (and not "ma zabat" / "still not").
  const THANKS_RE = /\b(thanks?|thank you|thx|tnx|merci+|shukran|shokran|tslm|yslmo|yislamo|ysalmo|ya3tik|appreciate|perfect|zabatet|zabat|it works|works now|worked)\b|🙏|❤|♥|😍|🥰|شكرا|يسلمو/iu;
  const NOT_RE = /\b(ma|mesh|mish|msh|not|no|didn'?t|doesn'?t|dont|don'?t|still|ba3d|lesa|bas)\b|\?/i;
  function thanked(c) {
    if (c.last_dir === 'Outgoing') return false;
    const t = cleanPreview(c.last_text);
    return THANKS_RE.test(t) && !NOT_RE.test(t);
  }
  function rowLine(l) { return lineShort(l); }
  function shortLine(l) { const n = (S.channelNames || {})[l]; return n ? n.slice(0, 12) : /^\d{8,}$/.test(l) ? '…' + l.slice(-3) : l.replace(/^Channel /, ''); }
  // Row nodes by contact. The list is patched, never rebuilt: unchanged rows are not touched,
  // changed rows are swapped in place, and the row under the user's eyes stays where it is.
  const rowEls = new Map();
  let moreEl = null, noteEl = null, partyN = 0;
  // Plays a CSS entrance once (moving a node in the DOM would replay it, so the class goes away after).
  function once(el, cls) {
    if (!el) return;
    el.classList.add(cls);
    el.addEventListener('animationend', () => el.classList.remove(cls), { once: true });
    setTimeout(() => el.classList.remove(cls), 1500);
  }
  function rowEl(c) {
    const k = rowKey(c);
    let el = rowEls.get(c.contact);
    if (el && el._k === k) return el;
    const n = row(c);
    n._k = k; n._u = c.unread_n || 0;
    if (S.animRows) {
      if (!el) once(n, 'enter');
      else if ((c.unread_n || 0) > (el._u || 0)) once(n.querySelector('.badge-n'), 'pop');
      const heart = n.querySelector('.row-heart');
      if (heart && !(el && el.querySelector('.row-heart'))) once(heart, 'pop');
    }
    if (el && el.isConnected) el.replaceWith(n);
    rowEls.set(c.contact, n);
    return n;
  }
  // The row to hold still: the open chat if it is on screen, else the first row on screen
  // (only once the list is scrolled; at the very top new chats simply appear above).
  function listAnchor(list, stays) {
    const lt = list.getBoundingClientRect().top, lb = lt + list.clientHeight;
    const act = S.active && rowEls.get(S.active.contact);
    if (act && act.isConnected && stays.has(S.active.contact)) {
      const r = act.getBoundingClientRect();
      if (r.bottom > lt && r.top < lb) return { contact: S.active.contact, top: r.top };
    }
    if (list.scrollTop <= 0) return null;
    for (const el of list.children) {
      const ct = el.dataset.contact;
      if (!ct || !stays.has(ct)) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom > lt) return { contact: ct, top: r.top };
    }
    return null;
  }
  // The number next to the list title: it must match the list. A search shows no number (the list is the
  // results); one channel shows that channel's own count (only Unresolved has one per channel).
  function headCount() {
    if (S.q) return null;
    if (S.line) {
      if (S.view !== 'unresolved') return null;
      const L = (S.counts || {}).lines;
      if (!L) return null;
      return (L[S.line] && L[S.line].uncomplete) || 0;   // a channel missing from the counts has nothing unresolved
    }
    return viewCount();
  }
  function renderListHead() {
    const n = headCount();
    const title = viewName();
    if (same($('#viewTitle'), JSON.stringify([title, n]))) return;
    $('#viewTitle').textContent = title;
    $('#viewCount').textContent = n == null ? '' : n;
    $('#viewCount').hidden = n == null;
  }
  // noAnchor: the change is the user's own (V / undo): rows above stay, rows below slide.
  function renderList(noAnchor = false) {
    renderListHead();
    const hadRows = S.listHadRows;
    S.listHadRows = S.chats.length > 0;
    // BSB-style context: which channel and which view this list is
    if (!same($('#ctxBar'), `${S.line}|${S.metaVer}`)) {
      $('#ctxBar').replaceChildren(
        h('span', { class: 'ctx-part' }, h('span', { class: 'muted' }, 'Channel'), h('b', null, S.line ? lineName(S.line) : 'All channels'),
          S.line ? h('button', { class: 'ctx-x', title: 'Show every channel', 'aria-label': 'Show every channel', onclick: () => setLine('') }, '×') : null));
    }
    const list = $('#list');
    if (!S.chats.length && S.listLoading) {
      rowEls.clear();
      if (same(list, `loading|${S.listErr || ''}`)) return;
      list.replaceChildren(...(S.listErr
        ? [h('li', { class: 'list-empty' }, `Could not load the list: ${S.listErr} `, h('button', { class: 'btn sm', type: 'button', onclick: () => { if (!S.me) return location.reload(); S.listErr = null; renderList(); refreshList(true); } }, 'Try again'))]
        : Array.from({ length: 9 }, () => h('li', { class: 'row-wait', 'aria-hidden': 'true' }, h('i'), h('b'), h('span')))));
      return;
    }
    if (!S.chats.length) {
      const done = S.view === 'unresolved' && !S.q;
      // the user's own V just emptied Unresolved: a small celebration, once
      const party = done && noAnchor && hadRows;
      rowEls.clear();
      if (same(list, `empty|${done}|${!!S.q}|${party ? ++partyN : ''}`)) return;
      if (party) setTimeout(() => { const r = list.getBoundingClientRect(); confetti(r.left + r.width / 2, r.top + 120, 36); }, 60);
      list.replaceChildren(h('li', { class: `list-empty${party ? ' party' : ''}` }, done ? [h('div', { class: 'empty-big' }, '🎉'), h('b', null, 'All resolved'), h('div', { class: 'muted' }, 'Nothing to solve, nothing to complete, nothing unread.')]
        : S.q ? 'Nothing matches your search.' : 'No chats here.'));
      return;
    }
    list._k = null;
    const stays = new Set();
    for (const c of S.chats) if (rowEls.get(c.contact)?.isConnected) stays.add(c.contact);
    // nothing to do? (same rows, same order, same content) -> no DOM writes, no layout reads
    const shown = ordered();
    const fresh = shown.every((c) => { const el = rowEls.get(c.contact); return el && el._k === rowKey(c); });
    if (S.more && !moreEl) moreEl = h('li', { class: 'list-more' }, 'Scroll for more…');
    if (!noteEl) noteEl = h('li', { class: 'list-note' }, 'Oldest first shows the newest 300 chats of this list');
    const head = S.sortOld && S.more ? [noteEl] : [];
    const tail = !S.sortOld && S.more ? [moreEl] : [];
    if (fresh) {
      const want = [...head, ...shown.map((c) => rowEls.get(c.contact)), ...tail];
      if (inOrder(list, want)) return;
    }
    const anchor = noAnchor ? null : listAnchor(list, stays);
    // rows that newly arrive slide in (not a whole page at once: a new view or a page of older chats just appears)
    S.animRows = S.listPainted && !S.loadingMore && shown.filter((c) => !rowEls.has(c.contact)).length <= 3;
    const want = [...head, ...shown.map(rowEl), ...tail];
    S.animRows = false;
    S.listPainted = true;
    reconcile(list, want);
    // forget rows that left the list
    if (rowEls.size > want.length + 50) { const live = new Set(S.chats.map((c) => c.contact)); for (const k of rowEls.keys()) if (!live.has(k)) rowEls.delete(k); }
    if (anchor) {
      const el = rowEls.get(anchor.contact);
      if (el && el.isConnected) {
        const d = el.getBoundingClientRect().top - anchor.top;
        if (Math.abs(d) >= 1) list.scrollTop += d;
      }
    }
  }
  function markActiveRow(contact) {
    for (const el of $('#list').querySelectorAll('.row.on')) if (el.dataset.contact !== contact) el.classList.remove('on');
    const el = contact && rowEls.get(contact);
    if (el) el.classList.add('on');
  }

  // ------------------------------------------------------------------ alerts

  let audioCtx = null;
  function alertIfLate() {
    const late = sys().support_late || 0;
    if (S.notify && late > S.lastLate) {
      try {
        audioCtx = audioCtx || new AudioContext();
        const o = audioCtx.createOscillator(); const g = audioCtx.createGain();
        o.frequency.value = 880; g.gain.value = 0.06; o.connect(g); g.connect(audioCtx.destination);
        o.start(); o.stop(audioCtx.currentTime + 0.18);
      } catch (e) { /* no sound */ }
      if (window.Notification && Notification.permission === 'granted' && document.hidden) {
        new Notification('Teshrij Desk', { body: `${late} support customer${late > 1 ? 's' : ''} waiting more than ${slaMin()} min`, icon: 'img/logo.png', tag: 'desk-late' });
      }
    }
    S.lastLate = late;
  }

  // ------------------------------------------------------------------ chat

  async function openChat(contact) {
    if (!/^([0-9]{6,20}|ig_[0-9]{5,30}|tt_[0-9a-f]{20})$/.test(contact)) return;
    if (S.active && S.active.contact === contact) { showChatPane(); return; }
    if (!voiceMayLeave()) return;
    S.nav = (S.nav || 0) + 1;   // any chat switch (a late search answer must not switch chats after this)
    S.detailsNarrow = false;
    DeskApi.setChat(contact);
    const a = S.active = { contact, data: null, customer: null, draft: (store('desk_drafts') || {})[contact] || '',
      nodes: new Map(), media: new Map(), sig: '', srvSig: null, hist: newHist(), floor: null, ceil: null,
      openedAt: Date.now(), dataAt: 0, synced: false, shown: false, armed: null };
    history.replaceState(null, '', `#c=${contact}`);
    markActiveRow(contact);
    renderChatSkeleton(S.chats.find((x) => x.contact === contact));
    if (window.DeskDrafts) window.DeskDrafts.opened(contact);
    showChatPane();
    hydrate(contact);
    adopt(a);        // seen or fetched ahead: its messages are here already
    gate(a);
    await pollChat(true);
    if (S.active !== a) return;
    warmSoon(120);   // V and J usually go to the next rows: have them ready
  }

  // ---- a chat appears once, complete
  // Opening a chat shows its name at once; the conversation stays covered until everything in view is there: the newest
  // messages, the text of its recent voice notes, its last photos. Then it appears in one go, already at the bottom.
  // Nothing may hold it for long: each part has its own limit, counted from the click or from when the messages arrived,
  // a part that fails counts as done, and scrolling, clicking or sending uncovers it straight away. Whatever comes
  // later fills in where it belongs, as before.
  const GATE = { sync: 900, photo: 1200, voice: 2500, slow: 5000 };
  function gate(a) {
    if (!a || S.active !== a || a.shown) return;
    clearTimeout(a.gateT);
    const t = Date.now(), again = (at) => { a.gateT = setTimeout(() => gate(a), Math.max(15, at - t)); };
    if (!a.data) {
      const late = t - a.openedAt >= GATE.slow;
      if (a.loadErr || late) waitNote(a.loadErr ? 'Could not load this chat. Trying again…' : 'This is taking longer than usual…', a);
      if (!late) again(a.openedAt + GATE.slow);
      return;
    }
    const n = $('#chatWaitNote'); if (n && !same(n, '')) n.replaceChildren();   // the messages are here: whatever it said is over
    const until = [];
    if (!a.synced) until.push(a.openedAt + GATE.sync);                       // an older copy: give the newest messages a moment
    if (voicesWaiting(a)) until.push(a.dataAt + GATE.voice);
    if (photosWaiting(a)) until.push(a.dataAt + GATE.photo);
    const next = until.filter((x) => x > t);
    if (next.length) again(Math.min(...next)); else uncover(a);
  }
  function uncover(a) {
    if (!a || S.active !== a || a.shown || !a.data || !a.painted) return;   // (never from inside its own first drawing)
    a.shown = true;
    clearTimeout(a.gateT);
    const box = $('#msgs');
    if (box && !a.ceil) { box.scrollTop = box.scrollHeight; box._stick = true; }
    $('#chat').classList.remove('loading');
    $('#chat').removeAttribute('aria-busy');
    seen(a);
    const early = a.sendOnLoad; a.sendOnLoad = '';   // Enter was pressed before the chat was here: exactly that text goes out, or nothing
    if (early && $('#reply') && $('#reply').value.trim() === early && windowInfo(a.data.conv).open) sendReply();
  }
  // read = on screen, with the newest messages
  function seen(a) {
    if (a && S.active === a && a.shown && a.synced && a.data.conv.unread && !document.hidden && !reading.has(a.contact)) markRead(a.contact);
  }
  function waitNote(text, a) {
    const n = $('#chatWaitNote');
    if (!n || same(n, text)) return;
    n.replaceChildren(text, ' ', h('button', { class: 'btn sm', type: 'button', onclick: () => { a.loadErr = false; a.again = a.busy; pollChat(true); n.replaceChildren('Trying again…'); n._k = null; } }, 'Try now'));
  }
  // the voice notes the desk writes out by itself, among the newest messages
  const recentVoices = (d) => d.messages.slice(-25).filter((m) => isVoiceIn(m) && trStored(m) && now() - Date.parse(m.ts) < TR_AUTO_MS);
  const trOpen = (m) => { const t = transcripts.get(m.id); return typeof m.transcript !== 'string' && (!t || t.state === 'loading'); };
  const voicesWaiting = (a) => serverNew && recentVoices(a.data).some(trOpen);
  // the photos of the last screenful (the box is laid out while it is covered, so they load)
  function photosWaiting(a) {
    const box = $('#msgs');
    if (!box) return false;
    const top = box.scrollHeight - box.clientHeight * 1.5;
    return [...box.querySelectorAll('img.media-img')].slice(-8).some((x) => {
      if (x.complete || !x.isConnected || x.closest('.msg').offsetTop < top) return false;
      if (!x._gate) { x._gate = true; x.loading = 'eager'; for (const ev of ['load', 'error']) x.addEventListener(ev, () => gate(S.active)); }
      return true;
    });
  }
  // the copy of this chat fetched ahead or seen before
  function adopt(a) {
    const hit = chatCache.get(a.contact);
    if (!hit || a.data || Date.now() - hit.at > (hit.hist && hit.hist.extended ? 15 : 10) * 60000) return;
    a.data = hit.d; a.dataAt = Date.now(); a.sig = hit.sig; a.srvSig = hit.srvSig; a.pushKey = hit.srvSig && hit.srvSig.pushKey; a.loaded = hit.d.messages.length;
    if (hit.hist) { a.hist.hits = hit.hist.hits; a.hist.extended = hit.hist.extended; }
    if (hit.armed !== undefined) a.armed = hit.armed;
    a.synced = cacheFresh(a.contact, hit);
    renderChat(true);   // (openChat looks at the gate next)
  }
  // Recently loaded chats (last payload per contact), for instant J/K/V.
  const chatCache = new Map();
  function cachePut(contact, d, sigv, srvSig = null, hist = null) {
    chatCache.delete(contact);
    chatCache.set(contact, { d, sig: sigv, srvSig, at: Date.now(), hist: hist && { hits: hist.hits, extended: hist.extended } });
    if (chatCache.size > 30) chatCache.delete(chatCache.keys().next().value);
    // long histories take memory: keep the two most recent
    const big = [...chatCache.entries()].filter(([, v]) => v.hist && v.hist.extended);
    for (const [k] of big.slice(0, Math.max(0, big.length - 2))) chatCache.delete(k);
  }
  // Is this copy what the server would answer now? With the live push connected: yes, until the push names the chat.
  // Without it only for a few seconds. The list knows the newest message too.
  function cacheFresh(contact, hit) {
    if (!hit || hit.dirty) return false;
    const row = S.chats.find((x) => x.contact === contact);
    if (row && hit.d.conv.last_at !== row.last_at) return false;
    return Date.now() - hit.at < (DeskPush.live() && hit.srvSig && hit.srvSig.pushKey ? 5 * 60000 : 20000);
  }
  const prefetching = new Set();
  const ahead = { times: [], last: new Map(), fails: 0, holdUntil: 0 };
  async function prefetchChat(contact, next = false) {
    const hit = chatCache.get(contact);
    if (document.hidden || prefetching.has(contact) || prefetching.size >= 2 || (S.active && S.active.contact === contact)) return;
    if (hit && (cacheFresh(contact, hit) || (hit.hist && hit.hist.extended))) { warmParts(contact, hit); return; }
    const askedAt = Date.now();
    // Only a head start, so it never costs the server much: not at all for a while after a failure (1 min, then 2, 4… up to
    // 10), the same chat at most every 30 s, at most 24 a minute (the very next row
    // always: it is opened as fast as somebody presses V anyway).
    if (askedAt < ahead.holdUntil || askedAt - (ahead.last.get(contact) || 0) < 30000) return;
    ahead.times = ahead.times.filter((t) => askedAt - t < 60000);
    if (ahead.times.length >= 24 && !next) return;
    ahead.times.push(askedAt);
    ahead.last.delete(contact); ahead.last.set(contact, askedAt);
    if (ahead.last.size > 60) ahead.last.delete(ahead.last.keys().next().value);
    prefetching.add(contact);
    try {
      // the copy we have is named, so the server can answer "unchanged" from its cheap check
      const old = hit && hit.srvSig && hit.srvSig.sig ? hit.srvSig : null, limit = old ? old.limit : 80;
      const d = await api.call('chat', { contact, limit, ...(old ? { sig: old.sig, ...(old.st ? { st: old.st } : {}) } : {}) });
      ahead.fails = 0;
      const { st, push_k: pushKey, sale_armed: armed } = d; delete d.st; delete d.push_k; delete d.sale_armed;
      if (d.unchanged) {
        if (!old || chatCache.get(contact) !== hit) return;
        hit.at = Date.now(); hit.dirty = outdated(old.pushKey, askedAt);
        if (st) hit.srvSig = { ...old, st };
        if (askedAt > (rang.get(contact) || 0)) hit.armed = armed;
        return;
      }
      if (!d.conv || !Array.isArray(d.messages)) return;
      d.more = !!d.more || d.messages.length >= limit;
      const a = S.active;
      if (a && a.contact === contact && a.data) return;          // opened meanwhile and already loaded: its own copy is newer
      cachePut(contact, d, sig(d), d.sig ? { sig: d.sig, limit, st, pushKey } : null);
      const mine = chatCache.get(contact);
      if (rang.has(contact) ? askedAt > rang.get(contact) : true) mine.armed = armed;
      mine.dirty = outdated(pushKey, askedAt);
      if (a && a.contact === contact) { adopt(a); gate(a); } else warmParts(contact, mine);
    } catch (e) { ahead.holdUntil = Date.now() + Math.min(600000, 60000 * 2 ** ahead.fails++); trAhead.length = 0; }
    finally { prefetching.delete(contact); }
  }
  const warmPics = new Map();   // link -> the photo itself, loaded ahead; the bubble uses this very element
  // the slow parts of a chat fetched ahead: the text of its recent voice notes, its last photos
  function warmParts(contact, hit) {
    if (hit.warm) return;
    hit.warm = true;
    for (const m of hit.d.messages.slice(-10)) {
      const src = api.mediaSource(m);
      if (!src || !/image|sticker/i.test(m.media_type || '')) continue;
      if (warmPics.has(src.url)) continue;
      const im = new Image(); im.referrerPolicy = 'no-referrer'; im.src = src.url;
      warmPics.set(src.url, im);
      if (warmPics.size > 40) warmPics.delete(warmPics.keys().next().value);
    }
    if (serverNew) for (const m of recentVoices(hit.d).reverse()) if (trOpen(m)) trAhead.push({ contact, id: m.id });
    while (trAhead.length > 8) trAhead.shift();
    trPump();
  }
  // The next two rows below the open chat (or the first two), only while somebody is at the desk.
  let warmTimer = null, usedAt = Date.now();
  for (const ev of ['pointermove', 'pointerdown', 'keydown']) window.addEventListener(ev, () => { usedAt = Date.now(); }, { passive: true, capture: true });
  function warmSoon(ms = 1500) {
    clearTimeout(warmTimer);
    warmTimer = setTimeout(() => {
      if (document.hidden || Date.now() - usedAt > 120000) return;
      const L = ordered(), i = S.active ? L.findIndex((x) => x.contact === S.active.contact) : -1;
      L.slice(i + 1, i + 3).forEach((x, k) => prefetchChat(x.contact, k === 0));
    }, ms);
  }
  function showChatPane() { $('#app').classList.add('chat-open'); }
  let leftAt = null;   // the chat just left (U, Esc) and its place in the list: J goes on from there
  function closeChat() {
    if (!voiceMayLeave()) return;
    if (S.active) leftAt = { contact: S.active.contact, i: ordered().findIndex((x) => x.contact === S.active.contact), key: listKey() };
    S.nav = (S.nav || 0) + 1;
    S.active = null;
    DeskApi.setChat(null);
    if (window.DeskDrafts) window.DeskDrafts.closed();
    history.replaceState(null, '', location.pathname + location.search);
    $('#app').classList.remove('chat-open');
    const chat = $('#chat');
    chat.className = 'chat-pane empty';
    chat.removeAttribute('aria-busy');
    chat.replaceChildren(...emptyChat());
    $('#details').hidden = true;
    $('#details')._k = null;
    markActiveRow(null);
  }
  function emptyChat() {
    const k = (key, what) => h('div', { class: 'ek' }, h('kbd', null, key), h('span', null, what));
    return [h('div', { class: 'chat-empty' },
      h('div', { class: 'chat-empty-ic' }, icon('chat')),
      h('h3', null, 'Open a chat to start'),
      h('p', { class: 'muted' }, 'Work down ', h('b', null, 'Unresolved'), ': unsolved support, sales chats not yet complete, and everything unread. Reply, then press ', h('kbd', null, 'V'), ': it solves a support chat (the AI sends a fitting closing message if the customer wrote recently) and marks a sales chat complete.'),
      h('div', { class: 'empty-keys' }, k('J', 'next chat'), k('K', 'previous'), k('V', 'solve / complete'), k('R', 'reply'), k('L', 'labels'), k('U', 'unread'), k('/', 'search'), k('?', 'all shortcuts')),
      h('button', { class: 'btn', onclick: () => { const f = ordered()[0]; if (f) openChat(f.contact); } }, 'Open the first chat', h('kbd', null, 'J')))];
  }

  // contact -> what the user just did to its unread mark. A list asked for before the server knew still says the old thing.
  const reading = new Map();
  function keepReading(rows, askedAt) {
    for (const [c, m] of reading) if (askedAt >= m.doneAt) reading.delete(c);
    for (const x of rows) { const m = reading.get(x.contact); if (m && !!x.unread !== m.unread && (x.last_in_at || '') <= m.last) {   // (a newer message is really unread)
      x.unread = m.unread; x.unread_n = m.unread ? Math.max(1, x.unread_n || 0) : 0; } }
  }
  async function markRead(contact, unread = false) {
    const r = S.chats.find((x) => x.contact === contact);
    const was = r && [r.unread, r.unread_n];
    const conv = S.active && S.active.contact === contact && S.active.data ? S.active.data.conv : null;
    const mark = { unread, doneAt: Infinity, last: (r && r.last_in_at) || '' };
    reading.set(contact, mark);
    if (r) { r.unread = unread; r.unread_n = unread ? Math.max(1, r.unread_n || 0) : 0; renderList(); }
    if (conv && !unread) conv.unread = false;
    try {
      await api.call('read', { contact, unread });
      mark.doneAt = Date.now();
      refreshList();
    } catch (e) { // back as it was; the next look at the chat tries again
      if (reading.get(contact) !== mark) return;
      reading.delete(contact);
      if (r) { [r.unread, r.unread_n] = was; renderList(); }
      if (conv && !unread) conv.unread = true;
      S.listSig = null; refreshList();   // the row may have been replaced meanwhile: take the server's word
      if (unread) toast('Could not mark as unread', 'error');
    }
  }

  let chatTimer = null;
  function loopChat() {
    clearTimeout(chatTimer);
    chatTimer = setTimeout(async () => { if (S.active && !document.hidden && chatDue()) await pollChat(); loopChat(); }, C.threadPollMs);
  }
  // With the push connected a chat is asked for when it changes. It still gets its own turn every 4 s while somebody types
  // here or a colleague has the same chat open ("… is replying" must come and go as fast as before), else every 30 s.
  let chatAt = 0, typedHereAt = 0;
  function chatDue() {
    if (api.isTyping()) typedHereAt = Date.now();
    return !DeskPush.live() || !S.active.data || !S.active.srvSig || Date.now() - typedHereAt < 10000 || S.here.has(S.active.contact) || Date.now() - chatAt >= C.threadPushMs - 2000;
  }
  // Signature of a chat payload without the media links: signed links change on every request,
  // which must not count as "the chat changed".
  // (`now` and the server's `sig` differ per response too.)
  const sig = (d) => JSON.stringify(d, (k, v) => (k === 'now' || k === 'sig' ? undefined
    : typeof v === 'string' && (k === 'media' || k === 'media_raw' || k === 'url') ? 1 : v));
  async function pollChat(first = false) {
    const a = S.active;
    if (!a || a.busy) return; // busy is per chat: a slow poll of the previous chat never blocks the next one
    a.busy = true;
    const askedAt = chatAt = Date.now();
    try {
      // The poll refreshes only the newest messages; older ones loaded by scrolling up stay (see mergeWindow).
      // (Asking for everything loaded used to cut the chat back to the server's 300 maximum every 4 s.)
      const limit = a.hist.extended ? POLL_WINDOW : Math.min(300, Math.max(80, a.loaded || 0));
      // the server's signature of what we show: it answers {unchanged} when nothing changed
      const sent = a.data && a.srvSig && a.srvSig.limit === limit ? a.srvSig.sig : null;
      const d = await api.call('chat', { contact: a.contact, limit, ...(sent ? { sig: sent, ...(a.srvSig.st ? { st: a.srvSig.st } : {}) } : {}) });
      const { st, push_k: pushKey, sale_armed: armed } = d;   // the server's stamp, the push's name of this chat, a sale waiting for its account: not part of its content
      delete d.st; delete d.push_k; delete d.sale_armed;
      if (S.active !== a) return;
      if (armed !== undefined && askedAt > (rang.get(a.contact) || 0)) a.armed = armed;   // (an answer from before the bell rang does not arm it again)
      a.loadErr = false;
      if (pushKey) a.pushKey = pushKey;
      if (d.now) S.skew = Date.parse(d.now) - Date.now();
      if (d.unchanged) {
        if (sent && a.data) { if (st && a.srvSig && a.srvSig.sig === d.sig) a.srvSig = { ...a.srvSig, st }; const hit = chatCache.get(a.contact); if (hit) { hit.at = Date.now(); hit.dirty = outdated(a.pushKey, askedAt); } a.synced = true; return; }
        a.srvSig = null; return; // unexpected: ask for the full chat next time
      }
      if (!d || !d.conv || !Array.isArray(d.messages)) { a.srvSig = null; return; }
      a.srvSig = d.sig ? { sig: d.sig, limit, st, pushKey } : null;
      const s = sig(d);
      const prev = a.data;
      const changed = !prev || s !== a.sig;
      // the window is full: there may be more before it, even when the server's "more" missed a same-second tie
      d.more = !!d.more || d.messages.length >= limit;
      a.data = mergeWindow(a, prev, d);
      a.synced = true;
      if (!prev) a.dataAt = Date.now();
      a.sig = s;
      a.loaded = a.data.messages.length;
      cachePut(a.contact, a.data, s, a.srvSig, a.hist);
      chatCache.get(a.contact).dirty = outdated(a.pushKey, askedAt);
      const row0 = S.chats.find((x) => x.contact === a.contact);
      if (row0) { row0.sys = d.thread; row0.labels = d.conv.labels; }
      if (!prev) renderChat(true);
      else if (changed) {
        const newIn = d.messages.length && d.messages.at(-1).id !== prev.messages.at(-1)?.id && d.messages.at(-1).dir === 'Incoming';
        const box0 = $('#msgs');
        if (newIn && box0 && (!box0._stick || a.ceil)) {
          const was = prev.messages.length ? tsOf(prev.messages[prev.messages.length - 1]) : 0;
          a.unseen = (a.unseen || 0) + d.messages.filter((m) => m.dir === 'Incoming' && tsOf(m) > was).length;
        }
        renderHead(); renderSysbar(); renderLabelbar(); renderMessages(false); renderComposerState(); renderDetails();
        if (newIn && !document.hidden && a.shown) markRead(a.contact);
      } else noteMedia(d);
    } catch (e) {
      chatAt = 0;   // ask again at the next 4 s turn
      if (e.status === 404 && first) { if (S.active === a) { toast('Chat not found', 'error'); closeChat(); } }
      else if (!a.data) a.loadErr = true;
    } finally {
      a.busy = false;
      if (a.again && !a.data && S.active === a) { a.again = false; pollChat(true); }   // "Try now" pressed while this one was failing
      gate(a); seen(a);
    }
  }

  function renderChatSkeleton(c) {
    const chat = $('#chat');
    chat.className = 'chat-pane loading';
    chat.setAttribute('aria-busy', 'true');
    chat.replaceChildren(
      h('header', { class: 'chat-head', id: 'chatHead' }),
      h('div', { class: 'sysbar', id: 'sysbar', 'aria-label': 'System label' }),
      h('div', { class: 'labelbar', id: 'labelbar', role: 'toolbar', 'aria-label': 'Your labels' }),
      h('div', { class: 'hist-float', id: 'histFloat', role: 'status', 'aria-live': 'polite' }),
      h('div', { class: 'msgs', id: 'msgs' }),
      h('div', { class: 'chat-wait', id: 'chatWait' }, h('div', null, h('p', { id: 'chatWaitNote' }), ...['in', 'out', 'in', 'in', 'out', 'in'].map((x) => h('i', { class: x })))),
      h('div', { class: 'jump-float', id: 'jumpFloat' }),
      h('div', { class: 'composer-wrap', id: 'composerWrap' }));
    const box = $('#msgs');
    box._stick = true;
    // pictures, voice players and transcripts that grow after they are drawn must not move what you read
    box._sizes = typeof ResizeObserver === 'function' ? new ResizeObserver((es) => holdView(box, es)) : null;
    // somebody who scrolls or clicks into a covered chat wants to see what is there
    for (const ev of ['wheel', 'pointerdown', 'touchstart']) for (const x of [box, $('#chatWait')]) x.addEventListener(ev, () => uncover(S.active), { passive: true });
    box.addEventListener('scroll', () => { box._stick = !(S.active && S.active.ceil) && nearBottom(box); histScroll(box); }, { passive: true });
    // already at the top (or a chat too short to scroll): a wheel / swipe upwards counts as reaching the top
    // one swipe of a trackpad sends many wheel events: only the first of a gesture counts
    box.addEventListener('wheel', (e) => {
      const t = Date.now(), fresh = t - (box._wheelAt || 0) > 450;
      box._wheelAt = t;
      if (fresh && e.deltaY < 0 && box.scrollTop <= 2) histTop(box);
    }, { passive: true });
    let touchY = null;
    box.addEventListener('touchstart', (e) => { touchY = e.touches[0] ? e.touches[0].clientY : null; }, { passive: true });
    box.addEventListener('touchmove', (e) => {
      if (touchY != null && e.touches[0] && e.touches[0].clientY - touchY > 40 && box.scrollTop <= 2) { touchY = null; histTop(box); }
    }, { passive: true });
    $('#details')._k = null;
    if (c) { S.active.data = null; renderHead(c); renderLabelbar(c); }
    renderComposer();
  }
  function renderChat(scroll) {
    renderHead(); renderSysbar(); renderLabelbar(); renderMessages(scroll); renderComposerState(); renderDetails();
  }

  function windowInfo(c) {
    const ends = c.window_ends ? Date.parse(c.window_ends) : NaN;
    const left = Number.isFinite(ends) ? ends - now() : -1;
    // TikTok: also closed once 10 of our messages went out after the customer's last one (the chat answer counts them)
    const tt = isTt(c) && S.active && S.active.contact === c.contact && S.active.data ? S.active.data.tt : null;
    const cap = !!(tt && tt.sent >= tt.max);
    return { open: left > 30000 && !cap, left, cap, tt };
  }
  const TT_RULE = 'TikTok allows replies within 48 hours of the customer’s last message, at most 10 messages';
  function closedText(c, w) {
    if (isTt(c)) return w.cap ? `TikTok allows at most ${w.tt.max} messages after the customer’s last message. Wait for the customer to write again.`
      : 'TikTok allows replies only within 48 hours of the customer’s last message.';
    return isIg(c) ? 'Instagram only allows replies within 7 days of the customer’s last message.' : 'The 24h WhatsApp window is closed. Only an approved template can be sent now (from BSB).';
  }
  function renderHead(c0) {
    const c = c0 || (S.active && S.active.data && S.active.data.conv);
    if (!c) return;
    const w = windowInfo(c);
    if (same($('#chatHead'), JSON.stringify([c.contact, c.name, c.handle, c.channel, c.line, c.last_in_at, w.open, w.open ? dur(w.left) : 0, w.tt ? w.tt.sent : null, detailsOn(), S.metaVer, isAdmin()]))) return;
    let win;
    if (!c.last_in_at) win = h('span', { class: 'win closed', title: 'The customer has never written' }, icon('lock'), h('span', { class: 'wtxt' }, 'No window'));
    else if (!w.open) win = h('span', { class: 'win closed', title: isTt(c) ? (w.cap ? closedText(c, w) : TT_RULE) : isIg(c) ? 'Instagram allows replies up to 7 days after the last customer message' : 'WhatsApp allows free replies up to 24h after the last customer message' }, icon('lock'), h('span', { class: 'wtxt' }, 'Window closed'));
    else win = h('span', { class: `win${w.left < 4 * 3600000 ? ' warn' : ''}`, title: isTt(c) ? `Time left to reply. ${TT_RULE}${w.tt ? ` (${w.tt.sent} sent)` : ''}` : 'Time left to reply' }, icon('clock'), h('span', { class: 'wtxt' }, `${dur(w.left)} left`));
    $('#chatHead').replaceChildren(
      h('button', { class: 'icon-btn back-btn', 'aria-label': 'Back to chats', onclick: closeChat }, icon('back')),
      avatar(c),
      h('div', { class: 'chat-who' },
        h('div', { class: 'chat-name' }, displayName(c)),
        h('div', { class: 'chat-sub' }, h('span', null, subtitle(c)),
          !isSocial(c) ? h('button', { class: 'copy-num', title: `Copy ${localNumber(c.contact)} (N)`, 'aria-label': 'Copy number', onclick: copyNumber }, icon('copy', 'xs'), 'Copy', h('kbd', { class: 'mini' }, 'N')) : null,
          h('span', { class: 'chat-here', id: 'chatHere', role: 'status', hidden: true }),
          c.line ? h('span', { class: 'chan-badge', title: 'Channel this chat is on' }, lineIcon(c.line), lineName(c.line)) : null)),
      win,
      h('div', { class: 'chat-actions' },
        isAdmin() ? h('button', { class: 'icon-btn praise-btn', title: 'Well handled (G): leaves a star in this chat for the team. The customer never sees it. Shift+G adds a note.', 'aria-label': 'Mark this chat as well handled',
          onclick: (e) => praiseChat(e.shiftKey) }, icon('star')) : null,
        h('button', { class: 'icon-btn', title: 'Keyboard shortcuts (?)', 'aria-label': 'Keyboard shortcuts', onclick: openHelp }, icon('help')),
        h('button', { class: `icon-btn${detailsOn() ? ' on' : ''}`, title: 'Contact details (C)', 'aria-label': 'Contact details', onclick: toggleDetails }, icon('panel'))));
    paintHereHead();
  }
  // The one big action, like BSB's "Mark complete": V = resolve.
  function completeButton() {
    const row = S.active && !S.active.data ? S.chats.find((x) => x.contact === S.active.contact) : null;
    const t = S.active && S.active.data ? S.active.data.thread : row ? row.sys : null;   // while it loads: what the list knows
    if (t && t.kind === 'support' && t.status === 'resolved') {
      return h('button', { class: 'btn sm', title: 'Solved. Reopen it?', onclick: () => reopen(t) }, icon('check', 'sm'), 'Reopen');
    }
    if (t && t.status === 'open' && isSalesLike(t) && t.done_at) {
      return h('button', { class: 'btn sm', title: `Marked complete${t.done_by ? ' by ' + t.done_by : ''}. Put it back in Unresolved?`, onclick: () => reopen(t) }, icon('check', 'sm'), 'Complete · Reopen');
    }
    const support = t && t.kind === 'support' && t.status === 'open';
    const sales = todo(t) && !support;
    return h('button', { class: `btn sm ${support || sales ? 'primary' : ''}`, id: 'completeBtn',
      title: support ? 'Solve (V). Sends an AI-picked closing message only if the customer wrote in the last 4h (1h from 11pm to 7am).'
        : sales ? 'Mark complete (V): nothing is left to do for now. No message is sent. It comes back when the customer writes again.' : 'Mark done: it leaves Unresolved (V)',
      onclick: completeChat }, icon('check', 'sm'), support ? 'Solve' : sales ? 'Complete' : 'Done', h('kbd', null, 'V'));
  }
  function markUnreadAndLeave() {
    if (!S.active) return;
    const ct = S.active.contact;
    markRead(ct, true); closeChat(); toast('Marked as unread');
  }

  // ---- system label bar (episode)

  function renderSysbar() {
    const bar = $('#sysbar');
    if (!bar || !S.active || !S.active.data) return;
    const d = S.active.data;
    const t = d.thread;
    // Rebuilt only when the episode / gate changed, or once a minute for the "x min ago" texts
    // (but not while the product menu is open: rebuilding would close it).
    const dataKey = JSON.stringify([t, d.gate, S.closers.length, aiWarning(d) ? aiWarnText(aiWarning(d)) : 0]);
    if (bar._k === `${dataKey}|${minute()}`) return;
    if (bar._k && bar._k.startsWith(dataKey + '|') && bar.contains(document.activeElement)) return;
    bar._k = `${dataKey}|${minute()}`;
    if (!t || (t.status === 'closed' && t.kind !== 'support')) {
      bar.className = 'sysbar quiet';
      bar.replaceChildren(h('span', { class: 'sys-title' }, 'System'), h('span', { class: 'muted' }, t ? 'Earlier episode closed; a new customer message starts a new one.' : 'No episode in the last days.'));
      return;
    }
    const src = t.kind_source === 'staff' ? `set by ${t.kind_by || 'staff'}` : t.kind_source === 'ai' ? `AI ${Math.round((t.kind_confidence || 0) * 100)}%` : t.kind_source === 'rule' ? 'rule' : '';
    const kindSeg = h('div', { class: 'seg-kind', role: 'group', 'aria-label': 'Sales or support' }, ['sales', 'support', 'ignore'].map((k) =>
      h('button', { class: `k-${k}${t.kind === k ? ' on' : ''}`, title: k === 'ignore' ? 'Nothing to do (spam, wrong number, only a sticker)' : `This episode is ${k}`, onclick: () => setKind(t, k) },
        k === 'sales' ? icon('dollar', 'xs') : k === 'support' ? icon('life', 'xs') : null, k[0].toUpperCase() + k.slice(1),
        h('kbd', { class: 'mini' }, k === 'sales' ? 'S' : k === 'support' ? 'H' : 'X'))));
    const prod = h('select', { class: 'prod', title: 'Product', onchange: (e) => setKind(t, ['sales', 'support', 'ignore'].includes(t.kind) ? t.kind : null, e.target.value) },
      h('option', { value: '' }, 'Product…'), Object.entries(PRODUCTS).map(([k, l]) => h('option', { value: k, selected: t.product === k }, l)));
    const left = [h('span', { class: 'sys-title', title: 'Set automatically for this conversation episode; you can correct it' }, 'System'), kindSeg, prod,
      src ? h('span', { class: `src${t.kind === 'unsure' ? ' unsure' : ''}`, title: t.kind_reason || '' }, src) : null];
    const right = [];
    bar.className = `sysbar k-${t.kind === 'pending' || t.kind === 'unsure' ? 'label' : t.kind}`;

    if (t.kind === 'pending' || t.kind === 'unsure') {
      right.push(h('span', { class: 'hint-strong' }, t.kind === 'pending' ? 'Labelling…' : `Not sure${t.kind_reason ? ': ' + t.kind_reason.slice(0, 90) : ''}`));
    } else if (t.kind === 'sales') {
      if (t.status !== 'open') right.push(h('span', { class: 'muted' }, 'Sales'));
      else if (t.done_at) right.push(h('span', { class: 'ok-strong' }, icon('check', 'xs'), ` Complete${t.done_by && t.done_by !== 'system' ? ' by ' + t.done_by : ''}`),
        h('span', { class: 'muted' }, ago(t.done_at)));
      else right.push(h('span', { class: 'unsolved', title: 'V marks it complete. No message is sent.' }, 'Not complete'));
    } else if (t.kind === 'support') {
      const g = d.gate || {};
      if (t.status !== 'open') {
        const c = S.closers.find((x) => x.key === t.resolution);
        const v6s = t.resolution === 'v6_waiting_customer' ? 'waiting for the customer' : t.resolution === 'v6_promised' ? 'promise noted' : null;
        right.push(h('span', { class: 'ok-strong' }, icon('check', 'xs'), ` Solved${t.resolved_by ? ' by ' + t.resolved_by : ''}`),
          h('span', { class: 'muted' }, `${c ? '“' + c.title + '” sent' : v6s || 'no message'} · ${ago(t.status_at)}`));
      } else {
        right.push(h('span', { class: 'unsolved' }, 'Unsolved'), resolveHint(g),
          g.can_send && S.v6 !== 'live' ? h('button', { class: 'link', title: 'Choose the closing message yourself instead of the AI', onclick: openResolve }, 'Pick message myself') : null);
      }
    } else if (t.kind === 'ignore') {
      right.push(h('span', { class: 'muted' }, t.kind_reason || 'Nothing to do.'));
    }
    bar.replaceChildren(...[h('div', { class: 'sys-left' }, left), h('div', { class: 'sys-right' }, right), holdBanner(t)].filter(Boolean));
  }
  // An admin looked at this chat after the AI check and marked it unsolved: say why and what to do.
  function holdBanner(t) {
    const x = t && t.hold;
    if (!x) return null;
    return h('div', { class: `holdbar${x.replied ? ' replied' : ''}`, role: 'alert' },
      h('div', { class: 'holdbar-h' }, icon('warn', 'sm'), h('b', null, `${x.by || 'An admin'} sent this chat back`), h('span', { class: 'muted' }, ago(x.at))),
      x.reason && !aiHold(x, aiWarning(S.active && S.active.data)) ? h('div', { class: 'holdbar-why' }, x.reason) : null,
      x.todo ? h('div', null, h('b', null, 'To do: '), x.todo) : null,
      h('div', { class: 'holdbar-f' }, x.replied ? 'You replied since. Solve it once the customer is really sorted.' : 'It cannot be solved again until someone replies to the customer.'));
  }
  // What V will do on this support chat.
  function resolveHint(g) {
    if (g.can_send) return h('span', { class: 'v-hint ok' }, h('kbd', null, 'V'), h('span', null, ' solves and sends a closing message'));
    if (g.closer_sent) return h('span', { class: 'v-hint' }, h('kbd', null, 'V'), h('span', null, ' solves without a message · closing message already sent'));
    const since = !g.window_open && g.last_in_at ? 'reply window closed' : g.last_in_at ? `customer last wrote ${dur(now() - Date.parse(g.last_in_at))} ago` : 'the customer never wrote';
    return h('span', { class: 'v-hint', title: `A closing message is only sent if the customer wrote in the last ${g.recent_hours || 4}h (1h from 11pm to 7am).` },
      h('kbd', null, 'V'), h('span', null, ` solves without a message · ${since}`));
  }
  function salesHint(t) {
    if (t.stage === 'bought') return t.bought_product ? `${PRODUCTS[t.bought_product] || t.bought_product}${t.bought_at ? ' · ' + ago(t.bought_at) : ''}` : '';
    if (t.stage === 'unanswered') return t.waiting_since ? `waiting ${dur(waitMs(t))}` : '';
    if (t.followup_due) return `quiet ${dur(now() - Date.parse(t.last_msg_at))} · follow up`;
    return '';
  }
  async function setKind(t, kind, product) {
    if (!kind) { toast('Pick Sales, Support or Ignore first'); return; }
    if (t.kind === 'support' && kind !== 'support' && t.status === 'open' && !confirm('Move this open support episode out of Support?')) return;
    const a = S.active, was = t.kind;
    const paint = (k) => { t.kind = k; if (S.active !== a || !a || !a.data || a.data.thread !== t) return; renderSysbar(); renderLabelbar(); };
    paint(kind);
    try {
      await api.call('set_kind', { thread_id: t.id, kind, product: product ?? t.product ?? null });
      toast(`System label: ${kind}${product ? ' · ' + (PRODUCTS[product] || product) : ''}`);
      await pollChat(); refreshList();
    } catch (e) { paint(was); toast(e.message, 'error'); }
  }
  async function setStage(t, stage) {
    try { await api.call('set_stage', { thread_id: t.id, stage }); await pollChat(); refreshList(); } catch (e) { toast(e.message, 'error'); }
  }
  async function reopen(t) {
    try { await api.call('reopen', { thread_id: t.id }); toast('Reopened'); await pollChat(); refreshList(); } catch (e) { toast(e.message, 'error'); }
  }
  async function closeNoReply(t) {
    if (!confirm('Close this support episode without sending anything? (The reply window is closed.)')) return;
    try {
      const r = await api.call('close_no_reply', { thread_id: t.id });
      if (r && r.ok === false) throw new Error(r.error);
      toast('Closed'); await pollChat(); refreshList();
    } catch (e) { toast(e.message, 'error'); }
  }

  // ---- resolve with a closing message

  function openResolve() {
    const d = S.active && S.active.data;
    if (!d || !d.thread || !d.gate) return;
    const g = d.gate;
    let chosen = g.suggested || null;
    const go = h('button', { class: 'btn primary', disabled: true }, icon('send', 'sm'), 'Send & resolve');
    const update = () => { go.disabled = !(g.can_resolve && chosen && (g.closers || []).some((c) => c.key === chosen && c.allowed)); };
    const list = (g.closers || []).map((c) => {
      const input = h('input', { type: 'radio', name: 'closer', value: c.key, disabled: !c.allowed || !g.can_resolve, checked: c.key === chosen });
      input.addEventListener('change', () => { chosen = c.key; update(); });
      return h('label', { class: `closer${c.allowed ? '' : ' off'}`, title: c.allowed ? (c.when || '') : (c.why || '') }, input,
        h('div', { class: 'closer-main' },
          h('div', { class: 'closer-title' }, c.title, c.key === g.suggested ? h('span', { class: 'tag ok' }, 'suggested') : null,
            c.expects_reply ? h('span', { class: 'tag', title: 'The customer will probably answer; a problem reopens the chat' }, 'asks') : null),
          h('div', { class: 'closer-body' }, c.body),
          h('div', { class: 'closer-when' }, c.allowed ? c.when : c.why)));
    });
    go.addEventListener('click', () => { const c = (g.closers || []).find((x) => x.key === chosen); closeModal(); if (c) startResolve(d.thread, c); });
    update();
    openModal(h('div', { class: 'sheet' },
      h('div', { class: 'sheet-head' }, h('h3', null, 'Resolve this support chat'), h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: closeModal }, icon('x'))),
      h('div', { class: 'sheet-body' },
        h('p', { class: 'hint' }, 'The message you pick is sent to the customer and the episode is closed. If they write again within 48h with anything other than a thanks, it reopens by itself.'),
        !g.can_resolve ? h('div', { class: 'block-box' }, h('b', null, 'Not yet: '), (g.reasons || []).map((r) => GATE_TEXT[r] || r).join(' ')) : null,
        h('div', { class: 'closers' }, list)),
      h('div', { class: 'sheet-foot' }, h('button', { class: 'btn ghost', onclick: closeModal }, 'Cancel'), go)), true);
  }
  // ---- complete (V) and the undo bar
  // V answers at once: the chat leaves the list and the next one opens while the server checks it
  // (complete_plan asks the AI and can take seconds, longer on a slow connection). Until the check is
  // back the bar says "checking…"; then it counts down as before. Undo works the whole time. If the
  // server refuses (an admin sent the chat back) or shows the red stop, the row comes back.
  // One bar at a time: a new action sends the previous one straight away (once its check is back).
  let pending = null;
  let lastRemoved = null; // the row goNext took out, so Undo can put it back in the same place
  const hiding = new Set(); // contacts an action took out of the list: polls keep them out until it is done
  function flushPending() {
    if (!pending) return;
    const p = pending; pending = null;
    clearTimeout(p.timer); p.box.remove();
    if (p.checking) { p.fast = true; return; } // runs the moment its check is back
    p.run();
  }
  function restoreRow(p) {
    if (p.contact) hiding.delete(p.contact);
    const r = p.restore;
    if (r && !S.chats.some((x) => x.contact === r.row.contact)) {
      S.chats.splice(Math.min(r.index, S.chats.length), 0, r.row);
      renderList(true);
    }
  }
  function cancelPending(msg = 'Undone, nothing was sent') {
    if (!pending) return false;
    const p = pending; pending = null;
    clearTimeout(p.timer); p.box.remove(); p.cancelled = true;
    toast(p.undoMsg || msg);
    restoreRow(p);
    if (p.contact) openChat(p.contact);
    return true;
  }
  function paintPending(p) {
    // (replaceChildren prints a null argument as the word "null")
    p.textEl.replaceChildren(...[h('div', null, p.text), p.sub ? h('div', { class: 'undo-sub' }, p.sub) : null].filter(Boolean));
    p.box.classList.toggle('says', p.text.includes(' · sending “'));   // a message is about to go out: readable without pointing at it
    p.box.title = [p.textEl.firstChild.textContent, p.sub].filter(Boolean).join('\n');
    p.prog.replaceChildren(p.checking ? h('i', { class: 'checking' }) : h('i', { style: `animation-duration:${p.ms}ms` }));
  }
  function startPending({ text, sub, ms, run, contact, undoMsg, check }) {
    flushPending();
    const p = { text, sub, ms, job: run, contact, undoMsg, checking: !!check, timer: null };
    p.run = async () => {
      try { if (p.job) await p.job(); }
      finally { if (p.contact) hiding.delete(p.contact); }
    };
    p.restore = lastRemoved && lastRemoved.row.contact === contact ? lastRemoved : null;
    lastRemoved = null;
    if (contact) hiding.add(contact);
    p.textEl = h('div', { class: 'undo-text' });
    p.prog = h('div', { class: 'undo-progress' });
    p.box = h('div', { class: 'undo', role: 'status' },
      h('div', { class: 'undo-bar' }, p.textEl,
        h('div', { class: 'undo-btns' },
          h('button', { class: 'btn sm', title: 'Undo (Z)', onclick: () => cancelPending() }, 'Undo', h('kbd', null, 'Z')),
          h('button', { class: 'btn sm', title: 'Do it now, without waiting', onclick: flushPending }, 'Now'))),
      p.prog);
    paintPending(p);
    document.querySelectorAll('.undo').forEach((x) => x.remove());
    document.body.append(p.box);
    pending = p;
    if (!p.checking) p.timer = setTimeout(flushPending, ms);
    return p;
  }
  function neighbour(contact) {
    const L = ordered();
    const i = L.findIndex((x) => x.contact === contact);
    if (i < 0) return L[0] || null;
    return L[i + 1] || L[i - 1] || null;
  }
  // Takes the solved chat out of the list (rows above it do not move; the ones below slide up
  // by one) and opens the row that took its place.
  function goNext(contact) {
    for (const v of listCache.values()) v.chats = v.chats.filter((x) => x.contact !== contact);
    const i = S.chats.findIndex((x) => x.contact === contact);
    lastRemoved = i >= 0 ? { row: S.chats[i], index: i } : null;
    if (!S.active || S.active.contact !== contact) { S.chats = S.chats.filter((x) => x.contact !== contact); renderList(true); return; }
    const n = neighbour(contact);
    S.chats = S.chats.filter((x) => x.contact !== contact);
    renderList(true);
    if (n && n.contact !== contact) { openChat(n.contact); scrollRowIntoView(n.contact); }
    else closeChat();
  }
  // A chat the server would not solve. Its row is back in the list; the desk only switches to it when nobody
  // has moved on yet (no chat open). Otherwise the person is already working on the next chat, and switching
  // under them sent their next reply to this customer, so an "Open chat" button is offered instead.
  // `msg` = what to tell them; `go` = an explicit choice ("Go back and help the customer").
  function backTo(contact, msg, go = false) {
    if (S.active && S.active.contact === contact) { pollChat(); if (msg) toast(msg, 'error'); return; }
    if (go || !S.active) { if (msg) toast(msg, 'error'); openChat(contact); scrollRowIntoView(contact); return; }
    toastOpen(msg || 'This chat is back in your list', contact);
  }
  function scrollRowIntoView(contact) {
    const el = rowEls.get(contact);
    if (!el || !el.isConnected) return;
    const list = $('#list');
    const r = el.getBoundingClientRect(), l = list.getBoundingClientRect();
    if (r.top < l.top) list.scrollTop += r.top - l.top;
    else if (r.bottom > l.bottom) list.scrollTop += r.bottom - l.bottom;
  }
  function hComplete() { return S.labels.find((l) => /^h-?complete$/i.test(l.name)); }
  async function labelComplete(contact) {
    const l = hComplete();
    if (!l) return;
    try { await api.call('label', { contact, label_id: l.id, on: true }); } catch (e) { /* the label is a convenience */ }
  }
  // V pressed twice / Solve double-clicked: the first press opened the next chat, the second would solve that one
  // too (and skip the first one's undo). A press within 600 ms of the last one on another chat is ignored.
  let lastComplete = { at: 0, contact: '' };
  function completeChat(typed) {   // typed === true: Ctrl+Enter with a reply, never a double press
    const a = S.active;
    if (!a) return;
    if (!a.shown) { toast('Still loading this chat'); return; } // still covered: nobody solves a chat they have not seen
    if (!a.synced) { toast('Checking for new messages, press V again in a moment'); return; }   // an older copy is on screen
    const contact = a.contact;
    if (hiding.has(contact)) return; // V pressed twice: the first one is on its way
    const t0 = Date.now();
    if (typed !== true && t0 - lastComplete.at < 600 && lastComplete.contact !== contact) return;
    lastComplete = { at: t0, contact };
    const name = displayName(a.data.conv);
    const t = a.data.thread;
    const going = unsent(contact).filter((x) => x.status === 'sending' && x.done), inflight = going.map((x) => x.done);
    // An admin sent this chat back and nobody replied since: the server refuses, so say it right here.
    if (t && t.status === 'open' && t.hold && !t.hold.replied && !isAdmin() && !inflight.length) {
      toast(`Not solved — ${t.hold.by || 'An admin'} sent this chat back: reply to the customer first`, 'error');
      return;
    }
    const verb = !todo(t) ? 'Closing' : t.kind === 'support' ? 'Solving' : 'Completing';
    // a reply still being sent must reach the server first, or the check would not see it; if it fails, nothing is solved
    let asked = 0;
    const plan = (async () => { if (inflight.length) {
        await Promise.all(inflight);
        if (going.some((x) => x.status === 'failed')) throw new Error('your reply was not sent');
      }
      asked = Date.now();
      return api.call('complete_plan', { contact }); })();
    goNext(contact);
    const p = startPending({ contact, check: true, ms: 0, text: [h('b', null, `${verb} ${name}`), ' · checking…'],
      sub: inflight.length ? 'Waiting for your reply to be sent first' : null, undoMsg: inflight.length ? 'Not solved. Your reply is still sent' : undefined });
    p.askedAt = () => asked;
    plan.then((r) => planArrived(p, r, contact, name), (e) => planArrived(p, { error: e }, contact, name));
  }
  function planArrived(p, res, contact, name) {
    if (p.cancelled) return;
    const drop = (msg) => { // nothing is done: the chat stays to do
      if (pending === p) { pending = null; clearTimeout(p.timer); p.box.remove(); }
      p.cancelled = true;
      restoreRow(p);
      if (msg) toast(msg, 'error');
    };
    if (res.error) { drop(`${name} not solved: ${res.error.message}`); return; }
    if (res.action === 'blocked') {
      drop(null);
      backTo(contact, res.message ? `${name} not solved — ${res.message}` : `Can't solve ${name}: ${(res.reasons || []).map((r) => GATE_TEXT[r] || r).join(' ')}`);
      return;
    }
    if (res.stop) { drop(null); whenQuiet(() => { if (!(repliedAt.get(contact) >= p.askedAt()) && !unsent(contact).some((x) => x.live)) stopWarning(res, contact, name); }); return; }   // answered since the check was asked for: nothing to stop
    const act = planAction(res, contact, name);
    Object.assign(p, { checking: false, text: act.text, sub: act.sub || null, ms: act.ms, job: act.run });
    if (p.fast || pending !== p) { p.run(); return; } // "Now" was pressed, or the next action took the bar
    paintPending(p);
    p.timer = setTimeout(flushPending, p.ms);
  }
  // Runs fn once nobody has typed for 1.5 s and no other dialog or recording is in the way: a dialog that opens under
  // somebody's hands takes their next key. The chat is already back in the list meanwhile, so nothing is lost by waiting.
  let typedKeyAt = 0;
  const repliedAt = new Map();   // customer -> when a reply from this page last went out
  window.addEventListener('keydown', (e) => { if (/^(INPUT|TEXTAREA)$/.test((e.target && e.target.tagName) || '')) typedKeyAt = Date.now(); }, { passive: true, capture: true });
  function whenQuiet(fn) {
    if (Date.now() - typedKeyAt < 1500 || !$('#modal').hidden || viewer || voice.phase !== 'idle') setTimeout(() => whenQuiet(fn), 300); else fn();
  }
  // What the undo bar says and does for a plan from the server.
  function planAction(plan, contact, name) {
    const after = () => { if (S.active && S.active.contact === contact) pollChat(); refreshList(); };
    const failed = (e, what) => {
      const wrote = e.body && e.body.customer_wrote;
      if (wrote) backTo(contact, `${name} wrote again just now — read it first`);
      else toast(`${name} not ${what}: ${e.message}`, 'error');
    };
    if (plan.action === 'resolve') {
      const c = plan.closer, request_id = uuid();
      return {
        ms: C.undoMs, text: [h('b', null, `Solving ${name}`), ' · sending “', c.body, '”'],
        sub: plan.source === 'ai' ? `AI picked “${c.title}”: ${plan.reason}` : plan.source === 'v6' ? `“${c.title}”${plan.reason ? ': ' + plan.reason : ''}` : `Picked “${c.title}” (${plan.reason})`,
        run: async () => {
          try { await api.call('resolve', { thread_id: plan.thread_id, closer: c.key, request_id, expect_in: plan.expect_in ?? null, ...(plan.v6 ? { v6_plan: plan.v6.plan_id } : {}) }); await labelComplete(contact); }
          catch (e) { failed(e, 'solved'); }
          after();
        },
      };
    }
    if (plan.action === 'resolve_silent') {
      const sales = plan.kind === 'sales';
      // desk v6 (live): solved silently / waiting for the customer / promise noted; nothing is sent
      const v = plan.v6 || null;
      const at = v && v.remind_at ? fmtTime.format(new Date(v.remind_at)) : '';
      const why = v ? (v.kind === 'waiting_customer' ? 'waiting for the customer · nothing is sent, it comes back when they write'
          : v.kind === 'promised' ? `promise noted · nothing is sent, back to you at ${at} or when they write`
          : sales ? 'no message is sent' : 'no closing message')
        : sales ? 'no message is sent'
        : plan.why === 'closer_sent' ? 'no message: a closing message was already sent in this chat'
        : plan.why === 'customer_quiet' ? `no message: the customer last wrote ${plan.last_in_at ? dur(now() - Date.parse(plan.last_in_at)) + ' ago' : 'long ago'} (more than ${plan.recent_hours}h)`
        : 'no message: the reply window is closed';
      return {
        ms: sales ? 2000 : 3000, text: [h('b', null, `${sales ? 'Completing' : 'Solving'} ${name}`), ` · ${why}`], sub: v && v.reason ? v.reason : null,
        run: async () => {
          try { await api.call('resolve_silent', { thread_id: plan.thread_id, expect_in: plan.expect_in ?? null, ...(v ? { v6_plan: v.plan_id } : {}) }); await labelComplete(contact); }
          catch (e) { failed(e, sales ? 'completed' : 'solved'); }
          after();
        },
      };
    }
    return {
      ms: 1800, text: [h('b', null, name), ' marked done'],
      run: async () => { try { await api.call('read', { contact }); } catch (e) { /* next poll */ } after(); },
    };
  }
  // The red stop. Shown ONLY when it is certain the customer was left without help: they wrote last, nobody
  // answered, and their own words say it (checked by two AI models on the server, with the exact quote).
  // Nothing is sent to the customer from here. Validating anyway needs a 3-second hold and is logged.
  function stopWarning(plan, contact, name) {
    const sales = plan.kind === 'sales';
    const x = plan.stop || {};
    const KIND = { still_broken: 'The customer says it is still not working', unanswered_question: 'The customer asked something and nobody answered', waiting_delivery: 'The customer is waiting for something they paid for or were promised' };
    const HOLD_MS = 3000;
    let timer = null;
    const back = h('button', { class: 'btn primary sw-back', onclick: () => { closeModal(); toast(`${name} stays in Unresolved`); backTo(contact, null, true); } }, `Go back to ${name}`);
    const fill = h('i', { class: 'sw-fill' });
    const hold = h('button', { class: 'btn sw-hold', type: 'button', 'aria-label': 'Hold 3 seconds to approve' }, fill, h('span', null, 'Hold 3 seconds to approve'));
    const stop = () => { clearTimeout(timer); timer = null; hold.classList.remove('holding'); };
    const start = () => {
      if (timer) return;
      hold.classList.add('holding');
      timer = setTimeout(() => {
        timer = null;
        closeModal();
        silentPending(contact, name, plan.thread_id, 'validated despite the warning, no message sent', { sales, warned: x.reason || x.quote || 'yes', expect: plan.expect_in });
      }, HOLD_MS);
    };
    hold.addEventListener('pointerdown', (e) => { e.preventDefault(); hold.focus(); start(); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) hold.addEventListener(ev, stop);
    hold.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); start(); } else if (e.key === ' ' || e.key === 'Enter') e.preventDefault(); });
    hold.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); stop(); } });
    hold.addEventListener('click', (e) => e.preventDefault());
    const box = h('div', { class: 'sheet stop-warn', role: 'alertdialog', 'aria-labelledby': 'swTitle', 'aria-describedby': 'swAsk' },
      h('div', { class: 'sw-head' }, h('div', { class: 'sw-icon', 'aria-hidden': 'true' }, '!'),
        h('h3', { id: 'swTitle' }, 'Validating a chat without helping the customer is not allowed.')),
      h('div', { class: 'sw-body' },
        h('p', { class: 'sw-kind' }, KIND[x.kind] || 'The customer was left without an answer'),
        x.quote ? h('blockquote', { class: 'sw-quote', dir: 'auto' }, h('small', null, `${name} wrote, and nobody replied:`), `“${x.quote}”`) : null,
        x.reason ? h('p', { class: 'sw-why' }, x.reason) : null,
        h('p', { class: 'sw-ask', id: 'swAsk' }, 'Are you sure you want to validate?')),
      h('div', { class: 'sw-foot' }, back, hold));
    const guard = new MutationObserver(() => { if (!document.body.contains(box)) { stop(); guard.disconnect(); } });
    guard.observe(document.body, { childList: true, subtree: true });
    // the first keys may still belong to what the person was doing: nothing here is pressed by them
    const openedAt = Date.now();
    box.addEventListener('keydown', (e) => { if (Date.now() - openedAt < 700 && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); e.stopPropagation(); } }, true);
    box.tabIndex = -1;
    const wasIn = document.activeElement && document.activeElement.id === 'reply' && S.active ? S.active.contact : null;
    openModal(box, true);
    // closed without going anywhere: back to the half-written reply, or its next letters would be shortcuts
    if (wasIn) modalOnClose = () => setTimeout(() => { if (S.active && S.active.contact === wasIn && $('#modal').hidden) focusReply(); }, 0);
    setTimeout(() => box.focus(), 40);
  }
  function silentPending(contact, name, threadId, why, opt = {}) {
    goNext(contact);
    startPending({
      contact, ms: opt.sales ? 2000 : 3000, text: [h('b', null, `${opt.sales ? 'Completing' : 'Solving'} ${name}`), ` · ${why}`], sub: opt.sub || '',
      run: async () => {
        try {
          await api.call('resolve_silent', { thread_id: threadId, expect_in: opt.expect ?? null, ...(opt.warned ? { warned: opt.warned } : {}),
            ...(opt.v6_plan ? { v6_plan: opt.v6_plan } : {}) });
          await labelComplete(contact);
        }
        catch (e) {
          if (e.body && e.body.customer_wrote) backTo(contact, `${name} wrote again just now — read it first`);
          else toast(`${name} not ${opt.sales ? 'completed' : 'solved'}: ${e.message}`, 'error');
        }
        if (S.active && S.active.contact === contact) pollChat();
        refreshList();
      },
    });
  }
  // Manual choice from the "Pick message myself" dialog uses the same undo bar.
  function startResolve(t, c) {
    const contact = S.active && S.active.contact;
    const name = S.active && S.active.data ? displayName(S.active.data.conv) : 'chat';
    const request_id = uuid();
    if (contact) goNext(contact);
    startPending({
      contact, ms: C.undoMs, text: [h('b', null, `Solving ${name}`), ' · sending “', c.body, '”'],
      run: async () => {
        try { await api.call('resolve', { thread_id: t.id, closer: c.key, request_id }); if (contact) await labelComplete(contact); }
        catch (e) { toast(`${name} not solved: ${e.message}`, 'error'); }
        refreshList();
      },
    });
  }

  // ---- "Well handled" (admins, G): a gold note in the chat's timeline for the team.
  // It is never sent to the customer. Same 5 s undo as the other desk actions: Undo sends nothing.
  function praiseChat(withNote) {
    const a = S.active;
    if (!isAdmin() || !a || !a.data) return;
    let note = '';
    if (withNote) {
      const v = prompt('Note for the team (optional). It shows under the star; the customer never sees it.', '');
      if (v === null) return;
      note = v.trim().slice(0, 300);
    }
    const contact = a.contact;
    const name = displayName(a.data.conv);
    startPending({
      ms: C.undoMs, undoMsg: 'Undone, no star added',
      text: [h('b', null, '⭐ Well handled'), ` · ${name}`],
      sub: note ? `Note: ${note}` : 'A star in the chat for the team. Nothing is sent to the customer.',
      run: async () => {
        try {
          const r = await api.call('praise', { contact, ...(note ? { note } : {}) });
          toast(r && r.staff ? `Star added for ${firstName(r.staff)}` : 'Star added', 'ok');
        } catch (e) { toast(`Star not added: ${e.message}`, 'error'); }
        if (S.active && S.active.contact === contact) { S.active.srvSig = null; pollChat(); }
      },
    });
  }
  async function praiseUndo(id) {
    const a = S.active;
    try {
      const r = await api.call('praise_undo', { id });
      if (r && r.ok === false) throw new Error(r.error || 'too late to remove');
      toast('Star removed');
    } catch (e) { toast(`Star not removed: ${e.message}`, 'error'); }
    if (a && S.active === a) { a.srvSig = null; pollChat(); }
  }
  // The admin who gave a star can take it back for 10 minutes (the server checks the same).
  const praiseMine = (e) => isAdmin() && e.detail && e.detail.id != null && e.actor === S.me.name && now() - Date.parse(e.at) < 10 * 60000;
  // The short shine plays once per device, the first time the pill is actually on screen.
  const praiseSeen = new Set(store('desk_praise_seen') || []);
  function praiseShine(el, id) {
    if (id == null || praiseSeen.has(id) || !window.IntersectionObserver) return;
    const io = new IntersectionObserver((es) => {
      if (!es.some((x) => x.isIntersecting)) return;
      io.disconnect();
      if (praiseSeen.has(id)) return;
      praiseSeen.add(id);
      store('desk_praise_seen', [...praiseSeen].slice(-300));
      once(el, 'shine');
    }, { threshold: 0.6 });
    io.observe(el);
  }

  // ---- keyboard shortcuts sheet (the ? / info button)
  const SHORTCUTS = [
    ['Move', [
      ['J', '↓', 'Next chat', 'Tab · Alt+↓'],
      ['K', '↑', 'Previous chat', 'Shift+Tab · Alt+↑'],
      ['Esc', null, 'Leave the message box, then close the chat', ''],
      ['Home', null, 'Earlier messages of the open chat (press again: the whole history)', ''],
      ['End', null, 'Back to the newest messages', ''],
      ['1', '3', 'Views: 1 Unresolved · 2 Sales · 3 All chats', ''],
      ['/', 'F', 'Search', 'Ctrl+K'],
      ['M', null, 'My day: your own numbers, thank-yous and stars (only you see them)', ''],
    ]],
    ['Act on the open chat', [
      ['V', null, S.v6 === 'live'
        ? 'Solve / complete. Not possible while your last message failed, or (staff) while the customer waits for an answer. If you asked the customer something it waits for them; if we promised something it comes back to you at the reminder time. A closing message goes out only when the chat proves it (5 s to undo). Sales: marked complete, never a message (the follow-up engine handles sales)'
        : 'Solve / complete. Support: if the customer wrote in the last 4h (1h from 11pm to 7am) the AI picks a closing message and sends it (5 s to undo); otherwise it is solved without a message. Sales: marks the chat complete (no message); it stays in Unresolved until you do, and comes back when the customer writes again', 'Ctrl+Shift+E'],
      ['R', 'Enter', 'Reply: jump into the message box', 'Ctrl+M'],
      ['U', null, 'Mark unread and leave', 'Ctrl+Shift+U'],
      ['L', null, 'Labels: add or remove (then 1…9)', 'Ctrl+Shift+L'],
      ['Alt+1', '9', 'Toggle label 1…9 directly', ''],
      ['S', null, 'This is Sales', ''],
      ['H', null, 'This is Support (help)', ''],
      ['X', null, 'System label: ignore (spam, wrong number)', ''],
      ['Q', null, 'Quick replies (or type / in the message box)', ''],
      ['N', null, 'Copy the customer’s number, local format (e.g. 70123456)', ''],
      ['C', null, 'Contact details panel', ''],
      ['G', null, 'Well handled: leaves a star in the chat for the team, never sent to the customer (5 s to undo). Shift+G adds a note', '', 'admin'],
    ]],
    ['While “Solving…” shows', [
      ['Z', null, 'Undo: nothing is sent', ''],
    ]],
    ['Message box', [
      ['Enter', null, 'Send', ''],
      ['Ctrl+Enter', null, 'Send, then solve / complete the chat (V)', ''],
      ['Shift+Enter', null, 'New line', ''],
      ['/', null, 'Quick replies (at the start of the box)', 'Tab after /'],
    ]],
  ];
  function openHelp() {
    openModal(h('div', { class: 'sheet help-sheet' },
      h('div', { class: 'sheet-head' }, h('h3', null, 'Keyboard shortcuts'), h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: closeModal }, icon('x'))),
      h('div', { class: 'sheet-body' },
        h('p', { class: 'hint' }, 'Single letters work whenever you are not typing. The BSB shortcuts in grey work too.'),
        SHORTCUTS.map(([title, rows]) => h('div', { class: 'help-group' }, h('h5', null, title),
          rows.filter((r) => r[4] !== 'admin' || isAdmin()).map(([k1, k2, what, bsb]) => h('div', { class: 'help-row' },
            h('span', { class: 'help-keys' }, h('kbd', null, k1), k2 ? [h('span', { class: 'muted' }, k1 === '1' || k1 === 'Alt+1' ? '…' : ' or '), h('kbd', null, k2)] : null),
            h('span', { class: 'help-what' }, what),
            h('span', { class: 'help-bsb' }, bsb)))))),
      h('div', { class: 'sheet-foot' }, h('button', { class: 'btn primary', onclick: closeModal }, 'Got it'))), true);
  }

  // ---- manual labels

  function renderLabelbar(c0, force = false) {
    const c = c0 || (S.active && S.active.data && S.active.data.conv);
    if (!c) return;
    const t = S.active && S.active.data ? S.active.data.thread : null;
    const bar = $('#labelbar');
    if (force && bar) bar._k = null;
    if (same(bar, JSON.stringify([c.labels, t && t.kind, t && t.status, t && t.id, t && t.done_at, S.metaVer]))) return;
    const on = S.labels.filter((l) => (c.labels || []).includes(l.id));
    bar.replaceChildren(
      completeButton(),
      h('button', { class: 'btn ghost sm', title: 'Mark as unread and leave the chat (U)', onclick: markUnreadAndLeave }, icon('mail', 'sm'), 'Unread', h('kbd', null, 'U')),
      h('span', { class: 'act-sep' }),
      ...on.map((l) => h('span', { class: 'lchip', style: `--c:${l.color}` }, h('span', { class: 'dot', style: `background:${l.color}` }), l.name,
        h('button', { class: 'lchip-x', title: `Remove ${l.name}`, 'aria-label': `Remove ${l.name}`, onclick: () => toggleLabel(l.id) }, '×'))),
      h('button', { class: 'lchip add', title: 'Add or remove labels (L)', onclick: (e) => openLabelPicker(e.currentTarget) }, '+ Label', h('kbd', { class: 'mini' }, 'L')));
  }
  // Label picker (BSB-style): every label with a number key; type to filter.
  function openLabelPicker(anchor) {
    if (!S.active || !S.active.data) return;
    document.querySelectorAll('.pop').forEach((p) => p.remove());
    const anchorEl = anchor || document.querySelector('#labelbar .lchip.add') || $('#chatHead');
    const r = anchorEl.getBoundingClientRect();
    const input = h('input', { type: 'search', placeholder: 'Find a label…', 'aria-label': 'Find a label' });
    const ul = h('div', { class: 'lp-list' });
    let sel = 0, items = [];
    const draw = () => {
      const q = input.value.trim().toLowerCase();
      const conv = S.active && S.active.data ? S.active.data.conv : { labels: [] };
      items = S.labels.map((l, i) => ({ l, i })).filter((x) => !q || x.l.name.toLowerCase().includes(q));
      sel = Math.min(sel, Math.max(0, items.length - 1));
      ul.replaceChildren(...items.map((x, j) => {
        const isOn = conv.labels.includes(x.l.id);
        return h('button', { class: `lp-item${j === sel ? ' sel' : ''}${isOn ? ' on' : ''}`, onmousedown: (e) => { e.preventDefault(); pick(x.l); } },
          h('span', { class: 'lp-check' }, isOn ? '✓' : ''), h('span', { class: 'dot', style: `background:${x.l.color}` }),
          h('span', { class: 'lp-name' }, x.l.name), x.i < 9 ? h('kbd', null, String(x.i + 1)) : null);
      }), ...(items.length ? [] : [h('p', { class: 'hint', style: 'padding:8px' }, 'No label matches.')]));
    };
    const close = () => { pop.remove(); document.removeEventListener('mousedown', outside); };
    const pick = async (l) => { await toggleLabel(l.id); draw(); };
    input.addEventListener('input', () => { sel = 0; draw(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); draw(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
      else if (e.key === 'Enter') { if (items[sel]) pick(items[sel].l); e.preventDefault(); }
      else if (e.key === 'Escape') { close(); e.preventDefault(); e.stopPropagation(); }
      else if (/^[1-9]$/.test(e.key) && !input.value) { const l = S.labels[Number(e.key) - 1]; if (l) pick(l); e.preventDefault(); }
    });
    const pop = h('div', { class: 'pop label-pop', style: `left:${Math.max(8, Math.min(r.left, innerWidth - 280))}px;top:${Math.min(r.bottom + 6, innerHeight - 340)}px` },
      input, ul, h('div', { class: 'lp-foot' }, h('span', { class: 'muted' }, h('kbd', null, '1'), '…', h('kbd', null, '9'), ' toggle · ', h('kbd', null, 'Esc'), ' close'),
        S.me && S.me.role === 'admin' ? h('button', { class: 'link', onmousedown: (e) => { e.preventDefault(); close(); openManage(); } }, 'Manage labels') : null));
    const outside = (e) => { if (!pop.contains(e.target)) close(); };
    document.body.append(pop);
    setTimeout(() => document.addEventListener('mousedown', outside), 0);
    draw();
    input.focus();
  }
  async function toggleLabel(id) {
    const a = S.active;
    if (!a || !a.data) return;
    const l = S.labelById.get(id);
    const conv = a.data.conv;
    const was = new Set(conv.labels);
    const turnOn = !was.has(id);
    let next = conv.labels.filter((x) => x !== id && !(turnOn && l.grp && (S.labelById.get(x) || {}).grp === l.grp));
    if (turnOn) next.push(id);
    next = S.labels.map((x) => x.id).filter((x) => next.includes(x));
    conv.labels = next;
    const r = S.chats.find((x) => x.contact === a.contact);
    if (r) r.labels = next;
    renderLabelbar(); renderList();
    try {
      const fresh = await api.call('label', { contact: a.contact, label_id: id, on: turnOn });
      if (S.active === a && a.data) { a.data.conv = { ...a.data.conv, ...fresh }; renderLabelbar(); }
      pollChat(); refreshList();
    } catch (e) {
      toast(`Label not saved: ${e.message}`, 'error');
      conv.labels = [...was];
      if (r) r.labels = [...was];
      renderLabelbar(); renderList();
    }
  }

  // ---- messages

  const REACTION_RE = /^👍 \*Reaction Received\*: *(\S+)/u;
  const BSB_REPLY_RE = /^↩️ \*Reply\*\s*💬 \*Original Message\*:\s*([\s\S]*?)\s*📝 \*Reply\*:\s*([\s\S]*?)\s*🔗 \*Original Message ID\*:\s*\S+\s*$/u;
  const isReaction = (m) => /reaction/i.test(m.media_type || '') || REACTION_RE.test(m.text || '');
  const reactionEmoji = (m) => ((m.text || '').match(REACTION_RE) || [])[1] || ((m.text || '').length <= 4 ? m.text : '👍');

  function nearBottom(el) { return el.scrollHeight - el.scrollTop - el.clientHeight < 120; }
  function renderMessages(scroll) {
    const box = $('#msgs');
    if (!box || !S.active || !S.active.data) return;
    const d = S.active.data;
    // reading far back (the newest are not drawn): never jump to the bottom on our own
    const stick = !S.active.ceil && (scroll || nearBottom(box));
    // the line at the top of the view stays exactly where it is, whatever is added or removed above it
    const anchor = stick ? null : viewAnchor(box);
    // Long histories: only the newest part is drawn; scrolling up draws more from memory (histScroll).
    if (!S.active.floor && !S.active.painted && d.messages.length > RENDER_MAX) S.active.floor = msgKey(d.messages[d.messages.length - RENDER_START]);
    const fl = S.active.floor, flT = fl ? fl.t : -Infinity;
    // and at most DRAW_MAX at a time: far up in a very long chat the newest are left out until you scroll back
    const ce = S.active.ceil, ceT = ce ? ce.t : Infinity;
    const endI = ce ? Math.min(d.messages.length, floorIndex(d.messages, ce) + 1) : d.messages.length;
    // reactions go onto the message they react to (when it is loaded)
    const byMid = new Map(d.messages.filter((m) => m.message_id).map((m) => [m.message_id, m]));
    const reactions = new Map();
    const attached = new Set();
    for (const m of d.messages) {
      if (isReaction(m) && m.ref && byMid.has(m.ref)) {
        const target = byMid.get(m.ref).id;
        if (!reactions.has(target)) reactions.set(target, []);
        reactions.get(target).push({ emoji: reactionEmoji(m), out: m.dir === 'Outgoing' });
        attached.add(m.id);
      }
    }
    const items = [];
    for (let i = fl ? floorIndex(d.messages, fl) : 0; i < endI; i++) {
      const m = d.messages[i];
      if (!attached.has(m.id)) items.push({ ts: tsOf(m), kind: 'm', m });
    }
    for (const e of d.events) { const t = Date.parse(e.at); if (t >= flT && t <= ceT) items.push({ ts: t, kind: 'e', e }); }
    const sendById = new Map(d.sends.map((s) => [s.request_id, s]));
    const mine = [], replaced = new Set();
    for (const p of unsent(S.active.contact)) {
      const s = sendById.get(p.request_id);
      if (p.status === 'failed' && (s ? s.status === 'sent' : arrived(d, p))) { forget(p); continue; } // it did reach the customer
      if (s && !(s.status === 'failed' && p.status === 'failed')) continue; // the server's own line shows it
      if (s) replaced.add(s.request_id);  // ours has the retry button
      if (!ce) mine.push(p);
    }
    for (const s of d.sends) {
      const t = Date.parse(s.at);
      if (s.status === 'failed' && sendHidden(s.request_id)) continue;   // discarded here, or sent again under a new id
      if (!replaced.has(s.request_id) && t >= flT && t <= ceT) items.push({ ts: t, kind: 's', s });
    }
    for (const p of mine) if (p.status !== 'failed') items.push({ ts: p.at, kind: 'p', p });
    items.sort((x, y) => x.ts - y.ts);
    // unsent ones stay at the bottom, under newer messages, where they cannot be missed
    const lastAt = items.length ? items[items.length - 1].ts : 0;
    for (const p of mine) if (p.status === 'failed') items.push({ ts: Math.max(p.at, lastAt), kind: 'p', p });
    const threads = new Map((d.threads || []).map((t) => [t.id, t]));

    // Keyed rendering: every line has a key (message id, send request id, day, …) and a
    // signature of what it shows. Unchanged lines keep their node; only new or changed ones are
    // built. Media elements live in a.media by message id, so a voice note that is playing (or
    // a photo that loaded) is never recreated by a poll, even when its signed link changes.
    const a = S.active;
    const used = new Set();
    const want = [];
    let dirty = false;
    const put = (key, sigv, build, anim) => {
      while (used.has(key)) key += '+';
      used.add(key);
      let el = a.nodes.get(key);
      if (!el || el._s !== sigv) {
        const n = build();
        n._s = sigv;
        dirty = true;
        if (!el && anim && a.painted) once(n, 'enter');
        if (el && el.isConnected) el.replaceWith(n);
        a.nodes.set(key, n);
        el = n;
      }
      want.push(el);
    };
    const top = topInfo(S.active);
    if (top) put('top', JSON.stringify(top), () => topRow(top));
    const newest = a.newest || 0;  // only messages newer than what was on screen slide in
    let lastDay = '', lastDir = '', lastTs = 0, lastThread = null;
    for (const it of items) {
      const dt = new Date(it.ts);
      const dk = dayKey(dt);
      if (dk !== lastDay) { const lbl = dayLabel(dt, dk); put(`d:${dk}`, lbl, () => h('div', { class: 'day' }, lbl)); lastDay = dk; lastDir = ''; }
      if (it.kind === 'm' && it.m.thread_id && it.m.thread_id !== lastThread) {
        const t = threads.get(it.m.thread_id);
        if (t) {
          const txt = `${t.kind === 'pending' || t.kind === 'unsure' ? 'Unlabelled' : t.kind[0].toUpperCase() + t.kind.slice(1)} episode${t.product ? ' · ' + (PRODUCTS[t.product] || t.product) : ''} · started ${fmtTime.format(new Date(t.opened_at))}`;
          put(`t:${t.id}`, `${t.kind}|${txt}`, () => h('div', { class: `episode k-${t.kind}` }, h('span', null, txt)));
          lastDir = '';
        }
        lastThread = it.m.thread_id;
      }
      if (it.kind === 'e') {
        if (EVENT_KINDS.has(it.e.kind) && !quietEvent(it.e)) { put(`e:${it.e.at}|${it.e.kind}|${it.e.label}`, JSON.stringify(it.e) + (it.e.kind === 'praise' && praiseMine(it.e) ? '|mine' : ''), () => eventLine(it.e)); lastDir = ''; }
        continue;
      }
      const dir = it.kind === 'm' ? (it.m.dir === 'Outgoing' ? 'out' : 'in') : 'out';
      const first = dir !== lastDir || it.ts - lastTs > 10 * 60000;
      lastDir = dir; lastTs = it.ts;
      if (it.kind === 'm') {
        const m = it.m, rx = reactions.get(m.id);
        const src = api.mediaSource(m);
        put(`m:${m.id}`, `${msgSig(m)}|${src ? (src.ours ? 'o' : 'r') : ''}|${first ? 1 : 0}|${rx ? JSON.stringify(rx) : ''}|${serverNew && isVoiceIn(m) ? 1 : 0}`,
          () => watchSize(box, bubble(m, first, rx), src || isVoiceIn(m) || !/^(text|none|)$/i.test(String(m.media_type || ''))), m.dir !== 'Outgoing' && it.ts > newest);
        if (m.transcript != null) trSync(m);
        if (src) noteSrc(`m:${m.id}`, src.url);
      } else if (it.kind === 's') {
        const s = it.s;
        put(`s:${s.request_id}`, sig([s, first]), () => watchSize(box, sendBubble(s, first), !!s.media));
        if (s.media && s.media.url) noteSrc(`s:${s.request_id}`, s.media.url);
      } else {
        const p = it.p;
        put(`p:${p.id}`, JSON.stringify([p.status, p.error, p.text, first, !!p.preview, !!p.lost, p.at]), () => pendingBubble(p, first), true);
      }
    }
    if (ce) {
      const below = d.messages.length - endI;
      put('bottom', String(below), () => h('div', { class: 'hist-top' }, h('button', { class: 'hist-btn', type: 'button', onclick: () => { const a1 = S.active; if (a1) revealDown(a1); } },
        `${below.toLocaleString('en-US')} newer message${below === 1 ? '' : 's'}`), h('button', { class: 'hist-btn', type: 'button', onclick: jumpLatest }, 'Newest')));
    }
    if (!ce) for (const f of d.scheduled || []) put(`f:${f.id}`, JSON.stringify([f.body, f.due_at]), () => scheduledLine(f));
    if (!ce && d.fu_alert && d.fu_alert.kind) put('fu-alert', JSON.stringify([d.fu_alert.kind, d.fu_alert.at]), () => alertLine(d.fu_alert));
    // desk v6 (live): the open alerts of this chat and its waiting / promised state
    if (!ce && d.v6) {
      if (aiWarning(d)) put('v6w', JSON.stringify([d.v6.ai_warning, isAdmin()]), () => aiWarnLine(d.v6.ai_warning, d));
      for (const al of d.v6.alerts || []) if (V6_ALERT[al.kind]) put(`v6a:${al.kind}`, JSON.stringify([al.kind, al.since_at, al.reason]), () => v6AlertLine(al));
      if (d.v6.state === 'waiting_customer' || d.v6.state === 'promised') put('v6s', JSON.stringify([d.v6.state, d.v6.remind_at, d.v6.reason]), () => v6StateLine(d.v6));
    }
    // forget nodes and media of lines that are gone
    for (const k of a.nodes.keys()) if (!used.has(k)) a.nodes.delete(k);
    for (const k of a.media.keys()) if (!used.has(k)) a.media.delete(k);
    const placed = inOrder(box, want);
    a.painted = true;
    if (d.messages.length) a.newest = Math.max(newest, tsOf(d.messages[d.messages.length - 1]));
    trPump();
    if (!dirty && placed) {
      if (scroll) box.scrollTop = box.scrollHeight;
      return;
    }
    if (!placed) reconcile(box, want);
    if (stick) box.scrollTop = box.scrollHeight;
    else keepAnchor(box, anchor);
    noteFresh(box);
    paintJump(a);
  }
  // The follow-up engine noticed something staff must act on (it never answers these itself).
  function alertLine(x) {
    const paid = x.kind === 'says_paid';
    return h('div', { class: `fu-alert${paid ? ' paid' : ''}`, role: 'status' }, icon(paid ? 'warn' : 'check', 'sm'),
      h('div', null, h('b', null, paid ? 'The customer says they paid' : 'The customer chose a plan'),
        h('span', null, paid ? 'Check the payment and activate. This note goes away once the purchase is recorded or the chat is marked complete.'
          : 'Send the payment details. This note goes away when someone replies.')));
  }
  // desk v6: one line per open alert (what to do), and the parked state. Never sent to the customer.
  const V6_DO = {
    says_paid: 'Check the payment and activate. This note goes away once the purchase is recorded or delivered.',
    customer_waiting: 'Answer the customer. This note goes away when someone replies.',
    ready_to_pay: 'Send the payment details. This note goes away when the Whish number is sent.',
    promise_open: 'Deliver what was promised, or tell the customer when it will come.',
  };
  function v6AlertLine(al) {
    const d = V6_ALERT[al.kind];
    const red = d.cls.includes('paid');
    return h('div', { class: `fu-alert${red ? ' paid' : ''}`, role: 'status' }, icon(red ? 'warn' : d.ic, 'sm'),
      h('div', null, h('b', null, `${d.text}${al.since_at ? ' · since ' + fmtTime.format(new Date(al.since_at)) : ''}`),
        h('span', null, `${al.reason ? al.reason + '. ' : ''}${V6_DO[al.kind]}`)));
  }
  function v6StateLine(x) {
    const txt = x.state === 'promised' ? `Promise noted · back to staff at ${x.remind_at ? fmtTime.format(new Date(x.remind_at)) : 'the reminder time'}, or when the customer writes`
      : x.state === 'waiting_customer' ? 'Waiting for the customer · it comes back when they write' : null;
    if (!txt) return null;
    return h('div', { class: 'sched-msg', title: x.reason || '' }, h('div', { class: 'sched-when' }, icon('clock', 'xs'), txt),
      x.reason ? h('div', { class: 'sched-text' }, x.reason) : null);
  }
  // An automatic follow-up booked for this chat: faint, inside the chat only.
  function scheduledLine(f) {
    const at = new Date(f.due_at), dk = dayKey(at);
    const when = dk === dayKey(new Date(now())) ? fmtTime.format(at) : `${dayLabel(at, dk)} ${fmtTime.format(at)}`;
    return h('div', { class: 'sched-msg', title: 'Automatic follow-up. It is cancelled if anyone writes in this chat first.' },
      h('div', { class: 'sched-when' }, icon('clock', 'xs'), `Scheduled ${when}`),
      h('div', { class: 'sched-text' }, f.body));
  }
  const EVENT_KINDS = new Set(['relabel', 'label_add', 'label_remove', 'sys_label', 'stage', 'resolved', 'reopened', 'praise']);
  // Lines left out of the conversation (the Activity panel still lists them): h-complete / h-uncomplete move
  // with every solve and every customer message, and "Resolved by" / "Reopened" already say that; a system
  // label set by the rules or the AI is what the episode divider above shows.
  const autoLabel = (n) => /^h-?(un)?complete$/i.test(String(n || ''));
  function quietEvent(e) {
    const d = e.detail || {};
    if (e.kind === 'label_add' || e.kind === 'label_remove') return autoLabel(e.label);
    if (e.kind === 'relabel') return autoLabel(e.label) && (!d.to || autoLabel(d.to));
    if (e.kind === 'sys_label') return e.actor === 'rule' || e.actor === 'ai' || e.actor === 'system';
    return false;
  }

  // a voice note player that works in every browser (js/voice.js); plain <audio> if that did not load
  function voicePlayer(url, latest, preload) {
    if (window.DeskVoice) return window.DeskVoice.player(url, { latest, preload });
    const audio = h('audio', { src: url, controls: true, preload: preload || 'none' });
    return { el: audio, audio };
  }

  // ---- media that survives polls
  // a.media: line key -> { el (what the bubble shows), media (img/audio/video), kind, url, latest }
  function keepMedia(key, kind, url, build) {
    const a = S.active;
    const hit = a && a.media.get(key);
    // same kind, or (BSB link -> our copy) an element that already plays / loaded: keep it
    if (hit && (hit.kind === kind || inUse(hit.media))) { hit.latest = url; return hit.el; }
    const ent = { kind, url, latest: url, el: null, media: null, key };
    build(ent);
    if (a) a.media.set(key, ent);
    return ent.el;
  }
  function inUse(el) {
    if (!el) return false;
    if (el.tagName === 'IMG') return el.complete && el.naturalWidth > 0;
    return !el.paused || el.currentTime > 0 || el.readyState > 0;
  }
  // A new signed link for a media element we already have: keep the element and its link (so
  // nothing reloads or restarts); remember the new link for when the old one fails or expires.
  function noteSrc(key, url) {
    const ent = S.active && S.active.media.get(key);
    if (!ent || !url) return;
    ent.latest = url;
    // a voice note / video whose link had failed for good gets the new link (nothing plays)
    const el = ent.media;
    if (ent.failed && el && el.tagName !== 'IMG' && el.getAttribute('src') !== url) {
      ent.failed = false; ent.retries = 0; ent.url = url; el.src = url;
    }
  }
  function noteMedia(d) {
    for (const m of d.messages) { const src = api.mediaSource(m); if (src) noteSrc(`m:${m.id}`, src.url); }
    for (const s of d.sends) if (s.media && s.media.url) noteSrc(`s:${s.request_id}`, s.media.url);
  }
  // On a load error, try the newest link once (an expired signed URL), keeping the position.
  function retryMedia(ent, onGiveUp) {
    const el = ent.media;
    el.addEventListener('play', () => { ent.wantPlay = true; });
    el.addEventListener('error', () => {
      const cur = el.getAttribute('src');
      if (ent.latest && ent.latest !== cur && (ent.retries || 0) < 3) {
        ent.retries = (ent.retries || 0) + 1; ent.url = ent.latest;
        const t = el.currentTime || 0, play = ent.wantPlay;
        el.src = ent.latest;
        if (el.tagName !== 'IMG') {
          if (t) el.addEventListener('loadedmetadata', () => { try { el.currentTime = t; } catch (e) { /* not seekable */ } }, { once: true });
          if (play) el.play().catch(() => {});
        }
        return;
      }
      if (!ent.relinking && ent.key && ent.key.startsWith('m:')) {
        ent.relinking = true;
        relink(ent).then((url) => {
          if (url && url !== el.getAttribute('src')) { ent.latest = ent.url = url; ent.failed = false; el.src = url; }
          else { ent.failed = true; if (onGiveUp) onGiveUp(); }
        });
        return;
      }
      ent.failed = true;
      if (onGiveUp) onGiveUp();
    });
  }
  // ------------------------------------------------------------------ chat history (older messages)
  //
  // Reaching the very top of a chat once loads a page of earlier messages; reaching it again loads the
  // whole history (page after page, in the background). Everything loaded stays in memory and is drawn
  // as you scroll up (a long history is never drawn at once), keeping the message you are reading in place.
  // The 4-second poll only refreshes the newest messages and merges them in (mergeWindow), so nothing
  // loaded is ever thrown away. Pages ask for messages up to 1 ms after the oldest one we have and drop
  // repeats by id, so messages sharing a second at a page edge are never skipped.
  const PAGE_FEW = 120, PAGE_ALL = 300;     // the server sends at most 300 per call
  const POLL_WINDOW = 120;                  // newest messages refreshed by the poll once older ones are loaded
  const RENDER_MAX = 200, RENDER_START = 120, REVEAL = 300, DRAW_MAX = 2500;
  const newHist = () => ({ hits: 0, busy: null, err: null, armed: true, extended: false, pre: null, stop: false, quietUntil: 0, flash: null });
  const tsCache = new WeakMap();
  function tsOf(m) { let t = tsCache.get(m); if (t === undefined) { t = Date.parse(m.ts); tsCache.set(m, t); } return t; }
  const msgKey = (m) => ({ t: tsOf(m), id: m.id });
  const cmpMsg = (x, y) => (tsOf(x) - tsOf(y)) || (x.id - y.id);
  // index of the first message at or after the floor (messages are oldest first)
  function floorIndex(list, fl) {
    let lo = 0, hi = list.length;
    while (lo < hi) { const mid = (lo + hi) >> 1, m = list[mid], t = tsOf(m); if (t < fl.t || (t === fl.t && m.id < fl.id)) lo = mid + 1; else hi = mid; }
    return lo;
  }
  const sigCache = new WeakMap();
  function msgSig(m) {
    let v = sigCache.get(m);
    if (v === undefined) { v = JSON.stringify([m.text, m.status, m.dir, m.ts, m.by, m.media_type, m.quoted, m.ad, m.ref, m.ai, m.w2w ? [m.w2w.status, m.w2w.amount, m.w2w.other] : 0]); sigCache.set(m, v); }
    return v;
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  // A poll answer (the newest `limit` messages) merged into what is already loaded.
  function mergeWindow(a, prev, d) {
    if (!prev || !prev.messages.length || !d.messages.length || prev.conv.contact !== d.conv.contact) return d;
    const winOld = tsOf(d.messages[0]);
    const inWin = new Set(d.messages.map((m) => m.id));
    // The window must touch what we had; after a long time away it may not, and then the old part
    // would leave a hole: start again from the window (scrolling up loads the rest again).
    let touches = false;
    for (let i = prev.messages.length - 1; i >= 0; i--) {
      const m = prev.messages[i];
      if (inWin.has(m.id)) { touches = true; break; }
      if (tsOf(m) < winOld) break;
    }
    if (!touches) { a.hist = newHist(); a.floor = null; a.ceil = null; return d; }
    const keep = [];
    for (const m of prev.messages) { if (tsOf(m) > winOld) break; if (!inWin.has(m.id)) keep.push(m); }
    const out = Object.assign({}, d, { messages: keep.concat(d.messages), more: prev.more });
    out.events = mergeEvents(prev.events.filter((e) => Date.parse(e.at) < winOld), d.events);
    const sends = new Set(d.sends.map((x) => x.request_id));
    out.sends = prev.sends.filter((x) => Date.parse(x.at) < winOld && !sends.has(x.request_id)).concat(d.sends);
    return out;
  }
  // Older messages (a `chat` answer with `before`) put in front of what is loaded. Returns how many were new.
  function mergeOlder(a, d) {
    const cur = a.data;
    const have = new Set(cur.messages.map((m) => m.id));
    const add = d.messages.filter((m) => !have.has(m.id));
    if (add.length) {
      const all = add.concat(cur.messages);
      // same-second ties at the page edge can interleave: sort only then
      if (cur.messages.length && tsOf(add[add.length - 1]) >= tsOf(cur.messages[0])) all.sort(cmpMsg);
      cur.messages = all;
    }
    cur.events = mergeEvents(d.events || [], cur.events);
    const sends = new Set(cur.sends.map((x) => x.request_id));
    cur.sends = (d.sends || []).filter((x) => !sends.has(x.request_id)).concat(cur.sends);
    a.loaded = cur.messages.length;
    a.hist.extended = true;
    return add.length;
  }
  // One page before the oldest loaded message, retried twice on a network error.
  async function fetchOlder(a, limit, strict) {
    const first = a.data && a.data.messages[0];
    if (!first) return { messages: [], events: [], sends: [] };
    const before = new Date(tsOf(first) + (strict ? 0 : 1)).toISOString();
    for (let attempt = 0; ; attempt++) {
      try { return await api.call('chat', { contact: a.contact, limit, before }); }
      catch (e) {
        if (attempt >= 2 || S.active !== a || (e.status >= 400 && e.status < 500)) throw e;
        await wait(700 * 2 ** attempt);
      }
    }
  }
  // Apply one older page; returns false when the beginning of the chat was reached.
  function takeOlder(a, d, limit) {
    const added = mergeOlder(a, d);
    const full = d.messages.length >= limit;
    if (!full || (!added && a.hist.strict)) { a.data.more = false; a.hist.flash = 'start'; return false; }
    a.hist.strict = !added;   // a whole page of repeats (one very busy second): step past it once
    a.data.more = true;
    return true;
  }
  const hiddenCount = (a) => (a.floor && a.data ? floorIndex(a.data.messages, a.floor) : 0);
  // first reach of the top: a page of earlier messages
  async function loadFew(a) {
    if (a.hist.busy || !a.data || !a.data.more) return;
    a.hist.busy = 'few'; a.hist.err = null; paintHist(a);
    try {
      const d = (a.hist.pre && await a.hist.pre.catch(() => null)) || await fetchOlder(a, PAGE_FEW);
      a.hist.pre = null;
      if (S.active !== a) return;
      takeOlder(a, d, PAGE_FEW);
      a.hist.hits = 1;
      if (a.floor) a.floor = msgKey(a.data.messages[0]);   // drawn at once: this is what was asked for
    } catch (e) {
      if (S.active === a) a.hist.err = 'few';
    } finally {
      if (S.active === a) { a.hist.busy = null; a.hist.quietUntil = Date.now() + 600; renderMessages(false); paintHist(a); }
    }
  }
  // second reach of the top: everything, page after page; what arrives is drawn as you scroll up
  async function loadAll(a) {
    if (a.hist.busy || !a.data || !a.data.more) return;
    if (a.data.messages.length) a.floor = a.floor || msgKey(a.data.messages[0]);
    a.hist.busy = 'all'; a.hist.err = null; a.hist.stop = false; a.hist.hits = 2; a.hist.startN = a.data.messages.length;
    paintHist(a); renderMessages(false);
    try {
      for (;;) {
        if (S.active !== a || a.hist.stop) break;
        const d = await fetchOlder(a, PAGE_ALL, a.hist.strict);
        if (S.active !== a) return;
        const more = takeOlder(a, d, PAGE_ALL);
        paintHist(a);
        if (a.hist.waiting) { a.hist.waiting = false; reveal(a); }
        if (!more) break;
        await wait(document.hidden ? 1500 : 40);   // let the page breathe between pages
      }
    } catch (e) {
      if (S.active === a) a.hist.err = 'all';
    } finally {
      if (S.active === a) {
        a.hist.busy = null; a.hist.waiting = false;
        if (!a.hist.err && !a.hist.stop) a.hist.flash = 'done';
        renderMessages(false); paintHist(a);
        cachePut(a.contact, a.data, a.sig, a.srvSig, a.hist);
      }
    }
  }
  // Draw REVEAL more of the messages already in memory, above what is shown.
  function reveal(a) {
    if (!a.floor || !a.data) return false;
    const i = floorIndex(a.data.messages, a.floor);
    if (i <= 0) return false;
    const lo = Math.max(0, i - REVEAL);
    a.floor = msgKey(a.data.messages[lo]);
    const hi = a.ceil ? floorIndex(a.data.messages, a.ceil) : a.data.messages.length - 1;
    if (hi - lo + 1 > DRAW_MAX) a.ceil = msgKey(a.data.messages[lo + DRAW_MAX - 1]);
    renderMessages(false);
    return true;
  }
  // back down towards the newest: draw what was left out below, drop what is far above
  function revealDown(a) {
    if (!a.ceil || !a.data) return false;
    const L = a.data.messages, ci = floorIndex(L, a.ceil);
    const hi = ci + REVEAL;
    a.ceil = hi >= L.length - 1 ? null : msgKey(L[hi]);
    const end = a.ceil ? hi : L.length - 1;
    const lo = a.floor ? floorIndex(L, a.floor) : 0;
    if (end - lo + 1 > DRAW_MAX) a.floor = msgKey(L[end - DRAW_MAX + 1]);
    renderMessages(false);
    return true;
  }
  // The user reached the very top (scroll, wheel, swipe, or a click on the top line).
  function histTop(box) {
    const a = S.active;
    if (!a || !a.data || Date.now() < a.hist.quietUntil) return;
    if (reveal(a)) return;
    if (a.hist.busy === 'all') { a.hist.waiting = true; return; }
    if (a.hist.busy || !a.data.more) return;
    a.hist.quietUntil = Date.now() + 600;
    if (a.hist.hits === 0) loadFew(a); else loadAll(a);
  }
  function histHome() {
    const box = $('#msgs'), a = S.active;
    if (!box || !a) return;
    if (box.scrollTop > 4) { box._stick = false; box.scrollTop = 0; return; }   // the scroll event does the rest
    a.hist.armed = false; a.hist.quietUntil = 0; histTop(box);
  }
  let histRaf = 0;
  function histScroll(box) {
    if (histRaf) return;
    histRaf = requestAnimationFrame(() => {
      histRaf = 0;
      const a = S.active;
      if (!a || !a.data) return;
      paintJump(a);
      // memory first: draw more well before the top comes into view, so scrolling never stops
      if (box.scrollTop < box.clientHeight * 1.5 && hiddenCount(a) > 0) { reveal(a); return; }
      if (a.ceil && box.scrollHeight - box.scrollTop - box.clientHeight < box.clientHeight * 1.5) { revealDown(a); return; }
      // a page of earlier messages is fetched while you scroll towards the top, so the first reach is instant
      const up = box.scrollTop < (box._lastTop ?? Infinity);
      box._lastTop = box.scrollTop;
      if (up && a.hist.hits === 0 && !a.hist.pre && !a.hist.busy && a.data.more && box.scrollTop < box.clientHeight * 2) {
        a.hist.pre = fetchOlder(a, PAGE_FEW);
        a.hist.pre.catch(() => { a.hist.pre = null; });
      }
      if (box.scrollTop <= 4) { if (a.hist.armed) { a.hist.armed = false; histTop(box); } }
      else if (box.scrollTop > 48) a.hist.armed = true;
    });
  }
  // What the first line of the chat says (drawn by renderMessages under the key 'top').
  function topInfo(a) {
    const d = a.data;
    if (!d || !d.messages.length) return null;
    const hidden = hiddenCount(a);
    if (hidden) return { k: 'hidden', n: hidden };
    if (a.hist.busy) return { k: 'loading', all: a.hist.busy === 'all' };
    if (a.hist.err) return { k: 'error', all: a.hist.err === 'all' };
    if (d.more) return { k: 'more', hits: a.hist.hits };
    return { k: 'start', at: d.messages[0].ts, n: a.hist.extended ? d.messages.length : 0 };
  }
  function topRow(t) {
    const b = (txt, fn, cls = '') => h('button', { class: `hist-btn ${cls}`, type: 'button', onclick: fn }, txt);
    const A = () => S.active;
    if (t.k === 'hidden') {
      return h('div', { class: 'hist-top' }, b(`${t.n.toLocaleString('en-US')} earlier message${t.n === 1 ? '' : 's'}`, () => { const a = A(); if (a) reveal(a); }));
    }
    if (t.k === 'loading') {
      return h('div', { class: 'hist-top loading' }, h('span', { class: 'hist-spin', 'aria-hidden': 'true' }), t.all ? 'Loading the whole history…' : 'Loading earlier messages…');
    }
    if (t.k === 'error') {
      return h('div', { class: 'hist-top err' }, icon('warn', 'xs'), 'Earlier messages did not load.',
        b('Try again', () => { const a = A(); if (a) { a.hist.err = null; a.hist.armed = true; (t.all ? loadAll : loadFew)(a); } }, 'strong'));
    }
    if (t.k === 'more') {
      return h('div', { class: 'hist-top hint' },
        h('span', { class: 'hist-arrow', 'aria-hidden': 'true' }, '↑'),
        t.hits ? 'Scroll to the top again to load the whole history' : 'Scroll to the top for earlier messages',
        t.hits ? null : b('Earlier', () => { const a = A(); if (a) loadFew(a); }),
        b('Whole history', () => { const a = A(); if (a) loadAll(a); }));
    }
    const first = new Date(t.at);
    return h('div', { class: 'hist-top start' }, h('span', { class: 'hist-dot', 'aria-hidden': 'true' }),
      `Start of the conversation · ${fmtDayY.format(first)}${t.n ? ` · ${t.n.toLocaleString('en-US')} messages` : ''}`);
  }
  // The floating line over the chat while the whole history loads, and a short "done" after.
  let flashTimer = 0;
  function paintHist(a) {
    const el = $('#histFloat');
    if (!el || S.active !== a) return;
    const d = a.data;
    let body = null, cls = '';
    if (a.hist.busy === 'all') {
      const n = d.messages.length - (a.hist.startN || 0);
      const txt = `Loading the whole history · ${n.toLocaleString('en-US')} earlier message${n === 1 ? '' : 's'}`;
      const sub = d.messages.length ? ` · back to ${fmtMonthY.format(new Date(d.messages[0].ts))}` : '';
      // built once, then only the words change: a Stop button rebuilt on every page could swallow a click
      if (el._mode === 'all' && el._txt) { el._txt.textContent = txt; el._sub.textContent = sub; el.className = 'hist-float on'; return; }
      el._txt = h('span', null, txt); el._sub = h('span', { class: 'hist-sub' }, sub);
      el._mode = 'all';
      el.className = 'hist-float on';
      el.replaceChildren(h('div', { class: 'hist-pill' }, h('span', { class: 'hist-spin', 'aria-hidden': 'true' }),
        h('span', null, el._txt, el._sub),
        h('button', { class: 'hist-btn', type: 'button', onclick: () => { a.hist.stop = true; el._txt.textContent = 'Stopping…'; } }, 'Stop')));
      return;
    }
    el._mode = null;
    if (a.hist.flash === 'done' || (a.hist.flash === 'start' && a.hist.hits >= 2)) {
      cls = 'ok';
      body = [icon('check', 'xs'), h('span', null, `Whole history loaded · ${d.messages.length.toLocaleString('en-US')} messages since ${fmtDayY.format(new Date(d.messages[0].ts))}`)];
      a.hist.flash = null;
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => { if (S.active === a && !a.hist.busy) { el.classList.remove('on'); } }, 3200);
    } else if (a.hist.err === 'all') {
      cls = 'err';
      body = [icon('warn', 'xs'), h('span', null, 'The whole history did not finish loading.'),
        h('button', { class: 'hist-btn strong', type: 'button', onclick: () => { a.hist.err = null; loadAll(a); } }, 'Try again')];
    }
    if (!body) { if (!el.classList.contains('ok')) el.classList.remove('on'); return; }
    el.className = `hist-float on ${cls}`;
    el.replaceChildren(h('div', { class: 'hist-pill' }, ...body));
  }
  // Scroll anchoring done by hand (the browser's own is off for .msgs): the first line in view keeps its place.
  function viewAnchor(box) {
    const kids = box.children, n = kids.length;
    if (!n) return null;
    const top = box.getBoundingClientRect().top;
    let lo = 0, hi = n - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (kids[mid].getBoundingClientRect().bottom <= top) lo = mid + 1; else hi = mid; }
    // a message bubble: day lines move to the start of their day when older messages of that day arrive,
    // and the status line at the top is rebuilt when its text changes
    let i = lo;
    while (i < n && !(kids[i].classList.contains('msg') && kids[i].dataset.id)) i++;
    const el = kids[i < n ? i : lo];
    return { el, id: el.dataset.id || null, y: el.getBoundingClientRect().top };
  }
  function keepAnchor(box, an) {
    if (!an) return;
    // the bubble may have been rebuilt (its grouping with the message above changed): find it again by id
    let el = an.el;
    if (!el.isConnected && an.id) el = box.querySelector(`.msg[data-id="${an.id}"]`);
    if (!el || !el.isConnected) return;
    const dy = el.getBoundingClientRect().top - an.y;
    if (dy) box.scrollTop += dy;
  }
  // A photo, voice player or transcript that grows after it was drawn: when it sits above what you are
  // reading, scroll by exactly what it grew, so the text in view does not move. (Measured per element, so
  // it never mixes up a size change with your own scrolling.)
  const lastH = new WeakMap();
  function holdView(box, entries) {
    if (!box.isConnected) return;
    const top = box.getBoundingClientRect().top;
    const changed = [];
    for (const e of entries) {
      const el = e.target;
      if (!el.isConnected) { box._sizes.unobserve(el); continue; }
      const hNow = e.borderBoxSize && e.borderBoxSize[0] ? e.borderBoxSize[0].blockSize : el.getBoundingClientRect().height;
      const hWas = lastH.get(el);
      lastH.set(el, hNow);
      if (hWas !== undefined && hNow !== hWas) changed.push({ y: el.getBoundingClientRect().top, d: hNow - hWas });
    }
    // top to bottom; each judged by where it was before the ones above it grew (they pushed it down)
    changed.sort((p, q) => p.y - q.y);
    let grow = 0;
    for (const c of changed) if (c.y - grow < top - 1) grow += c.d;   // it starts above the view
    if (box._stick) { box.scrollTop = box.scrollHeight; return; }
    if (!grow) return;
    // some browsers keep whole pixels only: carry the fraction over, or many photos add up to a visible jump
    const want = box.scrollTop + grow + (box._rest || 0);
    box.scrollTop = want;
    box._rest = Math.abs(want - box.scrollTop) < 1 ? want - box.scrollTop : 0;
  }
  function watchSize(box, node, may) {
    if (may && box._sizes && node) { box._sizes.observe(node); (box._fresh || (box._fresh = [])).push(node); }
    return node;
  }
  // the height a new bubble has when it is placed: a photo that loads before the first size report still counts
  function noteFresh(box) {
    const L = box._fresh;
    if (!L || !L.length) return;
    box._fresh = [];
    for (const el of L) if (el.isConnected && !lastH.has(el)) lastH.set(el, el.getBoundingClientRect().height);
  }
  // "↓" back to the newest messages, with how many arrived while you were reading further up.
  function paintJump(a) {
    const el = $('#jumpFloat'), box = $('#msgs');
    if (!el || !box || S.active !== a) return;
    const far = !!a.ceil || box.scrollHeight - box.scrollTop - box.clientHeight > box.clientHeight * 0.8;
    if (!far) a.unseen = 0;
    const key = `${far}|${a.unseen || 0}`;
    if (el._k === key) return;
    el._k = key;
    el.classList.toggle('on', far);
    el.replaceChildren(h('button', { class: 'jump-btn', type: 'button', title: 'Back to the newest messages (End)', 'aria-label': 'Back to the newest messages',
      onclick: () => jumpLatest() }, a.unseen ? h('span', { class: 'jump-n' }, a.unseen > 99 ? '99+' : String(a.unseen)) : null, icon('down')));
  }
  function jumpLatest() {
    const box = $('#msgs'), a = S.active;
    if (!box) return;
    if (a && a.ceil && a.data) {        // far back in a very long chat: draw the newest part again, at once
      a.ceil = null;
      a.floor = msgKey(a.data.messages[Math.max(0, a.data.messages.length - RENDER_START)]);
      renderMessages(true);
      return;
    }
    box._stick = true;
    // a short way glides; a long way jumps (photos loading on the way would cut a long glide short)
    const far = box.scrollHeight - box.scrollTop - box.clientHeight > box.clientHeight * 2;
    if (far || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      box.scrollTop = box.scrollHeight;
      if (far) once(box, 'jumped');
    } else box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
    if (a) { a.unseen = 0; paintJump(a); }
  }
  // A photo / voice note whose signed link expired (a chat open for over an hour, or history loaded long ago):
  // ask the server for that part of the chat again, once per message, and use the fresh link.
  const relinked = new Set();
  async function relink(ent) {
    const a = S.active;
    const id = ent && ent.key && ent.key.startsWith('m:') ? Number(ent.key.slice(2)) : NaN;
    if (!a || !a.data || !Number.isFinite(id) || relinked.has(a.contact + ':' + id)) return null;
    relinked.add(a.contact + ':' + id);
    const m = a.data.messages.find((x) => x.id === id);
    if (!m) return null;
    try {
      const d = await api.call('chat', { contact: a.contact, limit: 40, before: new Date(tsOf(m) + 1).toISOString() });
      if (S.active !== a) return null;
      const fresh = new Map(d.messages.map((x) => [x.id, x]));
      for (const x of a.data.messages) {
        const f = fresh.get(x.id);
        if (f && f.media && f.media !== x.media) { x.media = f.media; noteSrc(`m:${x.id}`, f.media); relinked.add(a.contact + ':' + x.id); }
      }
      const src = api.mediaSource(fresh.get(id) || {});
      return src ? src.url : null;
    } catch (e) { return null; }
  }
  function mergeEvents(a, b) {
    const seen = new Set();
    return [...a, ...b].filter((e) => { const k = e.at + e.kind + e.label; if (seen.has(k)) return false; seen.add(k); return true; });
  }
  function jumpTo(id) {
    let el = document.querySelector(`.msg[data-id="${id}"]`);
    const a = S.active;
    if (!el && a && a.data && (a.floor || a.ceil)) {
      const L = a.data.messages, i = L.findIndex((x) => x.id === id);
      if (i >= 0) {
        const lo = Math.max(0, i - 20);
        a.floor = msgKey(L[lo]);
        a.ceil = L.length - lo > DRAW_MAX ? msgKey(L[lo + DRAW_MAX - 1]) : null;
        renderMessages(false); el = document.querySelector(`.msg[data-id="${id}"]`);
      }
    }
    if (!el) { toast(a && a.data && a.data.more ? 'That message is further up: scroll to the top to load earlier messages' : 'That message is not in this chat'); return; }
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 1400);
  }

  function eventLine(e) {
    const t = h('span', { class: 't' }, fmtTime.format(new Date(e.at)));
    const dd = e.detail || {};
    const who = e.actor === 'ai' ? 'AI' : e.actor === 'rule' ? 'Rule' : e.actor === 'system' ? 'System' : e.actor;
    switch (e.kind) {
      case 'relabel':
        return h('div', { class: 'ev' }, 'Customer wrote · ', h('b', null, e.label), dd.to ? [' → ', h('b', null, dd.to)] : ' removed', ' ', t);
      case 'label_add': {
        const was = dd.replaced && dd.replaced.length ? dd.replaced.join(', ') : null;
        if (was) return h('div', { class: 'ev' }, h('b', null, e.actor), ' · ', was, ' → ', h('b', null, e.label), ' ', t);
        return h('div', { class: 'ev' }, h('b', null, e.actor), ' added ', h('b', null, e.label), ' ', t);
      }
      case 'label_remove':
        return h('div', { class: 'ev' }, h('b', null, e.actor), ' removed ', h('b', null, e.label), ' ', t);
      case 'sys_label':
        return h('div', { class: 'ev sys-ev' }, icon('zap', 'xs'), ' ', h('b', null, who), ` set the system label ${dd.to}${dd.product ? ' · ' + (PRODUCTS[dd.product] || dd.product) : ''}${dd.confidence && e.actor === 'ai' ? ` (${Math.round(dd.confidence * 100)}%)` : ''}`, ' ', t);
      case 'stage':
        return h('div', { class: 'ev sys-ev' }, h('b', null, who), dd.to ? ` set the stage to ${STAGES[dd.to] || dd.to}` : ' put the stage back to automatic', ' ', t);
      case 'resolved':
        if (dd.kind === 'sales') return h('div', { class: 'ev ok-ev' }, icon('check', 'xs'), ' Marked complete by ', h('b', null, who), ' ', t);
        return h('div', { class: 'ev ok-ev' }, icon('check', 'xs'), ' Resolved by ', h('b', null, who), dd.title ? ` · ${dd.title}` : '', ' ', t);
      case 'reopened':
        if (dd.audit) return h('div', { class: 'ev warn-ev' }, '↺ ', h('b', null, who), ' marked this unsolved after the AI check', dd.reason ? `: ${dd.reason}` : '', ' ', t);
        if (dd.kind === 'sales') return h('div', { class: 'ev warn-ev' }, e.actor === 'customer' ? '↺ The customer wrote again: not complete any more' : ['↺ Put back in Unresolved by ', h('b', null, who)], ' ', t);
        return h('div', { class: 'ev warn-ev' }, e.actor === 'customer' ? '↺ Reopened: the customer wrote again' : ['↺ Reopened by ', h('b', null, who)], ' ', t);
      case 'praise': {
        // internal note: "⭐ Well handled, Charbel · Owner · 21 Nov, 00:41" (+ the note)
        const to = firstName(dd.staff);
        const at = new Date(e.at);
        const el = h('div', { class: 'ev praise-ev', title: `${fmtFull.format(at)} · a note for the team; the customer does not see it` },
          h('span', { class: 'praise-main' }, h('span', { class: 'praise-star', 'aria-hidden': 'true' }, '⭐'), h('b', null, to ? `Well handled, ${to}` : 'Well handled'),
            who ? ` · ${who}` : '', ' · ', h('span', { class: 't' }, `${fmtDate.format(at)}, ${fmtTime.format(at)}`),
            praiseMine(e) ? h('button', { class: 'link praise-undo', title: 'Take this star back', onclick: () => praiseUndo(dd.id) }, 'Remove') : null),
          dd.note ? h('span', { class: 'praise-note', dir: 'auto' }, String(dd.note)) : null);
        praiseShine(el, dd.id);
        return el;
      }
      default:
        return null;
    }
  }

  // ---- voice notes as text
  // The server keeps the text of a voice note once somebody asked for it (`transcript` on the message).
  // The page asks by itself for the voice notes of the last 24 h in the open chat (two at a time,
  // newest first, each message once per page load); older ones get a small "Show text" button.
  // The text sits in its own line under the player and is patched in place: the bubble and the
  // player are never rebuilt for it, so a voice note keeps playing.
  const transcripts = new Map();   // message id -> { state: 'loading' | 'ok' | 'failed', text }
  const TR_AUTO_MS = 24 * 3600000;
  let trBusy = 0;
  const trAhead = [];              // { contact, id } of chats fetched ahead
  const isVoiceIn = (m) => {
    const t = String(m.media_type || '').toLowerCase();
    return m.dir !== 'Outgoing' && /audio|voice|ptt/.test(t) && !/image|sticker|video|reel|document|file/.test(t);
  };
  const trStored = (m) => { const src = api.mediaSource(m); return !!(src && src.ours); };   // only our own copy can be read
  function trSet(id, v) {
    transcripts.delete(id);
    transcripts.set(id, v);
    if (transcripts.size > 600) transcripts.delete(transcripts.keys().next().value);
    const el = S.active && S.active.tr && S.active.tr.get(id);
    if (el) trPaint(el);
    if (v.state !== 'loading' && S.active && !S.active.shown) gate(S.active);
  }
  // what the server already knows goes straight into the cache
  function trSync(m) {
    if (typeof m.transcript !== 'string') return;
    const t = transcripts.get(m.id);
    if (!t || t.state !== 'ok' || t.text !== m.transcript.trim()) trSet(m.id, { state: 'ok', text: m.transcript.trim() });
  }
  function trNode(m) {
    const a = S.active;
    if (!a || !serverNew || !isVoiceIn(m)) return null;
    trSync(m);
    a.tr = a.tr || new Map();
    let el = a.tr.get(m.id);
    if (!el) { el = h('div', { class: 'tr-line' }); a.tr.set(m.id, el); }
    el._m = m; el._c = a.contact;
    trPaint(el);
    return el;
  }
  function trPaint(el) {
    const m = el._m, t = transcripts.get(m.id);
    const key = t ? `${t.state}|${t.text || ''}` : trStored(m) ? 'ask' : 'none';
    if (el._k === key) return;
    el._k = key;
    el.hidden = key === 'none';
    el.classList.toggle('quiet', !t || t.state !== 'ok' || !t.text);
    if (!t || t.state === 'failed') {
      el.replaceChildren(...(key === 'none' ? [] : [h('button', { class: 'tr-ask', type: 'button', title: 'Write out what is said in this voice note', onclick: () => trAsk(el._c, m.id) }, 'Show text')]));
    } else if (t.state === 'loading') el.replaceChildren('Writing it out…');
    else el.replaceChildren(h('span', { dir: 'auto' }, t.text || '(no words heard)'));
    const box = el.closest('.msgs');
    if (box && box._stick) box.scrollTop = box.scrollHeight;
  }
  async function trAsk(contact, id) {
    const t = transcripts.get(id);
    if (t && t.state !== 'failed') return;
    trSet(id, { state: 'loading' });
    trBusy++;
    try {
      // an answer that never comes must not keep its place in the queue: after 20 s the line offers "Show text"
      const r = await Promise.race([api.call('transcribe', { contact, id }), wait(20000).then(() => { throw new Error('too slow'); })]);
      trSet(id, { state: 'ok', text: String((r && r.text) || '').trim() });
    } catch (e) { trSet(id, { state: 'failed' }); }   // no toast: the line offers "Show text" again
    finally { trBusy--; trPump(); }
  }
  function trPump() {
    const a = S.active;
    if (!serverNew || document.hidden || trBusy >= 3) return;
    const fresh = !a || !a.data ? [] : a.data.messages.filter((m) => isVoiceIn(m) && !transcripts.has(m.id) && typeof m.transcript !== 'string' && trStored(m) && now() - Date.parse(m.ts) < TR_AUTO_MS)
      .sort((x, y) => Date.parse(y.ts) - Date.parse(x.ts));
    for (const m of fresh) { if (trBusy >= 3) break; trAsk(a.contact, m.id); }
    // then those of the chats fetched ahead, never in the way of the open chat
    while (trBusy < 2 && trAhead.length) { const x = trAhead.pop(); trAsk(x.contact, x.id); }
  }

  function bubble(m, first, reacts) {
    const out = m.dir === 'Outgoing';
    const media = String(m.media_type || '').toLowerCase();
    let text = m.text || '';
    const cls = `msg ${out ? 'out' : 'in'}${first ? ' first' : ''}`;
    if (isReaction(m)) {
      return h('div', { class: `msg ${out ? 'out' : 'in'} reaction`, dataset: { id: m.id } }, `${out ? 'You' : 'Customer'} reacted ${reactionEmoji(m)}`,
        m.quoted ? h('button', { class: 'link', onclick: () => jumpTo(m.quoted.id) }, ` to “${String(m.quoted.text || '').slice(0, 40)}”`) : null);
    }
    // replies: the quoted message (from the database, or from BSB's text block)
    let quote = null;
    const bsb = text.match(BSB_REPLY_RE);
    if (bsb) text = bsb[2];
    if (m.quoted || bsb) {
      const q = m.quoted;
      let qText = q ? q.text : cleanPreview(bsb[1]);
      if (/^\[Outgoing Message\]$/.test(String(qText).trim())) qText = 'a message sent from the BSB app';
      quote = h('button', { class: `quote ${q && q.dir === 'Outgoing' ? 'q-out' : 'q-in'}`, title: q ? 'Go to that message' : '', onclick: q ? () => jumpTo(q.id) : null },
        h('b', null, q ? (q.dir === 'Outgoing' ? 'You' : 'Customer') : 'Reply to'), h('span', null, String(qText || '').slice(0, 160)));
    }
    let body;
    if (text === '[Outgoing Message]') body = h('em', { class: 'muted' }, 'Sent from the BSB app (text not available)');
    else if (media === 'call') body = h('em', null, /missed/i.test(text) ? '📞 Missed call' : '📞 Call');
    else {
      const clean = text.replace(/^(🎤 \*Voice Message\*|🎵 \*Audio Message\*|📎 \*Media Received\*|📷 Image|🎉 \*Sticker Received\*|🎥 Video|🎵 Audio|📎 Attachment[^\n]*)\s*/u, '');
      body = clean ? richText(clean) : null;
    }
    const mediaEl = mediaNode(m, media);
    const ad = m.ad && (m.ad.headline || m.ad.link)
      ? h(m.ad.link && /^https?:/.test(m.ad.link) ? 'a' : 'div', { class: 'ad', href: m.ad.link && /^https?:/.test(m.ad.link) ? m.ad.link : null, target: '_blank', rel: 'noopener noreferrer' },
        h('small', null, 'From an ad'), m.ad.headline || m.ad.link, m.ad.description ? h('span', { class: 'muted' }, m.ad.description) : null)
      : null;
    const rx = reacts && reacts.length ? h('div', { class: 'reacts', title: reacts.map((r) => `${r.out ? 'You' : 'Customer'} ${r.emoji}`).join(', ') }, reacts.map((r) => r.emoji).join('')) : null;
    return h('div', { class: `${cls}${rx ? ' has-react' : ''}`, dataset: { id: m.id } }, ad, quote, mediaEl, mediaEl ? trNode(m) : null,
      body || (!mediaEl ? h('em', { class: 'muted' }, media || 'message') : null), window.DeskWhish ? window.DeskWhish.badge(m) : null, meta(m), rx);
  }
  // Why an automatic reply went out (key ai on a message / send, from desk.chat: leadcatch.log.why 'late' | 'night' | 'instant' |
  // 'unattended', or any value an engine sets later). Staff see the small grey "sent by AI" next to the time; the customer does
  // not. v8 (owner 2026-12-12): the red "sent by AI because you took too long to reply" note under a late reply is gone.
  const AI_TIP = 'Staff see this note. The customer does not.';
  const aiNight = (ai) => (typeof ai === 'string' && ai ? h('span', { class: 'ai-tag', title: AI_TIP }, 'sent by AI') : null);
  function meta(m) {
    const out = m.dir === 'Outgoing';
    const st = out ? ({ Read: '✓✓', Played: '✓✓', Delivered: '✓✓', Sent: '✓', Failed: '⚠ failed' }[m.status] || '') : '';
    return h('span', { class: 'meta', title: fmtFull.format(new Date(m.ts)) },
      out && m.by ? h('span', { class: 'by' }, m.by) : null, out ? aiNight(m.ai) : null,
      fmtTime.format(new Date(m.ts)),
      st ? h('span', { class: `st${m.status === 'Read' || m.status === 'Played' ? ' read' : ''}${m.status === 'Failed' ? ' failed' : ''}` }, st) : null);
  }
  function sendBubble(s, first) {
    const failed = s.status === 'failed';
    const md = s.media;
    const mediaEl = md && md.url ? keepMedia(`s:${s.request_id}`, md.type, md.url, (ent) => {
      if (md.type === 'image') {
        ent.el = ent.media = h('img', { src: md.url, class: 'media-img', alt: 'photo', referrerpolicy: 'no-referrer', onclick: () => lightbox(ent.media.getAttribute('src'), ent.media) });
        retryMedia(ent, null);
      } else if (md.type === 'voice') {
        const pl = voicePlayer(md.url, () => ent.latest);
        ent.el = pl.el; ent.media = pl.audio;
        if (pl.audio) retryMedia(ent, null);
      } else ent.el = h('a', { class: 'doc', href: md.url, target: '_blank', rel: 'noopener noreferrer' }, icon('file', 'sm'), md.name || 'file');
    }) : null;
    return h('div', { class: `msg out pending${failed ? ' failed' : ''}${first ? ' first' : ''}` }, mediaEl, s.body ? richText(s.body) : null,
      h('span', { class: 'meta' }, h('span', { class: 'by' }, s.actor), aiNight(s.ai), fmtTime.format(new Date(s.at)),
        failed ? h('span', { class: 'bad' }, ` not sent: ${s.error || 'error'}`) : s.status === 'sending' ? ' sending…' : h('span', { class: 'st', title: 'Sent; waiting for BSB to confirm' }, '✓')));
  }
  function pendingBubble(p, first) {
    const file = p.media && !p.preview ? h('span', { class: 'doc' }, icon('file', 'sm'), p.media.kind === 'voice' ? 'Voice note' : p.media.filename || 'file') : null;
    return h('div', { class: `msg out pending ${p.status}${first ? ' first' : ''}` }, p.preview || file, p.text ? richText(p.text) : null,
      h('span', { class: 'meta' }, p.status === 'failed'
        ? [h('span', { class: 'bad' }, `${/^not sent/.test(p.error || '') ? '' : 'not sent: '}${p.error || 'error'} `),
          h('span', { title: fmtFull.format(new Date(p.at)) }, `written ${fmtTime.format(new Date(p.at))} · ${p.kept ? 'saved on this device ' : ''}`),
          p.lost ? null : h('button', { class: 'link', onclick: () => retry(p) }, 'retry'), p.lost ? null : ' · ',
          h('button', { class: 'link', onclick: () => dropPending(p) }, 'discard')]
        : 'sending…'));
  }
  function richText(text) {
    const el = h('div', { class: 'text' });
    for (const part of String(text).split(/(https?:\/\/[^\s<>"']+)/g)) {
      if (/^https?:\/\//.test(part)) {
        el.append(h('a', { href: part, target: '_blank', rel: 'noopener noreferrer nofollow' }, part.length > 60 ? part.slice(0, 57) + '…' : part));
      } else {
        for (const b of part.split(/(\*[^*\n]{1,200}\*)/g)) el.append(/^\*[^*\n]+\*$/.test(b) ? h('strong', null, b.slice(1, -1)) : document.createTextNode(b));
      }
    }
    return el;
  }
  function mediaNode(m, media) {
    if (!/(image|audio|video|sticker|voice|ptt|reel|document|file)/.test(media)) return null;
    const src = api.mediaSource(m);
    const isImg = /image|sticker/.test(media);
    const isVid = /video|reel/.test(media);
    const isDoc = /document|file/.test(media);
    if (!src) {
      const what = isImg ? '🖼 Photo' : isVid ? '🎬 Video' : isDoc ? '📄 Document' : '🎤 Voice note';
      // the media job copies new files within ~10 minutes; one still missing hours later never will be
      const old = now() - Date.parse(m.ts) > 6 * 3600000;
      return h('div', { class: 'media-missing', title: old ? 'This file was never saved on our side (BSB no longer has it)' : 'Not copied into our storage yet; the media job copies it within a few minutes' },
        what, h('span', { class: 'muted' }, old ? ' · not available' : ' · copying…'));
    }
    const kind = `${isImg ? 'img' : isVid ? 'vid' : isDoc ? 'doc' : 'aud'}|${src.ours ? 'o' : 'r'}|${media}`;
    // the same element for this message id across polls (see keepMedia)
    return keepMedia(`m:${m.id}`, kind, src.url, (ent) => {
      const badge = src.ours ? null : h('span', { class: 'media-src', title: 'Shown from the BSB / Instagram link until our copy is ready' }, 'BSB link');
      if (isImg) {
        const ready = warmPics.get(src.url);
        warmPics.delete(src.url);
        const cls = `media-img${/sticker/.test(media) ? ' sticker' : ''}`, open = () => lightbox(img.getAttribute('src'), img);
        const img = ready && ready.complete && ready.naturalWidth ? ready : h('img', { src: src.url, loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
        img.alt = 'photo'; img.className = cls; img.addEventListener('click', open);
        ent.media = img;
        retryMedia(ent, () => {
          api.report('media', 'photo did not load', { ours: !!src.ours, tries: ent.retries || 0 });
          const box = h('div', { class: 'media-missing' }, '🖼 Photo did not load · ',
            h('button', { class: 'link', type: 'button', onclick: () => {
              ent.failed = false; ent.retries = 0; ent.url = ent.latest || ent.url;
              img.src = ent.url + (ent.url.includes('?') ? '&' : '?') + 'r=' + Date.now();
              box.replaceWith(img);
            } }, 'Retry'));
          if (img.isConnected) img.replaceWith(box);
        });
        // a photo that finishes loading while the chat is at the bottom keeps it at the bottom
        img.addEventListener('load', () => { const box = img.closest('.msgs'); if (box && box._stick) box.scrollTop = box.scrollHeight; }, { once: true });
        ent.el = h('div', { class: 'media' }, img, badge);
      } else if (isVid) {
        ent.media = h('video', { src: src.url, controls: true, preload: 'metadata', class: 'media-video' });
        retryMedia(ent, null);
        ent.el = h('div', { class: 'media' }, ent.media, badge);
      } else if (isDoc) {
        ent.el = h('a', { class: 'doc', href: src.url, target: '_blank', rel: 'noopener noreferrer' }, icon('file', 'sm'), (m.text || '').replace(/^📎\s*/, '').slice(0, 60) || 'Document');
        ent.el.addEventListener('click', () => { if (ent.latest) ent.el.href = ent.latest; });
      } else {
        // a recent one shows its length at once
        const pl = voicePlayer(src.url, () => ent.latest, src.ours && m.dir !== 'Outgoing' && now() - Date.parse(m.ts) < TR_AUTO_MS ? 'metadata' : 'none');
        ent.media = pl.audio;
        if (pl.audio) retryMedia(ent, null);
        ent.el = h('div', { class: 'media voice' }, pl.el, badge);
      }
    });
  }
  // ---- photo viewer
  // Opens fitted to the screen (tall screenshots included). Click or Z zooms to full size around the point
  // clicked; drag, scroll or the arrow keys look around. ← → go through the photos of this chat, Esc closes.
  // While it is open, no desk shortcut reaches the chat behind it (V must never solve a chat from here).
  let viewer = null;
  function lightbox(src, from) {
    closeViewer();
    const list = [...document.querySelectorAll('#msgs img.media-img:not(.sticker)')];
    let i = from ? list.indexOf(from) : -1;
    if (i < 0) i = list.findIndex((x) => x.getAttribute('src') === src);
    const img = h('img', { class: 'lb-img', alt: 'Photo', referrerpolicy: 'no-referrer', draggable: 'false' });
    const stage = h('div', { class: 'lb-stage' }, img);
    const count = h('span', { class: 'lb-count' }), cap = h('span', { class: 'lb-cap' });
    const status = h('div', { class: 'lb-status', role: 'status', 'aria-live': 'polite' });
    const btn = (ic, label, fn, cls = '') => h('button', { class: `lb-btn ${cls}`, type: 'button', title: label, 'aria-label': label,
      onclick: (e) => { e.stopPropagation(); fn(); } }, icon(ic));
    const prev = btn('left', 'Previous photo (←)', () => go(-1), 'lb-side lb-prev');
    const next = btn('right', 'Next photo (→)', () => go(1), 'lb-side lb-next');
    const zoomB = btn('zoomin', 'Zoom (Z)', () => zoom());
    const open = h('a', { class: 'lb-btn', target: '_blank', rel: 'noopener noreferrer', title: 'Open the original in a new tab', 'aria-label': 'Open the original in a new tab',
      onclick: (e) => e.stopPropagation() }, icon('ext'));
    const close = btn('x', 'Close (Esc)', () => closeViewer());
    const el = h('div', { class: 'lightbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Photo', tabindex: '-1' },
      h('div', { class: 'lb-top' }, h('div', { class: 'lb-info' }, count, cap), h('div', { class: 'lb-tools' }, zoomB, open, close)),
      stage, prev, next, status);
    const v = viewer = { el, back: document.activeElement, zoomed: false };

    function show(k) {
      const cur = list[k];
      const url = cur ? cur.getAttribute('src') : src;
      i = k;
      unzoom();
      el.classList.add('loading'); el.classList.remove('failed');
      status.replaceChildren(h('span', { class: 'hist-spin', 'aria-hidden': 'true' }));
      img.onload = () => { if (img.getAttribute('src') === url) { el.classList.remove('loading'); status.replaceChildren(); } };
      img.onerror = () => {
        el.classList.remove('loading'); el.classList.add('failed');
        status.replaceChildren(h('div', { class: 'lb-fail' }, 'This photo did not load.', h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, 'Open the original')));
      };
      img.src = url;
      open.href = url;
      // who sent it and when (from the message it belongs to)
      const bub = cur && cur.closest('.msg[data-id]');
      const m = bub && S.active && S.active.data ? S.active.data.messages.find((x) => String(x.id) === bub.dataset.id) : null;
      cap.textContent = m ? `${m.dir === 'Outgoing' ? (m.by || 'Sent') : 'Customer'} · ${fmtFull.format(new Date(m.ts))}` : '';
      count.textContent = list.length > 1 && k >= 0 ? `${k + 1} of ${list.length}` : '';
      prev.hidden = !(k > 0); next.hidden = !(k >= 0 && k < list.length - 1);
      for (const j of [k - 1, k + 1]) if (list[j]) { const pre = new Image(); pre.referrerPolicy = 'no-referrer'; pre.src = list[j].getAttribute('src'); }
    }
    function go(d) { const k = i + d; if (k >= 0 && k < list.length) show(k); }
    // zoom to the photo's own size (at least twice the fitted size), keeping the clicked point under the pointer
    function zoom(px, py) {
      if (v.zoomed) { unzoom(); return; }
      if (!img.naturalWidth) return;
      const r = img.getBoundingClientRect();
      const fx = px == null ? 0.5 : (px - r.left) / r.width, fy = py == null ? 0.5 : (py - r.top) / r.height;
      const w = Math.max(img.naturalWidth, r.width * 2);
      v.zoomed = true;
      el.classList.add('zoom');
      img.style.width = `${w}px`;
      zoomB.replaceChildren(icon('zoomout')); zoomB.title = 'Fit to screen (Z)';
      const sr = stage.getBoundingClientRect();
      stage.scrollLeft = fx * img.offsetWidth - (px == null ? sr.width / 2 : px - sr.left);
      stage.scrollTop = fy * img.offsetHeight - (py == null ? sr.height / 2 : py - sr.top);
    }
    function unzoom() {
      v.zoomed = false;
      el.classList.remove('zoom');
      img.style.width = '';
      zoomB.replaceChildren(icon('zoomin')); zoomB.title = 'Zoom (Z)';
    }
    // click: on the photo = zoom in / out; around it = close. A drag (looking around) is not a click.
    let drag = null;
    stage.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      // where it started (with the pointer captured for dragging, the release always lands on the stage)
      drag = { x: e.clientX, y: e.clientY, sl: stage.scrollLeft, st: stage.scrollTop, moved: false, id: e.pointerId, onImg: e.target === img };
      if (v.zoomed && e.pointerType === 'mouse') { stage.setPointerCapture(e.pointerId); e.preventDefault(); }
    });
    stage.addEventListener('pointermove', (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 6) drag.moved = true;
      if (v.zoomed && e.pointerType === 'mouse') { stage.scrollLeft = drag.sl - dx; stage.scrollTop = drag.st - dy; el.classList.add('dragging'); }
    });
    stage.addEventListener('pointerup', (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const d = drag; drag = null;
      el.classList.remove('dragging');
      const dx = e.clientX - d.x;
      // phone: a sideways swipe on a fitted photo goes to the next / previous one
      if (!v.zoomed && e.pointerType !== 'mouse' && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(e.clientY - d.y)) { go(dx < 0 ? 1 : -1); return; }
      if (d.moved) return;
      if (d.onImg) zoom(e.clientX, e.clientY);
      else closeViewer();
    });
    v.keys = (e) => {
      const k = e.key;
      // nothing typed here may reach the desk behind the photo
      e.stopPropagation();
      if (k === 'Escape') { e.preventDefault(); closeViewer(); return; }
      if (k === 'Tab') return;                       // keyboard users can still move between the buttons
      if ((e.ctrlKey || e.metaKey) && /^[cC]$/.test(k)) return;
      e.preventDefault();
      if (v.zoomed && /^Arrow/.test(k)) { const step = 80; if (k === 'ArrowLeft') stage.scrollLeft -= step; if (k === 'ArrowRight') stage.scrollLeft += step; if (k === 'ArrowUp') stage.scrollTop -= step; if (k === 'ArrowDown') stage.scrollTop += step; return; }
      if (k === 'ArrowLeft') go(-1);
      else if (k === 'ArrowRight') go(1);
      else if (k === 'z' || k === 'Z' || k === '+' || k === '=' || (k === '-' && v.zoomed)) zoom();
      else if ((k === 'Enter' || k === ' ') && document.activeElement && el.contains(document.activeElement)) document.activeElement.click();
    };
    document.addEventListener('keydown', v.keys, true);
    document.body.append(el);
    show(i);
    el.focus({ preventScroll: true });   // keys go to the viewer; Tab reaches its buttons
  }
  function closeViewer() {
    const v = viewer;
    if (!v) return;
    viewer = null;
    document.removeEventListener('keydown', v.keys, true);
    v.el.remove();
    if (v.back && v.back.isConnected && typeof v.back.focus === 'function') v.back.focus({ preventScroll: true });
  }


  // ---- composer

  function renderComposer() {
    // the box belongs to this chat: sendReply refuses if it is ever shown under another one
    const ta = h('textarea', { id: 'reply', rows: 1, placeholder: 'Write a reply…  (/ for quick replies)', value: S.active.draft || '', 'data-contact': S.active.contact });
    ta.addEventListener('input', () => {
      // "/" opens the quick replies and is not kept as a draft (it used to come back as a stuck "/")
      if (ta.value === '/') { ta.value = ''; autosize(ta); updateSend(); saveDraft(''); openQuick(); }
      else { autosize(ta); updateSend(); saveDraft(ta.value); }
      // colleagues see "… is replying" (only the fact that this box is being typed in is sent)
      askArmed(ta.value);
      const was = api.isTyping();
      api.noteTyping(!!ta.value.trim());
      if (!was && api.isTyping()) pollChat();
    });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        const both = (e.ctrlKey || e.metaKey) && !e.repeat, solve = both && S.active && S.active.shown && S.active.synced;
        const before = ta.value.trim();
        sendReply();
        if (solve && before && !ta.value) completeChat(true);
        else if (both && before && !ta.value) toast('Sent, not solved yet: press Esc, then V');
          // sent (the box emptied): solve it too; the check waits for the send
      }
    });
    ta.addEventListener('paste', (e) => {
      const f = [...(e.clipboardData || {}).files || []].find((x) => /^image\//.test(x.type));
      if (f) { e.preventDefault(); sendFile(f); }
    });
    const file = h('input', { type: 'file', id: 'fileIn', hidden: true, accept: 'image/jpeg,image/png,image/webp,application/pdf,.pdf,.doc,.docx,.xls,.xlsx,.txt' });
    file.addEventListener('change', () => { if (file.files[0]) sendFile(file.files[0]); file.value = ''; });
    $('#composerWrap').replaceChildren(h('div', { class: 'composer', id: 'composer' },
      h('div', { class: 'voicebar', id: 'voicebar', hidden: true }),
      h('div', { class: 'composer-box' },
        h('button', { class: 'icon-btn', title: 'Quick replies (/)', 'aria-label': 'Quick replies', onclick: openQuick }, icon('zap')),
        h('button', { class: 'icon-btn', id: 'attachBtn', title: 'Send a photo or a file (WhatsApp)', 'aria-label': 'Attach', onclick: () => file.click() }, icon('clip')),
        file, ta,
        h('button', { class: 'icon-btn', id: 'micBtn', title: 'Record a voice note (WhatsApp)', 'aria-label': 'Record a voice note', onclick: voiceStart }, icon('mic')),
        h('button', { class: 'send-btn', id: 'sendBtn', title: 'Send (Enter)', 'aria-label': 'Send', onclick: sendReply }, icon('send'))),
      h('div', { class: 'composer-foot' }, h('span', { id: 'composerNote' }), h('span', { id: 'charCount' }))));
    autosize(ta);
    renderComposerState();
  }
  function renderComposerState() {
    const comp = $('#composer');
    if (!comp || !S.active) return;
    const c = S.active.data ? S.active.data.conv : S.chats.find((x) => x.contact === S.active.contact);
    let closed = $('#composerClosed');
    const w = c ? windowInfo(c) : { open: true };
    if (c && !w.open) {
      comp.querySelector('.composer-box').hidden = true;
      comp.querySelector('.composer-foot').hidden = true;
      if (!closed) {
        closed = h('div', { class: 'composer-closed', id: 'composerClosed' }, icon('lock'), h('span', null, closedText(c, w)));
        comp.prepend(closed);
      } else if (closed.lastChild.textContent !== closedText(c, w)) closed.lastChild.textContent = closedText(c, w);
      return;
    }
    if (closed) closed.remove();
    comp.querySelector('.composer-box').hidden = false;
    comp.querySelector('.composer-foot').hidden = false;
    const ig = c && isIg(c);
    const tt = c && isTt(c);
    $('#attachBtn').hidden = !!(ig || tt);
    $('#micBtn').hidden = !!(ig || tt);
    const note = $('#composerNote');
    if (ig && w.left < 6 * 86400000) note.textContent = 'Over 24h: Instagram sends this with the human-agent tag';
    else if (tt) note.textContent = `Enter to send · text only · ${TT_RULE}${w.tt ? ` (${w.tt.sent} sent)` : ''}`;
    else note.textContent = 'Enter to send · Ctrl+Enter to send and solve · Shift+Enter new line · paste a photo to send it';
    updateSend();
  }
  function maxLen() { const c = S.active && (S.active.data ? S.active.data.conv : null); return c && isIg(c) ? 1000 : c && isTt(c) ? 6000 : 4096; }
  function updateSend() {
    const ta = $('#reply');
    if (!ta) return;
    const n = ta.value.trim().length;
    const max = maxLen();
    const cc = $('#charCount');
    cc.textContent = n > max * 0.8 ? `${n}/${max}` : '';
    cc.className = n > max ? 'over' : '';
    $('#sendBtn').disabled = !n || n > max;
  }
  const selfSizing = !!(window.CSS && CSS.supports && CSS.supports('field-sizing', 'content'));   // the browser grows the box itself (css #reply)
  function autosize(ta) { if (selfSizing) return; ta.style.height = 'auto'; ta.style.height = Math.min(180, ta.scrollHeight) + 'px'; }
  let draftTimer;
  function saveDraft(v) {
    if (!S.active) return;
    S.active.draft = v;
    const contact = S.active.contact;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
      const all = store('desk_drafts') || {};
      if (v.trim()) all[contact] = v; else delete all[contact];
      store('desk_drafts', all);
    }, 300);
  }

  async function sendReply() {
    const ta = $('#reply');
    if (!ta || !S.active) return;
    if (!S.active.data) { S.active.sendOnLoad = ta.value.trim(); return; }   // goes out the moment the chat is here
    if (ta.dataset.contact !== S.active.contact || S.active.data.conv.contact !== S.active.contact) { toast('This chat just changed: check who you are writing to, then send again', 'error'); return; }
    const text = ta.value.trim();
    if (!text || text.length > maxLen()) return;
    const p = { request_id: uuid(), text, status: 'sending', at: now() };
    addPending(p, S.active);
    uncover(S.active);
    ringNow(p, S.active);
    ta.value = ''; autosize(ta); saveDraft(''); updateSend();
    api.noteTyping(false);
    renderMessages(true);
    deliver(p);
  }
  // ---- unsent messages: in memory per customer (they survive leaving the chat) and saved on this device by
  // js/outbox.js (they survive a refresh) until the server confirms them or the sender discards them.
  // p = { id, request_id, contact, name, text, status: 'sending' | 'failed', error, at, first, media?, preview? }
  const box = window.DeskOutbox;
  const outbox = [];
  const unsent = (contact) => outbox.filter((p) => p.contact === contact);
  const failedCount = (contact) => outbox.reduce((n, p) => n + (p.contact === contact && p.status === 'failed' ? 1 : 0), 0);
  const onScreen = (p) => !!S.active && S.active.contact === p.contact;
  function keep(p) {
    p.kept = box.put({ id: p.id, request_id: p.request_id, owner: api.ident(), contact: p.contact, name: p.name, text: p.text, status: p.status,
      error: p.error || null, unsure: !!p.unsure, at: p.at, first: p.first,
      media: p.media ? { kind: p.media.kind, mime: p.media.mime, filename: p.media.filename } : null });
    if (!p.kept) api.report('send', 'unsent message could not be saved on this device');
  }
  function addPending(p, a) {
    Object.assign(p, { id: p.request_id, contact: a.contact, name: displayName(a.data.conv), first: p.at, live: true });
    outbox.push(p);
    keep(p);
    if (p.media) box.putFile(p.id, p.media.base64).catch((e) => api.report('send', 'unsent file could not be saved on this device', { err: String((e && e.name) || e).slice(0, 80) }));
  }
  let outboxPaint = null;
  function outboxChanged() { // the "Not sent" chips in the list
    clearTimeout(outboxPaint);
    outboxPaint = setTimeout(() => { if (S.chats.length) renderList(); }, 0);
  }
  // The server keeps a red "not sent" line for a failed attempt. Once this device discarded it, or sent the
  // text again under a new request id, that line is done with: remember those ids (14 days, at most 300).
  const HIDDEN_KEY = 'desk_hidden_sends';
  function hiddenSends() { const v = store(HIDDEN_KEY); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  let hiddenCache = hiddenSends();
  const sendHidden = (rid) => !!rid && Object.prototype.hasOwnProperty.call(hiddenCache, rid);
  function hideSend(rid) {
    if (!rid) return;
    const all = hiddenSends(), cut = Date.now() - 14 * 86400000;
    all[rid] = Date.now();
    const keepIds = Object.entries(all).filter(([, at]) => at > cut).sort((x, y) => y[1] - x[1]).slice(0, 300);
    hiddenCache = Object.fromEntries(keepIds);
    store(HIDDEN_KEY, hiddenCache);
  }
  function forget(p) {
    const i = outbox.indexOf(p);
    if (i >= 0) outbox.splice(i, 1);
    box.remove(p.id);
    outboxChanged();
  }
  const fromSaved = (e) => ({ ...e, media: e.media || undefined, kept: true, live: false, status: 'failed',
    // the page was closed while it was on its way: nobody knows yet (a retry is safe, the server knows its id)
    ...(e.status === 'sending' ? { unsure: true, error: 'the page closed while it was being sent' } : {}) });
  function loadOutbox() {
    for (const e of box.mine(api.ident())) outbox.push(fromSaved(e));
    box.sweep();
    window.addEventListener('storage', (e) => {
      if (e.key === box.KEY) syncOutbox();
      else if (e.key === HIDDEN_KEY) { hiddenCache = hiddenSends(); if (S.active) renderMessages(false); }
    });
  }
  // another tab sent, discarded or failed one
  function syncOutbox() {
    const saved = new Map(box.mine(api.ident()).map((e) => [e.id, e]));
    for (const p of [...outbox]) {
      if (p.live || !p.kept) continue;
      const e = saved.get(p.id);
      if (!e) outbox.splice(outbox.indexOf(p), 1);
      else if (e.status === 'failed') Object.assign(p, { request_id: e.request_id, error: e.error, unsure: e.unsure, at: e.at });
    }
    for (const e of saved.values()) if (e.status === 'failed' && !outbox.some((p) => p.id === e.id)) outbox.push(fromSaved(e));
    outboxChanged();
    if (S.active) { hydrate(S.active.contact); renderMessages(false); }
  }
  function outboxNotice() {
    const n = outbox.filter((p) => p.status === 'failed').length;
    if (!n) return;
    const last = outbox[outbox.length - 1];
    outboxChanged();
    toastOpen(n === 1 ? `A message to ${last.name || last.contact} may not have been sent. It is saved here.` : `${n} messages may not have been sent. They are saved here (chats marked “Not sent”).`, last.contact);
  }
  // photos, files and voice notes of a saved message, back from this device
  async function hydrate(contact) {
    for (const p of unsent(contact)) {
      if (!p.media || p.media.base64 || p.lost || p.loading) continue;
      p.loading = true;
      const b64 = await box.getFile(p.id);
      p.loading = false;
      if (!b64) { p.lost = true; p.error = 'the file is no longer on this device'; }
      else {
        p.media.base64 = b64;
        const bin = atob(b64), u8 = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        const url = URL.createObjectURL(new Blob([u8], { type: p.media.mime }));
        p.preview = p.media.kind === 'image' ? h('img', { src: url, class: 'media-img', alt: '' })
          : p.media.kind === 'voice' ? voicePlayer(url, null, 'metadata').el
          : h('span', { class: 'doc' }, icon('file', 'sm'), p.media.filename);
      }
      if (onScreen(p)) renderMessages(false);
    }
  }
  // A lost answer is not a lost message: the same text went out around the moment it was written.
  // (Text only: one photo cannot be told from another. Those rely on the request id.)
  function arrived(d, p) {
    if (p.media || !p.unsure) return false;
    return d.messages.some((m) => m.dir === 'Outgoing' && (m.text || '').trim() === p.text
      && [p.first, p.at].some((t) => { const x = Date.parse(m.ts) - t; return x > -60000 && x < 180000; }));
  }

  // p.done: V waits for it, so a reply still on its way counts as answered (never resolves with an error)
  function deliver(p) { p.live = true; p.done = deliverNow(p).finally(() => { p.live = false; }); return p.done; }
  async function deliverNow(p) {
    // A retry keeps its request id, so a message whose answer was lost is never sent twice. Only when the
    // server says that attempt failed for good does it get a new one.
    const post = async (op, body) => {
      try { return await api.call(op, { contact: p.contact, request_id: p.request_id, ...body }); }
      catch (e) {
        if (e.status !== 409 || !/this attempt failed/.test(e.message)) throw e;
        hideSend(p.request_id);   // the failed attempt's red line goes; this message carries on under a new id
        p.request_id = uuid(); keep(p);
        return api.call(op, { contact: p.contact, request_id: p.request_id, ...body });
      }
    };
    try {
      let r = null;
      if (p.media) await post('send_media', { ...p.media });
      else {
        try { r = await post('send', { text: p.text, ...(p.confirmOwner ? { confirm_owner: true } : {}) }); }
        catch (e) {
          // The server checks whose link this is (ChatGPT portal / Anghami invite): another customer's → ask first.
          const o = e.status === 409 && e.body && e.body.owner_mismatch;
          if (!o) throw e;
          const who = p.name || p.contact;
          const owner = `${o.name ? o.name + ' · ' : ''}${/^(ig|tt)_/.test(o.owner) ? o.owner : '…' + String(o.owner).slice(-4)}`;
          // (fix 2026-12-11) was a native confirm() with OK focused: Enter sent the link, and 78 of 81 warnings
          // in 9 days were clicked through. Now "Don't send" is the default and sending needs the last 4 digits.
          if (p.rang) unring(p);   // no celebration behind this question; if it is sent after all, the answer rings
          if (!(await askLinkOwner(o.kind, owner, who, p.contact))) {
            api.report('link_owner_cancel', `${o.kind} not sent: belongs to another customer`, { contact: p.contact, owner: String(o.owner), request_id: p.request_id });
            throw Object.assign(new Error(`not sent: this ${o.kind} belongs to ${owner}`), { status: 409, quiet: true });
          }
          p.confirmOwner = true;
          r = await post('send', { text: p.text, confirm_owner: true });
        }
      }
      forget(p);
      repliedAt.set(p.contact, Date.now());
      const twin = outbox.some((x) => x.contact === p.contact && x.live && x.rang);   // the bell for this sale rang with that one
      if (p.delivery && !outbox.some((x) => x.contact === p.contact && x.live && x.delivery)) rang.set(p.contact, Date.now());
      if (r && r.sale && !p.rang && !twin) saleBell(p.contact, r.sale);
      if (onScreen(p)) await pollChat();
      refreshList();
    } catch (e) {
      if (p.delivery && !p.rang) rang.delete(p.contact);
      if (p.rang) unring(p);   // it rang with Enter, but nothing went out: a retry that works rings
      p.status = 'failed'; p.error = e.message; p.unsure = !(e.status >= 400 && e.status < 500) && !/^not sent/.test(e.message); p.live = false;
      if (outbox.includes(p)) keep(p);
      outboxChanged();
      if (!e.quiet) api.report('send', p.media ? `${p.media.kind} not sent` : 'text not sent', { status: e.status, err: String(e.message).slice(0, 200) });
      if (onScreen(p)) { renderMessages(false); toast(e.quiet ? e.message : `Not sent: ${e.message}`, 'error'); }
      else toastOpen(e.quiet ? e.message : `Not sent to ${p.name || p.contact}: ${e.message}`, p.contact);
    }
  }
  // The "another customer's link" warning. Resolves true only when the staff member types the last 4 digits
  // of the number they are sending to and presses the red button. Enter / Esc / click outside = not sent.
  function askLinkOwner(kind, owner, who, contact) {
    return new Promise((resolve) => {
      if (!$('#modal').hidden) { resolve(false); return; }   // another dialog is open: never replace it
      const want = String(contact).replace(/\D/g, '').slice(-4);
      let done = false;
      const finish = (v) => { if (done) return; done = true; modalOnClose = null; closeModal(); resolve(v); };
      const input = h('input', { type: 'text', inputmode: 'numeric', maxlength: '4', autocomplete: 'off', placeholder: want ? '····' : '', 'aria-label': 'Last 4 digits of the number you are sending to' });
      const go = h('button', { class: 'btn danger', type: 'button', disabled: true }, `Send to ${who} anyway`);
      const stop = h('button', { class: 'btn primary', type: 'button' }, "Don't send");
      input.addEventListener('input', () => { go.disabled = !want || input.value.replace(/\D/g, '') !== want; });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(false); } });
      go.onclick = () => { if (!go.disabled) finish(true); };
      stop.onclick = () => finish(false);
      openModal(h('div', { class: 'sheet narrow lo-warn', role: 'alertdialog', 'aria-modal': 'true' },
        h('div', { class: 'sheet-head' }, h('h3', null, `STOP: wrong customer?`)),
        h('div', { class: 'sheet-body' },
          h('p', null, 'This ', h('b', null, kind), ' belongs to ', h('b', null, owner), '.'),
          h('p', null, 'You are sending it to ', h('b', null, `${who} (…${String(contact).slice(-4)})`), '.'),
          h('p', { class: 'muted' }, 'Usually this is an old link still on your clipboard. If you really mean to send it, type the last 4 digits of ', h('b', null, who), "'s number:"),
          input),
        h('div', { class: 'sheet-foot' }, go, stop)), true);
      modalOnClose = () => finish(false);
      setTimeout(() => stop.focus(), 40);
    });
  }

  // a retry goes to the chat the message was written in, whatever is on screen
  function retry(p) {
    if (!outbox.includes(p) || p.live || p.lost) return;
    if (p.media && !p.media.base64) return; // still being read back
    Object.assign(p, { status: 'sending', error: null, at: now() });
    keep(p); outboxChanged(); renderMessages(true); deliver(p);
  }
  function dropPending(p) { hideSend(p.request_id); forget(p); renderMessages(false); }

  // ---- photos, files, voice notes (WhatsApp)

  const MEDIA_MAX = 15 * 1024 * 1024;
  function toB64(blob) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).replace(/^data:[^,]*,/, '')); r.onerror = rej; r.readAsDataURL(blob); });
  }
  async function sendFile(f) {
    if (!S.active || !S.active.data) return;
    if (isSocial(S.active.data.conv)) return toast('Photos and files can only be sent on WhatsApp', 'error');
    if (f.size > MEDIA_MAX) return toast('Files must be under 15 MB', 'error');
    const isImg = /^image\/(jpeg|png|webp)$/.test(f.type);
    const a = S.active; // the chat named in the question below gets the file, even if the screen changes meanwhile
    if (!confirm(`Send ${isImg ? 'this photo' : `“${f.name}”`} to ${displayName(a.data.conv)}?`)) return;
    if (S.active !== a) return toast('The chat changed: nothing was sent', 'error');
    const url = URL.createObjectURL(f);
    const p = { request_id: uuid(), text: '', status: 'sending', at: now(),
      preview: isImg ? h('img', { src: url, class: 'media-img', alt: '' }) : h('span', { class: 'doc' }, icon('file', 'sm'), f.name),
      media: { kind: isImg ? 'image' : 'document', mime: f.type || 'application/octet-stream', filename: f.name, base64: await toB64(f) } };
    addPending(p, a);
    if (S.active === a) renderMessages(true);
    deliver(p);
  }

  // Voice notes: js/voice.js records them (always OGG/Opus mono, checked before sending).
  // A recording belongs to the chat it was started in; leaving that chat discards it.
  const voice = { phase: 'idle', rec: null, chat: null, result: null, url: null, started: 0, stopped: 0, level: 0, tick: null, note: '', built: null };
  // The bar is rebuilt only when the phase changes; while recording a light tick updates just the
  // time and the level. (Rebuilding it every tick replaced the Stop button under the cursor, so
  // clicks got lost.)
  function voiceUi() {
    const bar = $('#voicebar');
    if (!bar) return;
    const p = voice.phase;
    bar.hidden = p === 'idle';
    const box = $('#composer .composer-box');
    if (box) box.classList.toggle('dim', p !== 'idle');
    if (p === 'idle') { voice.built = null; return bar.replaceChildren(); }
    const key = `${p}|${voice.note}|${voice.url || ''}`;
    if (voice.built === key && bar.firstChild) return voiceTick();
    voice.built = key;
    const r = voice.result;
    let middle;
    if (p === 'ready' && voice.url) {
      middle = voicePlayer(voice.url, null, 'metadata').el;
    } else if (p === 'recording') {
      middle = h('span', { class: 'rec-level', title: 'Microphone level' }, h('i', { id: 'recLevel' }));
    } else middle = h('span', { class: 'muted' }, p === 'starting' ? 'Starting the microphone…' : 'Finishing…');
    bar.replaceChildren(...[
      h('span', { class: `rec-dot${p === 'recording' ? ' on' : ''}` }),
      h('span', { class: 'rec-time', id: 'recTime' }),
      middle,
      voice.note ? h('span', { class: 'rec-note' }, voice.note) : null,
      h('button', { class: 'btn sm ghost', type: 'button', onclick: voiceDiscard }, 'Discard'),
      p === 'recording'
        // pointerdown: stops at the press itself, so a click can never be lost
        ? h('button', { class: 'btn sm', id: 'recStop', type: 'button', onpointerdown: (e) => { e.preventDefault(); voiceStop(); }, onclick: voiceStop }, icon('stop', 'sm'), 'Stop')
        : h('button', { class: 'btn sm primary', type: 'button', disabled: p !== 'ready', onclick: voiceSend }, icon('send', 'sm'), r && r.silent ? 'Send anyway' : 'Send'),
    ].filter(Boolean));
    voiceTick();
  }
  function voiceTick() {
    const p = voice.phase, r = voice.result;
    const secs = Math.max(0, Math.floor(r ? r.durationSec : ((p === 'recording' ? Date.now() : voice.stopped || Date.now()) - voice.started) / 1000));
    const t = document.getElementById('recTime');
    if (t) t.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    const lv = document.getElementById('recLevel');
    if (lv) lv.style.width = `${Math.round(Math.min(1, voice.level * 1.6) * 100)}%`;
  }
  // Must stay synchronous up to rec.start(): Safari only allows the microphone / audio engine
  // from inside the click.
  function voiceStart() {
    if (!S.active) return;
    if (voice.phase !== 'idle') {
      api.report('voice', 'mic pressed while busy', { phase: voice.phase, for: Date.now() - voice.started });
      return toast(voice.phase === 'ready' ? 'Send or discard the voice note you recorded first' : voice.phase === 'recording' ? 'Already recording' : 'One moment…');
    }
    // the chat itself may still be loading: the list row already says which channel it is on
    const conv = S.active.data ? S.active.data.conv : S.chats.find((x) => x.contact === S.active.contact) || { contact: S.active.contact };
    if (isSocial(conv)) return toast('Voice notes can only be sent on WhatsApp', 'error');
    if (!window.DeskVoice) { api.report('voice', 'recorder script missing'); return toast('The voice recorder did not load — reload the page', 'error'); }
    const sup = window.DeskVoice.support();
    if (!sup.ok) { api.report('voice', 'not supported', { reason: sup.reason }); return toast(sup.reason === 'insecure' ? 'The microphone needs https' : 'This browser cannot record voice notes — update it, or use Chrome, Edge, Firefox or Safari', 'error'); }
    const rec = window.DeskVoice.create({
      onLevel: (v) => { voice.level = v; },
      onAutoStop: (why) => { if (voice.rec === rec) { voice.note = why === 'maximum length' ? 'Stopped at 5 minutes' : `Stopped: ${why}`; voiceStop(); } },
    });
    Object.assign(voice, { phase: 'starting', rec, chat: S.active, result: null, url: null, started: Date.now(), stopped: 0, level: 0, note: '' });
    voiceUi();
    const pressed = Date.now();
    // still "Starting the microphone…" after 6 s: say why it may be waiting (the browser's permission question)
    const slow = setTimeout(() => {
      if (voice.rec !== rec || voice.phase !== 'starting') return;
      voice.note = 'Waiting for the microphone — allow it if the browser asks';
      voiceUi();
      api.report('voice', 'start slow', { ms: Date.now() - pressed, ...rec.stats });
    }, 6000);
    rec.start().then(() => {
      clearTimeout(slow);
      api.report('voice', 'started', { ms: Date.now() - pressed, ...rec.stats });
      if (voice.rec !== rec) return;
      voice.phase = 'recording'; voice.started = Date.now(); voice.note = '';
      clearInterval(voice.tick);
      voice.tick = setInterval(voiceTick, 150);
      voiceUi();
    }, (e) => {
      clearTimeout(slow);
      api.report('voice', 'start failed', { ms: Date.now() - pressed, code: e && e.code, err: String((e && e.message) || e).slice(0, 200), ...rec.stats });
      if (voice.rec !== rec) return;
      voiceReset();
      toast(e.message || 'Cannot record', 'error');
    });
  }
  function voiceStop() {
    const rec = voice.rec;
    if (!rec || voice.phase !== 'recording') return;
    voice.phase = 'stopping'; voice.stopped = Date.now();
    clearInterval(voice.tick); voice.tick = null;
    voiceUi();
    const stopAt = Date.now();
    rec.stop().then((r) => {
      api.report('voice', 'recorded', { ms: Date.now() - stopAt, sec: Math.round(r.durationSec * 10) / 10, engine: r.engine, silent: !!r.silent, ...r.stats });
      if (voice.rec !== rec) return;
      voice.result = r;
      voice.url = URL.createObjectURL(r.blob);
      if (r.silent) voice.note = 'No sound was picked up — check the microphone';
      voice.phase = 'ready';
      voiceUi();
    }, (e) => {
      if (e.code !== 'too-short') api.report('voice', 'recording failed', { ms: Date.now() - stopAt, code: e && e.code, err: String((e && e.message) || e).slice(0, 200), ...rec.stats });
      if (voice.rec !== rec) return;
      voiceReset();
      toast(e.code === 'too-short' ? 'Too short' : e.message || 'Recording failed', e.code === 'too-short' ? undefined : 'error');
    });
  }
  function voiceReset(keepUrl) {
    clearInterval(voice.tick);
    if (voice.rec) voice.rec.cancel();
    if (voice.url && !keepUrl) URL.revokeObjectURL(voice.url);
    Object.assign(voice, { phase: 'idle', rec: null, chat: null, result: null, url: null, tick: null, level: 0, note: '' });
    voiceUi();
  }
  function voiceDiscard() { voiceReset(); }
  // Leaving the chat with a voice note in progress asks first (it is never lost silently).
  function voiceMayLeave() {
    if (voice.phase === 'idle') return true;
    if (!confirm(voice.phase === 'ready' ? 'Discard the voice note you recorded (not sent yet)?' : 'Stop and discard the voice note you are recording?')) return false;
    voiceReset();
    return true;
  }
  window.addEventListener('beforeunload', (e) => {
    if (voice.phase === 'idle') return;
    e.preventDefault(); e.returnValue = ''; // the browser asks "Leave site?"
  });
  async function voiceSend() {
    const r = voice.result, a = voice.chat, url = voice.url;
    if (voice.phase !== 'ready' || !r || !a || a !== S.active) return;
    if (Date.now() - voice.stopped < 400) return; // the press that stopped it must not also send it
    voiceReset(true);
    const p = { request_id: uuid(), text: '', status: 'sending', at: now(), preview: voicePlayer(url, null, 'metadata').el,
      media: { kind: 'voice', mime: 'audio/ogg', filename: 'voice.ogg', base64: await toB64(r.blob) } };
    addPending(p, a);
    if (S.active === a) renderMessages(true);
    deliver(p);
  }

  // ---- quick replies (the staff's own, desk.quick_replies)

  const isAdmin = () => !!(S.me && S.me.role === 'admin');
  // Big search: fuzzy match on name and text, the replies used most come first, the ones the
  // customer's last message asks about are marked "suggested". Everything runs in the browser.
  const QR_ALIASES = { gpt: 'chatgpt', openai: 'chatgpt', whish: 'pay', wish: 'pay', payment: 'pay', nf: 'netflix', shahed: 'shahid', 'شاهد': 'shahid',
    crypto: 'usdt', binance: 'usdt', tether: 'usdt', google: 'gemini', photoshop: 'adobe' };
  const qrNorm = (x) => String(x || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
  function qrSubseq(hay, q) {
    const idx = []; let j = 0;
    for (let i = 0; i < hay.length && j < q.length; i++) if (hay[i] === q[j]) { idx.push(i); j++; }
    return j === q.length ? idx : null;
  }
  function qrLastCustomerText() {
    const ms = (S.active && S.active.data && S.active.data.messages) || [];
    for (let i = ms.length - 1; i >= 0; i--) if (ms[i].dir !== 'Outgoing' && ms[i].text && !isReaction(ms[i])) return qrNorm(ms[i].text);
    return '';
  }
  function qrSearch(qRaw) {
    const q = qrNorm(qRaw.trim());
    const last = qrLastCustomerText();
    const alias = QR_ALIASES[q];
    const out = [];
    for (const c of S.canned) {
      const t = qrNorm(c.title), body = qrNorm(c.body);
      const said = t.length >= 3 && last && (last.includes(t) || Object.entries(QR_ALIASES).some(([k, v]) => v === t && new RegExp(`(^|[^a-z])${k}([^a-z]|$)`).test(last)));
      let sc = null, tIdx = null, hit = null;
      if (!q) sc = 0;
      else if (t.startsWith(q)) { sc = 100 - (t.length - q.length) * 0.5; tIdx = [...Array(q.length).keys()]; }
      else if (alias && alias === t) sc = 90;
      else if (t.includes(q)) { const p0 = t.indexOf(q); sc = 75; tIdx = [...Array(q.length).keys()].map((i) => i + p0); }
      else if (q.length >= 2 && (tIdx = qrSubseq(t, q))) sc = 45 - (tIdx[tIdx.length - 1] - tIdx[0] - q.length + 1);
      else {
        tIdx = null;
        const p0 = body.indexOf(q);
        if (p0 >= 0) { sc = 28 + Math.min(8, 60 / body.length); hit = q; }
        else {
          const w = q.split(/\s+/).filter(Boolean);
          if (w.length > 1 && w.every((x) => body.includes(x))) sc = 18;
          else if (q.length >= 4) { // typos: "whsh" finds "whish", "netflx" finds "netflix"
            const word = body.split(/[^\p{L}\p{N}]+/u).find((x) => x.length <= q.length + 3 && qrSubseq(x, q));
            if (word) { sc = 22 + Math.min(8, 60 / body.length); hit = word; }
          }
        }
      }
      if (sc == null) continue;
      sc += Math.log2((c.uses || 0) + 2) * 3 + (said ? (q ? 6 : 40) : 0);
      out.push({ c, sc, tIdx, hit, said });
    }
    out.sort((x, y) => y.sc - x.sc || (x.c.sort || 0) - (y.c.sort || 0));
    return out;
  }
  function qrMarkTitle(t, idx) {
    if (!idx || !idx.length) return [t];
    const set = new Set(idx), parts = [];
    let buf = '', on = false;
    for (let i = 0; i < t.length; i++) {
      const m = set.has(i);
      if (m !== on) { if (buf) parts.push(on ? h('mark', null, buf) : buf); buf = ''; on = m; }
      buf += t[i];
    }
    if (buf) parts.push(on ? h('mark', null, buf) : buf);
    return parts;
  }
  function qrSnippet(c, hit) {
    const flat = String(c.body).replace(/\s+/g, ' ');
    if (!hit) return [flat];
    const p0 = qrNorm(flat).indexOf(hit);
    if (p0 < 0) return [flat];
    const st = Math.max(0, p0 - 18);
    return [(st ? '…' : '') + flat.slice(st, p0), h('mark', null, flat.substr(p0, hit.length)), flat.slice(p0 + hit.length)];
  }
  function openQuick() {
    if (!S.active || $('#qp')) return;
    const input = h('input', { type: 'text', placeholder: 'Search quick replies: gpt, whish, netflix…', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Search quick replies' });
    const speed = h('span', { class: 'qp-speed' });
    const ul = h('ul', { class: 'qp-list', role: 'listbox', 'aria-label': 'Quick replies' });
    const prev = h('div', { class: 'qp-prev' });
    let sel = 0, results = [];
    const MAX = 9;
    const draw = (animate) => {
      const t0 = performance.now();
      results = qrSearch(input.value).slice(0, MAX);
      const ms = performance.now() - t0;
      sel = Math.min(sel, Math.max(0, results.length - 1));
      speed.textContent = S.canned.length ? `${results.length} shown · ${ms < 1 ? ms.toFixed(2) : ms.toFixed(1)} ms` : '';
      if (!S.canned.length) {
        ul.replaceChildren(h('li', { class: 'qp-empty' }, h('span', null, 'No quick replies yet.'),
          isAdmin() ? h('button', { class: 'btn sm primary', onmousedown: (e) => { e.preventDefault(); close(); openQuickManage(); } }, icon('plus', 'sm'), 'Add your own') : h('span', null, 'Ask an admin to add some.')));
        prev.replaceChildren();
        return;
      }
      if (!results.length) {
        ul.replaceChildren(h('li', { class: 'qp-empty' }, `Nothing matches “${input.value.trim()}”. Try a product name or a word from the message.`));
        prev.replaceChildren();
        return;
      }
      ul.replaceChildren(...results.map((x, i) => {
        const li = h('li', { class: `qp-item${i === sel ? ' on' : ''}${animate ? ' enter' : ''}`, role: 'option', 'aria-selected': String(i === sel), style: animate ? `--i:${i}` : null,
          onmousemove: () => { if (sel !== i) { sel = i; draw(false); } },
          onmousedown: (e) => { e.preventDefault(); sel = i; choose(false); } },
          h('span', { class: 'qp-n' }, String(i + 1)),
          h('span', { class: 'qp-t' }, ...qrMarkTitle(x.c.title, x.tIdx), x.said ? h('span', { class: 'qp-sug' }, 'suggested') : null),
          h('span', { class: 'qp-u', title: 'Times sent in the last 14 days' }, x.c.uses ? `${x.c.uses}×` : ''),
          h('span', { class: 'qp-s' }, ...qrSnippet(x.c, x.hit)));
        return li;
      }));
      const cur = results[sel];
      prev.replaceChildren(h('span', { class: 'cap' }, `Will insert “${cur.c.title}”`), h('div', { class: 'qp-bubble' }, cur.c.body));
      const on = ul.children[sel];
      if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
    };
    const close = () => { wrap.remove(); const ta = $('#reply'); if (ta) ta.focus(); };
    const choose = (sendNow) => {
      const x = results[sel];
      if (!x) return;
      const ta = $('#reply');
      close();
      if (!ta) return;
      ta.value = ta.value.trim() ? ta.value.replace(/\s*$/, '\n') + x.c.body : x.c.body;
      autosize(ta); updateSend(); saveDraft(ta.value);
      if (sendNow) { sendReply(); return; }
      ta.setSelectionRange(ta.value.length, ta.value.length);
      ta.classList.remove('flash'); void ta.offsetWidth; ta.classList.add('flash');
    };
    input.addEventListener('input', () => { sel = 0; draw(false); });
    input.addEventListener('keydown', (e) => {
      const n = results.length;
      if (e.key === 'ArrowDown') { if (n) { sel = (sel + 1) % n; draw(false); } e.preventDefault(); }
      else if (e.key === 'ArrowUp') { if (n) { sel = (sel - 1 + n) % n; draw(false); } e.preventDefault(); }
      else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { choose(true); e.preventDefault(); }
      else if (e.key === 'Enter' || e.key === 'Tab') { choose(false); e.preventDefault(); }
      else if (e.key === 'Escape') { close(); e.preventDefault(); e.stopPropagation(); }
      else if (/^[1-9]$/.test(e.key) && !input.value && +e.key <= n) { sel = +e.key - 1; choose(false); e.preventDefault(); }
    });
    const foot = h('div', { class: 'qp-foot' },
      h('span', null, h('kbd', null, '↑'), h('kbd', null, '↓'), ' move'), h('span', null, h('kbd', null, '↵'), ' insert'),
      h('span', null, h('kbd', null, navigator.platform && /mac/i.test(navigator.platform) ? '⌘' : 'Ctrl'), h('kbd', null, '↵'), ' send now'),
      h('span', null, h('kbd', null, '1'), '–', h('kbd', null, '9'), ' pick'), h('span', null, h('kbd', null, 'Esc'), ' close'),
      h('span', { class: 'sp' }),
      isAdmin() && S.canned.length ? h('button', { class: 'link', onmousedown: (e) => { e.preventDefault(); close(); openQuickManage(); } }, 'Edit quick replies') : null);
    const box = h('div', { class: 'qp', id: 'qp', role: 'dialog', 'aria-label': 'Quick replies' },
      h('div', { class: 'qp-top' }, icon('search'), input, speed), ul, prev, foot);
    const wrap = h('div', { class: 'qp-wrap', onmousedown: (e) => { if (e.target === wrap) { e.preventDefault(); close(); } } }, box);
    document.body.append(wrap);
    draw(true);
    input.focus();
  }
  // Sale bell: the server decides. Adding a subscription (addgpt, addanghami, tvleb, ...) arms it for that
  // customer; the message that sends them the account rings it, once (answer of `send`: sale {contact, product, n}).
  // Sales that reach the system after the account was sent (tvleb) arrive with the list refresh instead.
  // A small hand-bell: a bright strike with overtones, then a rising three-note flourish.
  function chime() {
    if (!S.sounds) return;
    try {
      audioCtx = audioCtx || new AudioContext();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      const t0 = audioCtx.currentTime;
      const note = (f, at, len, vol, type = 'sine') => {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.type = type; o.frequency.value = f;
        g.gain.setValueAtTime(0, t0 + at); g.gain.linearRampToValueAtTime(vol, t0 + at + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
        o.connect(g); g.connect(audioCtx.destination); o.start(t0 + at); o.stop(t0 + at + len + 0.05);
      };
      [[1046.5, 0.13], [2093, 0.05], [2637, 0.03], [3520, 0.02]].forEach(([f, v]) => note(f, 0, 1.4, v)); // the strike
      [[1318.5, 0.18], [1568, 0.30], [2093, 0.42]].forEach(([f, at]) => note(f, at, 0.7, 0.08, 'triangle')); // the flourish
    } catch (e) { /* no sound */ }
  }
  // The bell rings with Enter, not when the server is done sending: the chat's answer says whether a sale is waiting for its
  // account (sale_armed), and this is how the server recognises the account in a message (desk.is_delivery: keep the two the
  // same). When the page did not know, the answer of `send` rings it as before; p.rang keeps it to once.
  const DELIVERY_RE = /teshrij\.xyz\/\?id=[0-9a-f-]{36}|code\.ostories\.me\/\?subscription=|open\.anghami\.com\/|password\*?\s*:|\*expiry\*\s*:|\*link\*\s*:|\*e-?mail\*\s*:/i;
  // customer -> when an answer about them can be trusted again: never while the message that rang is on its way
  const rang = new Map();
  function ringNow(p, a) {
    if (!DELIVERY_RE.test(p.text)) return;
    const armed = a.armed;
    p.delivery = true; a.armed = null; rang.set(a.contact, Infinity);   // until it is answered nobody else rings
    if (armed) { p.rang = true; saleBell(a.contact, armed); }
    const hit = chatCache.get(a.contact); if (hit) delete hit.armed;
  }
  function unring(p) { p.rang = false; rang.delete(p.contact); const pop = $('#salePop'); if (pop) pop.remove(); }
  // An account was just pasted: ask now whether its sale is waiting, so the answer is here before Enter.
  function askArmed(text) {
    const a = S.active;
    if (!a || a.armed || !DELIVERY_RE.test(text) || Date.now() - (a.armedAsk || 0) < 1500) return;
    a.armedAsk = Date.now();
    pollChat();
  }
  const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  function saleBell(contact, sale) {
    const a = S.active && S.active.contact === contact ? S.active : null;
    const conv = S.chats.find((x) => x.contact === contact) || (a && a.data && a.data.conv) || null;
    const name = conv ? displayName(conv) : 'The customer';
    const prod = sale && sale.product;
    const n = Math.max(1, Number(sale && sale.n) || 1);   // my sales today, counted by the server
    chime();
    const old = $('#salePop'); if (old) old.remove();
    const bell = h('div', { class: 'sp-bell' }, h('i', { class: 'sp-ring' }), h('i', { class: 'sp-ring r2' }), icon('bell'));
    const pop = h('div', { class: 'sale-pop', id: 'salePop', role: 'status', 'aria-live': 'polite' },
      bell,
      h('div', { class: 'sp-text' },
        h('b', { class: 'sp-title' }, 'Sold!'),
        h('span', { class: 'sp-sub' }, `${name} has their ${prod && PRODUCTS[prod] ? PRODUCTS[prod] + ' ' : ''}account`)),
      h('span', { class: `sp-streak${n >= 3 ? ' hot' : ''}` }, `${ordinal(n)} sale today${n >= 3 ? ' 🔥' : ''}`));
    // centered over the conversation (or the window when no chat is open)
    const host = $('#chat');
    const r = host && host.getBoundingClientRect().width ? host.getBoundingClientRect() : { left: 0, top: 0, width: innerWidth, height: innerHeight };
    pop.style.left = `${r.left + r.width / 2}px`;
    pop.style.top = `${r.top + Math.min(r.height * 0.32, 260)}px`;
    document.body.append(pop);
    requestAnimationFrame(() => {
      const b = bell.getBoundingClientRect();
      const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
      confetti(cx, cy, 70, { coins: 18 });
      setTimeout(() => confetti(cx, cy, 30, { coins: 8, power: 0.7 }), 260);
    });
    setTimeout(() => pop.classList.add('out'), 2600);
    setTimeout(() => pop.remove(), 3200);
  }
  // Confetti and coins with a little gravity: each piece flies out, slows, then falls and fades.
  function confetti(x, y, n = 30, opt = {}) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const cs = getComputedStyle(document.documentElement);
    const cols = ['--accent', '--sales', '--label', '--support', '--ok'].map((v) => cs.getPropertyValue(v).trim()).filter(Boolean);
    const power = opt.power || 1;
    const total = n + (opt.coins || 0);
    for (let i = 0; i < total; i++) {
      const coin = i >= n;
      const c = h('i', { class: coin ? 'conf coin' : `conf${i % 3 === 0 ? ' round' : ''}` });
      if (!coin) c.style.background = cols[i % cols.length];
      c.style.left = x + 'px'; c.style.top = y + 'px';
      document.body.append(c);
      const ang = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.5; // mostly upwards
      const d = (110 + Math.random() * 190) * power;
      const dx = Math.cos(ang) * d, dy = Math.sin(ang) * d;
      const fall = 160 + Math.random() * 200, spin = (Math.random() * 2 - 1) * (coin ? 540 : 900);
      const dur = 1300 + Math.random() * 700;
      const anim = c.animate([
        { transform: 'translate(-50%, -50%) rotate(0deg) scale(.6)', opacity: 1 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) rotate(${spin * 0.5}deg) scale(1)`, opacity: 1, offset: 0.35 },
        { transform: `translate(calc(-50% + ${dx * 1.25}px), calc(-50% + ${dy + fall}px)) rotate(${spin}deg) scale(.9)`, opacity: 0 },
      ], { duration: dur, easing: 'cubic-bezier(.15,.7,.35,1)', fill: 'forwards' });
      anim.onfinish = () => c.remove();
      setTimeout(() => c.remove(), dur + 200);
    }
  }

  function openQuickManage() {
    if (!isAdmin()) return toast('Only an admin can edit quick replies');
    const body = h('div', { class: 'sheet-body' });
    const save = async (payload, msg) => {
      try { S.canned = await api.call('quick_reply_save', payload); draw(); if (msg) toast(msg, 'ok'); return true; }
      catch (e) { toast(e.message, 'error'); return false; }
    };
    const row = (q) => {
      const isNew = !q.id;
      const title = h('input', { type: 'text', value: q.title || '', maxlength: 60, placeholder: isNew ? 'Title, e.g. ChatGPT price' : '' });
      const text = h('textarea', { rows: 3, maxlength: 4096, placeholder: isNew ? 'The message that gets inserted' : '' });
      text.value = q.body || '';
      const commit = () => {
        if (!title.value.trim() || !text.value.trim()) return toast('Write a title and a message', 'error');
        save({ id: q.id || null, title: title.value, body: text.value }, isNew ? 'Quick reply added' : 'Saved');
      };
      const changed = () => title.value !== (q.title || '') || text.value !== (q.body || '');
      const btn = h('button', { class: `btn sm ${isNew ? 'primary' : ''}`, onclick: commit }, isNew ? [icon('plus', 'sm'), 'Add'] : 'Save');
      if (!isNew) {
        btn.disabled = true;
        const upd = () => { btn.disabled = !changed(); };
        title.addEventListener('input', upd); text.addEventListener('input', upd);
      }
      return h('div', { class: `qr-row${isNew ? ' new' : ''}` }, h('div', { class: 'qr-fields' }, title, text),
        h('div', { class: 'qr-actions' }, btn,
          isNew ? null : h('button', { class: 'icon-btn', title: 'Delete', 'aria-label': 'Delete quick reply', onclick: () => { if (confirm(`Delete “${q.title}”?`)) save({ id: q.id, delete: true }, 'Deleted'); } }, icon('trash'))));
    };
    const draw = () => body.replaceChildren(
      h('p', { class: 'hint' }, 'Staff insert these with Q or by typing / in the message box. Only admins can change them.'),
      row({}),
      S.canned.length ? h('h5', null, `Your quick replies (${S.canned.length})`) : h('p', { class: 'hint' }, 'None yet: add the first one above.'),
      ...S.canned.map(row));
    draw();
    openModal(h('div', { class: 'sheet' },
      h('div', { class: 'sheet-head' }, h('h3', null, 'Quick replies'), h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: closeModal }, icon('x'))),
      body, h('div', { class: 'sheet-foot' }, h('button', { class: 'btn primary', onclick: closeModal }, 'Done'))), true);
  }

  // ------------------------------------------------------------------ details

  const wide = () => innerWidth > 1180;
  const detailsOn = () => (wide() ? S.details : S.detailsNarrow);
  function toggleDetails() {
    if (wide()) { S.details = !S.details; store('desk_details2', S.details); } else S.detailsNarrow = !S.detailsNarrow;
    const box = $('#msgs'), low = box && box._stick;
    renderHead();
    renderDetails();
    if (low) { box.scrollTop = box.scrollHeight; requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; }); }
  }
  async function loadCustomer(contact) {
    if (S.active && S.active.contact === contact) S.active.custAsked = true;
    if (/^(ig|tt)_/.test(contact)) return;
    try {
      const ctx = await api.call('customer', { contact });
      if (S.active && S.active.contact === contact) { S.active.customer = ctx; renderDetails(); }
    } catch (e) { /* optional panel */ }
  }
  const SERVICES = { chatgpt: 'ChatGPT', chatgpt_private: 'ChatGPT private', anghami: 'Anghami', spotify: 'Spotify', canva: 'Canva', capcut: 'CapCut', gemini: 'Gemini', netflix_legacy: 'Netflix' };
  function renderDetails() {
    const pane = $('#details');
    if (!S.active || !S.active.data || !detailsOn()) { pane.hidden = true; pane._k = null; return; }
    if (!S.active.custAsked) loadCustomer(S.active.contact);
    pane.hidden = false;
    const d = S.active.data;
    const c = d.conv;
    if (same(pane, JSON.stringify([c, d.thread, d.threads, d.events.length, d.events.slice(-10), S.active.customer, S.metaVer, minute()]))) return;
    const link = isTt(c) ? (c.handle ? `https://www.tiktok.com/@${encodeURIComponent(c.handle)}` : null)
      : isIg(c) ? (c.handle ? `https://instagram.com/${encodeURIComponent(c.handle)}` : null) : `https://wa.me/${c.contact}`;
    const head = h('div', { class: 'd-head' },
      h('button', { class: 'icon-btn d-close', 'aria-label': 'Close details', onclick: toggleDetails }, icon('x')),
      avatar(c, 'lg'), h('h3', null, displayName(c)), h('div', { class: 'muted' }, subtitle(c)),
      h('div', { class: 'd-links' },
        !isSocial(c) ? h('button', { class: 'btn', onclick: () => { navigator.clipboard && navigator.clipboard.writeText(c.contact); toast('Number copied'); } }, icon('copy', 'sm'), 'Copy') : null,
        link ? h('a', { class: 'btn', href: link, target: '_blank', rel: 'noopener noreferrer' }, icon('ext', 'sm'), isSocial(c) ? 'Profile' : 'WhatsApp') : null));
    const secs = [head];

    const t = d.thread;
    if (t) {
      secs.push(h('div', { class: 'd-sec' }, h('h4', null, 'System label'), h('div', null, sysBadge(t, true)),
        t.kind_reason ? h('p', { class: 'hint', style: 'margin-top:6px' }, `${t.kind_source === 'staff' ? 'Set by ' + (t.kind_by || 'staff') : t.kind_source === 'ai' ? 'AI' : 'Rule'}: ${t.kind_reason}`) : null));
    }
    const setBy = new Map();
    for (const e of d.events) if (e.kind === 'label_add' || (e.kind === 'relabel' && e.detail && e.detail.to)) setBy.set(e.kind === 'relabel' ? e.detail.to : e.label, e);
    secs.push(h('div', { class: 'd-sec' }, h('h4', null, 'Your labels'),
      c.labels.length ? h('div', { class: 'd-labels' }, c.labels.map((id) => {
        const l = S.labelById.get(id); const e = l && setBy.get(l.name);
        return h('div', { class: 'd-label' }, labelChip(id, false), e ? h('span', { class: 'muted' }, `${e.kind === 'relabel' ? 'auto' : e.actor} · ${ago(e.at)}`) : null);
      })) : h('p', { class: 'hint' }, 'None. Use the Labels bar above the chat.')));

    const ctx = S.active.customer;
    if (ctx && !ctx.none) {
      const subs = [];
      for (const [k, name] of Object.entries(SERVICES)) {
        for (const s of ctx[k] || []) subs.push({ name, active: s.active, expiry: s.expiry, extra: s.username || s.product_name || '', bad: s.account_status && s.account_status !== 'active' ? s.account_status : null });
      }
      subs.sort((a, b) => (b.active - a.active) || (Date.parse(b.expiry || 0) - Date.parse(a.expiry || 0)));
      secs.push(h('div', { class: 'd-sec' }, h('h4', null, 'Subscriptions'),
        subs.length ? h('div', { class: 'd-subs' }, subs.slice(0, 8).map((s) => h('div', { class: 'd-sub' },
          h('span', null, h('b', null, s.name), s.extra ? h('span', { class: 'muted' }, ` · ${s.extra}`) : null, s.bad ? h('span', { class: 'bad' }, ` · account ${s.bad}`) : null),
          h('span', { class: s.active ? 'ok' : 'old' }, s.expiry ? `${s.active ? 'until' : 'ended'} ${fmtDate.format(new Date(String(s.expiry).replace(' ', 'T') + (/[zZ+]/.test(String(s.expiry).slice(10)) ? '' : 'Z')))}` : (s.active ? 'active' : 'ended')))))
          : h('p', { class: 'hint' }, 'No subscriptions on this number.'),
        ctx.renewals_pending ? h('p', { class: 'hint', style: 'margin-top:8px' }, `${ctx.renewals_pending} unpaid renewal${ctx.renewals_pending > 1 ? 's' : ''}`) : null));
    } else if (isSocial(c)) {
      secs.push(h('div', { class: 'd-sec' }, h('h4', null, 'Subscriptions'), h('p', { class: 'hint' }, `${isTt(c) ? 'TikTok' : 'Instagram'} chats have no phone number: ask for their WhatsApp number to see subscriptions.`)));
    }
    if ((d.threads || []).length) {
      secs.push(h('div', { class: 'd-sec' }, h('h4', null, 'Episodes'), h('div', { class: 'd-act' }, d.threads.map((x) => h('div', null,
        h('span', null, h('span', { class: `dotk k-${x.kind}` }), `${x.kind === 'pending' || x.kind === 'unsure' ? 'unlabelled' : x.kind}${x.product ? ' · ' + (PRODUCTS[x.product] || x.product) : ''}${x.status === 'resolved' ? ` · resolved${x.resolved_by ? ' by ' + x.resolved_by : ''}` : x.status === 'open' ? ' · open' : ''}`),
        h('span', { class: 't' }, fmtDate.format(new Date(x.opened_at))))))));
    }
    const evs = d.events.slice(-10).reverse();
    secs.push(h('div', { class: 'd-sec' }, h('h4', null, 'Activity'),
      evs.length ? h('div', { class: 'd-act' }, evs.map((e) => { const l = eventLine(e); return l ? h('div', null, h('span', null, l.textContent.replace(/\s\d\d:\d\d$/, '')), h('span', { class: 't' }, ago(e.at))) : null; }))
        : h('p', { class: 'hint' }, 'Nothing yet.')));
    pane.replaceChildren(...secs);
  }

  // ------------------------------------------------------------------ manage labels & views (admin)

  const PALETTE = ['#e11d48', '#f97316', '#d97706', '#ca8a04', '#16a34a', '#0d9488', '#0891b2', '#2563eb', '#4f46e5', '#7c3aed', '#c026d3', '#db2777', '#64748b', '#334155'];
  function openManage() {
    const body = h('div', { class: 'sheet-body' });
    const draw = () => {
      const rows = S.labels.map((l) => labelRow(l));
      const newRow = labelRow({ id: null, name: '', color: PALETTE[(S.labels.length * 3) % PALETTE.length], grp: '', on_new_msg: 'keep', switch_to: null });
      body.replaceChildren(
        h('h5', null, 'Your labels'),
        h('p', { class: 'hint' }, 'These are set by hand. (Sales / support are system labels, set automatically, and are not managed here.) Labels in the same group replace each other (h-complete ↔ h-uncomplete). “When the customer writes” runs on every new customer message after the label was set.'),
        h('div', { class: 'col-heads' }, h('span', null, ''), h('span', null, 'Name'), h('span', null, 'Group'), h('span', null, 'When the customer writes'), h('span', null, ''), h('span', null, '')),
        ...rows, newRow,
        h('h5', null, 'Views'),
        h('p', { class: 'hint' }, 'A view shows every chat that has one of its labels, plus unread chats if you tick it.'),
        ...S.views.map((v) => viewRow(v)),
        viewRow({ id: null, name: '', label_ids: [], include_unread: false }));
    };
    async function save(op, payload, okMsg) {
      try {
        const meta = await api.call(op, payload);
        setMeta(meta);
        draw(); renderNav();
        if (S.active && S.active.data) renderLabelbar();
        refreshList();
        if (okMsg) toast(okMsg);
        return true;
      } catch (e) { toast(e.message, 'error'); return false; }
    }
    function labelRow(l) {
      const isNew = !l.id;
      const st = { color: l.color };
      const name = h('input', { type: 'text', value: l.name, placeholder: isNew ? 'New label, e.g. $-paid' : '', maxlength: 40 });
      const grp = h('input', { type: 'text', value: l.grp || '', placeholder: 'none', maxlength: 20, title: 'Labels with the same group replace each other' });
      const rule = h('select', null,
        h('option', { value: 'keep', selected: l.on_new_msg === 'keep' }, 'Keep the label'),
        h('option', { value: 'remove', selected: l.on_new_msg === 'remove' }, 'Remove it'),
        h('option', { value: 'switch', selected: l.on_new_msg === 'switch' }, 'Switch to…'));
      const to = h('select', { hidden: l.on_new_msg !== 'switch' }, S.labels.filter((x) => x.id !== l.id).map((x) => h('option', { value: x.id, selected: x.id === l.switch_to }, x.name)));
      const sw = h('button', { type: 'button', class: 'swatch-btn', style: `background:${st.color}`, title: 'Color', onclick: (e) => pickColor(e.currentTarget, (c) => { st.color = c; sw.style.background = c; if (!isNew) commit(); }) });
      const payload = () => ({ id: l.id, name: name.value, color: st.color, grp: grp.value, on_new_msg: rule.value, switch_to: rule.value === 'switch' ? Number(to.value) : null });
      const commit = () => { if (name.value.trim()) save('save_label', payload(), isNew ? 'Label added' : null); };
      name.addEventListener('input', () => { if (isNew && !grp.dataset.touched) { const m = name.value.match(/^\s*([^-\s]{1,6})-/); grp.value = m ? m[1] : ''; } });
      grp.addEventListener('input', () => { grp.dataset.touched = '1'; });
      if (!isNew) { name.addEventListener('change', commit); grp.addEventListener('change', commit); to.addEventListener('change', commit); }
      rule.addEventListener('change', () => { to.hidden = rule.value !== 'switch'; if (!isNew && (rule.value !== 'switch' || to.value)) commit(); });
      name.addEventListener('keydown', (e) => { if (e.key === 'Enter') commit(); });
      return h('div', { class: 'lab-row' }, sw, name, grp, h('div', { class: 'rule' }, rule, to),
        isNew ? null : h('button', { class: 'icon-btn del', title: 'Remove this label from every chat (the label stays)', 'aria-label': 'Remove from every chat', onclick: async () => {
          const n = (S.counts.labels || {})[l.id] || 0;
          if (!n) return toast(`No chat has ${l.name}`);
          if (!confirm(`Remove “${l.name}” from all ${n} chat${n > 1 ? 's' : ''}? The label itself stays.`)) return;
          try { const r = await api.call('label_clear', { label_id: l.id }); toast(`Removed from ${r.removed} chats`); refreshList(); if (S.active) pollChat(); } catch (e) { toast(e.message, 'error'); }
        } }, '⌫'),
        isNew ? h('button', { class: 'icon-btn del', title: 'Add label', 'aria-label': 'Add label', onclick: commit }, icon('plus'))
          : h('button', { class: 'icon-btn del', title: 'Delete label', 'aria-label': 'Delete label', onclick: () => {
            const n = (S.counts.labels || {})[l.id] || 0;
            if (confirm(`Delete “${l.name}”?${n ? ` It is on ${n} chat${n > 1 ? 's' : ''}; they lose it.` : ''}`)) save('save_label', { id: l.id, delete: true }, 'Label deleted');
          } }, icon('trash')));
    }
    function viewRow(v) {
      const isNew = !v.id;
      const ids = new Set(v.label_ids);
      const name = h('input', { type: 'text', value: v.name, placeholder: isNew ? 'New view name' : '', maxlength: 30 });
      const unread = h('input', { type: 'checkbox', checked: v.include_unread });
      const payload = () => ({ id: v.id, name: name.value, label_ids: [...ids], include_unread: unread.checked });
      const commit = () => { if (name.value.trim()) save('save_view', payload(), isNew ? 'View added' : null); };
      const pick = h('div', { class: 'pick' }, S.labels.map((l) => {
        const b = h('button', { type: 'button', class: `lt${ids.has(l.id) ? ' on' : ''}`, style: `--c:${l.color}`, onclick: () => {
          if (ids.has(l.id)) ids.delete(l.id); else ids.add(l.id);
          b.classList.toggle('on', ids.has(l.id));
          if (!isNew) commit();
        } }, l.name);
        return b;
      }));
      if (!isNew) { name.addEventListener('change', commit); unread.addEventListener('change', commit); }
      return h('div', { class: 'view-row' },
        h('div', { class: 'view-row-top' }, name, h('label', { class: 'toggle' }, unread, '+ all unread'),
          isNew ? h('button', { class: 'btn', onclick: commit }, icon('plus', 'sm'), 'Add')
            : h('button', { class: 'icon-btn', title: 'Delete view', 'aria-label': 'Delete view', onclick: () => { if (confirm(`Delete the view “${v.name}”?`)) save('save_view', { id: v.id, delete: true }, 'View deleted'); } }, icon('trash'))),
        pick);
    }
    draw();
    openModal(h('div', { class: 'sheet' },
      h('div', { class: 'sheet-head' }, h('h3', null, 'Labels & views'), h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: closeModal }, icon('x'))),
      body,
      h('div', { class: 'sheet-foot' }, h('button', { class: 'btn primary', onclick: closeModal }, 'Done'))), true);
  }
  function pickColor(anchor, done) {
    document.querySelectorAll('.pop').forEach((p) => p.remove());
    const r = anchor.getBoundingClientRect();
    const pop = h('div', { class: 'pop', style: `left:${Math.min(r.left, innerWidth - 200)}px;top:${r.bottom + 6}px` },
      h('div', { class: 'palette' }, PALETTE.map((c) => h('button', { type: 'button', style: `background:${c}`, 'aria-label': c, onclick: () => { done(c); pop.remove(); } }))));
    document.body.append(pop);
    setTimeout(() => document.addEventListener('mousedown', function off(e) { if (!pop.contains(e.target)) { pop.remove(); document.removeEventListener('mousedown', off); } }), 0);
  }

  // ------------------------------------------------------------------ modal

  let modalClosable = true;
  function openModal(content, closable = true) {
    if (modalOnClose) { const cb = modalOnClose; modalOnClose = null; cb(); }
    modalClosable = closable;
    const m = $('#modal');
    m.replaceChildren(content);
    m.hidden = false;
    m.onclick = (e) => { if (e.target === m && modalClosable) closeModal(); };
    // Tab / Shift+Tab stay inside the dialog (focus used to walk out to the sidebar behind the blur)
    m.onkeydown = (e) => {
      if (e.key !== 'Tab') return;
      const f = [...m.querySelectorAll('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])')].filter((x) => !x.disabled && x.getClientRects().length);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1], at = document.activeElement;
      if (e.shiftKey ? (at === first || !m.contains(at)) : (at === last || !m.contains(at))) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    };
    const f = content.querySelector('input:not([type=radio]),button');
    if (f) setTimeout(() => f.focus(), 30);
  }
  let modalOnClose = null;   // set by a dialog that must hear about any close (askLinkOwner)
  function closeModal() {
    const cb = modalOnClose; modalOnClose = null;
    $('#modal').hidden = true; $('#modal').replaceChildren(); document.querySelectorAll('.pop').forEach((p) => p.remove());
    if (cb) cb();
  }

  // ------------------------------------------------------------------ wiring

  function bindUi() {
    $('#manageBtn').replaceChildren(icon('sliders', 'sm'));
    $('#manageBtn').onclick = openManage;
    $('#menuBtn').replaceChildren(icon('menu'));
    $('#menuBtn').onclick = () => { $('#app').classList.add('side-open'); $('#scrim').hidden = false; };
    $('#scrim').onclick = () => { $('#app').classList.remove('side-open'); $('#scrim').hidden = true; };
    $('.search-ic').replaceChildren(icon('search', 'sm'));
    $('#staffBtn').onclick = openAccount;
    $('#bellBtn').onclick = async () => {
      S.notify = !S.notify;
      if (S.notify && window.Notification && Notification.permission === 'default') await Notification.requestPermission().catch(() => {});
      store('desk_notify', S.notify); renderStaff();
      toast(S.notify ? 'Alerts on' : 'Alerts off');
    };
    $('#themeBtn').onclick = () => {
      const cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      const next = cur === 'dark' ? 'light' : 'dark';
      store('desk_theme', next);
      applyTheme(next);
    };
    applyTheme(store('desk_theme'));
    renderStaff();
    $('#helpBtn').replaceChildren(icon('help'));
    $('#helpBtn').onclick = openHelp;
    const sortBtn = h('button', { id: 'sortBtn', class: 'sort-btn', type: 'button' }, icon('sort'));
    $('#helpBtn').before(sortBtn);
    const paintSort = () => {
      const t = S.sortOld ? 'Oldest first. Click for newest first' : 'Newest first. Click for oldest first';
      sortBtn.classList.toggle('old', S.sortOld);
      sortBtn.title = t; sortBtn.setAttribute('aria-label', t); sortBtn.setAttribute('aria-pressed', String(S.sortOld));
    };
    sortBtn.onclick = () => {
      S.sortOld = !S.sortOld; store('desk_sort_old', S.sortOld); paintSort();
      $('#list').scrollTop = 0;
      renderList(true);
      if (S.sortOld && S.more) refreshList(true);
    };
    paintSort();
    let qTimer;
    // Enter opens the top result of THIS search: it runs the search now (no 250 ms wait) and waits for the
    // answer, then opens the top row only if the box still says the same. (It used to open whatever row was
    // on top before the answer came, often another customer.) The Enter never reaches the desk shortcuts.
    $('#search').addEventListener('keydown', async (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault(); e.stopPropagation();
      const box = e.target, q = box.value.trim(), nav = S.nav || 0;
      if (q !== S.q || S.listQ !== q) {
        clearTimeout(qTimer); S.q = q;
        await refreshList(true);
        // the answer came late: give up if the person moved on meanwhile (left the box, opened or closed a chat,
        // typed something else), or the search failed. Switching chats under them sent their typing to the wrong chat.
        if (document.activeElement !== box || (S.nav || 0) !== nav) return;
      }
      if (box.value.trim() !== q || S.q !== q || S.listQ !== q) return;
      // the first row the search matched (the open chat stays in the list even when it does not match)
      const f = ordered().find((x) => !S.listRows || S.listRows.has(x.contact));
      if (f) { box.blur(); openChat(f.contact); }
    });
    $('#search').addEventListener('input', (e) => {
      clearTimeout(qTimer);
      qTimer = setTimeout(() => { S.q = e.target.value.trim(); refreshList(true); }, 250);
    });
    // Esc or the small x empties the box without an 'input' event in Chrome: the list must follow
    $('#search').addEventListener('search', (e) => { if (!e.target.value && S.q) { clearTimeout(qTimer); S.q = ''; refreshList(true); } });
    const list = $('#list');
    // one listener for every row (rows are reused across polls)
    list.addEventListener('click', (e) => { const r = e.target.closest('.row'); if (r && r.dataset.contact) openChat(r.dataset.contact); });
    // the "waiting for 2h 10m" tooltip of a red dot is refreshed when hovered (rows are not
    // rebuilt every minute just for that text)
    list.addEventListener('pointerover', (e) => {
      const dot = e.target.closest && e.target.closest('.badge-n.late');
      const r = dot && dot.closest('.row');
      const c = r && S.chats.find((x) => x.contact === r.dataset.contact);
      if (c && c.last_in_at) dot.title = `Unsolved · customer last wrote ${dur(now() - Date.parse(c.last_in_at))} ago`;
    });
    list.addEventListener('pointerenter', () => { S.listHover = true; });
    list.addEventListener('pointerleave', () => { S.listHover = false; });
    let moreQueued = false;
    list.addEventListener('scroll', () => {
      S.listScrollAt = Date.now();
      if (moreQueued) return;
      moreQueued = true;
      requestAnimationFrame(() => { moreQueued = false; if (list.scrollHeight - list.scrollTop - list.clientHeight < 300) loadMore(); });
    }, { passive: true });
    $('#chat').replaceChildren(...emptyChat());
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        refreshList(false, true); loopList();
        if (S.active && S.active.data) { pollChat(); if (S.active.data.conv.unread) markRead(S.active.contact); }
      }
    });
    // waiting timers / "x min left" (both re-render only when their minute changed)
    setInterval(() => { if (S.active && S.active.data && !document.hidden) { renderHead(); renderSysbar(); } }, 30000);
    document.addEventListener('keydown', onKey);
    // the sound is started with the first key or click, so the bell itself never waits for it
    const wakeSound = () => { if (!S.sounds) return; try { audioCtx = audioCtx || new AudioContext(); if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {}); } catch (e) { /* no sound */ } };
    for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, wakeSound, { once: true, capture: true });
    // resting on a row for a moment fetches that chat ahead of the click
    let restT = null;
    list.addEventListener('pointerover', (e) => {
      clearTimeout(restT);
      const r = e.pointerType !== 'touch' && e.target.closest && e.target.closest('.row');
      if (r && r.dataset.contact) restT = setTimeout(() => { if (Date.now() - S.listScrollAt > 300) prefetchChat(r.dataset.contact); }, 200);
    });
    list.addEventListener('pointerleave', () => clearTimeout(restT));
  }

  function moveChat(dir) {
    const L = ordered();
    if (!L.length) return;
    let i = S.active ? L.findIndex((x) => x.contact === S.active.contact) : -1, step = dir;
    if (!S.active && leftAt && leftAt.key === listKey() && leftAt.i >= 0) {
      i = L.findIndex((x) => x.contact === leftAt.contact);
      if (i < 0) { i = leftAt.i; step = dir > 0 ? 0 : -1; }   // it left the list: its place now holds the next one
    }
    const next = L[Math.max(0, Math.min(L.length - 1, i < 0 ? 0 : i + step))];
    if (next) { openChat(next.contact); scrollRowIntoView(next.contact); }
  }
  function focusSearch() { const el = $('#search'); el.focus(); el.select(); }
  function focusReply() { const ta = $('#reply'); if (ta && !ta.closest('[hidden]')) ta.focus(); else if (S.active) toast('The reply window is closed for this chat'); }
  function setKindKey(kind) {
    const t = S.active && S.active.data && S.active.data.thread;
    if (!t) return toast('No conversation episode to label');
    if (t.kind === kind) return toast(`Already ${kind}`);
    setKind(t, kind);
  }
  function onKey(e) {
    if (e.defaultPrevented) return;   // already handled (e.g. Enter in the search box): never a second action
    const el = document.activeElement;
    const typing = el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
    const k = e.key;
    const ctrl = e.ctrlKey || e.metaKey;
    const modalOpen = !$('#modal').hidden;
    const popOpen = document.querySelector('.label-pop');

    // undo bar first
    if (pending && !typing && !modalOpen) {
      if (k === 'z' || k === 'Z') { e.preventDefault(); cancelPending(); return; } // only Z undoes (Esc just closes)
      if (k === 'Enter' && !S.active) { e.preventDefault(); flushPending(); return; }
    }
    if (k === 'Escape') {
      if (modalOpen) { if (modalClosable) closeModal(); return; }
      if (viewer) { closeViewer(); return; }
      if (popOpen) { popOpen.remove(); return; }
      if (typing) { el.blur(); return; }
      if (S.active) closeChat();
      return;
    }
    if (modalOpen) return;

    // BSB combinations (work even while typing)
    if (ctrl && !e.shiftKey && (k === 'k' || k === 'K')) { e.preventDefault(); focusSearch(); return; }
    if (ctrl && !e.shiftKey && (k === 'm' || k === 'M')) { e.preventDefault(); focusReply(); return; }
    if (ctrl && e.shiftKey && (k === 'E' || k === 'e')) { e.preventDefault(); if (!e.repeat) completeChat(); return; }
    if (ctrl && e.shiftKey && (k === 'U' || k === 'u')) { e.preventDefault(); markUnreadAndLeave(); return; }
    if (ctrl && e.shiftKey && (k === 'L' || k === 'l')) { e.preventDefault(); openLabelPicker(); return; }
    if (ctrl && e.shiftKey && (k === '[' || k === '{')) { e.preventDefault(); moveChat(-1); return; }
    if (ctrl && e.shiftKey && (k === ']' || k === '}')) { e.preventDefault(); moveChat(1); return; }
    if (e.altKey && (k === 'ArrowDown' || k === 'ArrowUp')) { e.preventDefault(); moveChat(k === 'ArrowDown' ? 1 : -1); return; }
    if (e.altKey && /^[1-9]$/.test(k) && S.active) {
      const l = S.labels[Number(k) - 1];
      if (l) { e.preventDefault(); toggleLabel(l.id); }
      return;
    }
    if (typing || ctrl || e.altKey) return;
    if (popOpen) return;

    switch (k) {
      case 'j': case 'ArrowDown': e.preventDefault(); moveChat(1); return;
      case 'End': if (S.active) { e.preventDefault(); jumpLatest(); } return;
      case 'Home': if (S.active) { e.preventDefault(); histHome(); } return;
      case 'k': case 'ArrowUp': e.preventDefault(); moveChat(-1); return;
      case 'Tab': e.preventDefault(); moveChat(e.shiftKey ? -1 : 1); return;
      case 'Enter': if (S.active) { e.preventDefault(); focusReply(); } return;   // also while the undo bar shows: the next chat is what is on screen
      case 'r': case 'R': if (S.active) { e.preventDefault(); focusReply(); } return;
      // a held key repeats: only the first press solves
      case 'v': case 'V': if (S.active) { e.preventDefault(); if (!e.repeat) completeChat(); } return;
      case 'u': case 'U': if (S.active) { e.preventDefault(); markUnreadAndLeave(); } return;
      case 'l': case 'L': if (S.active) { e.preventDefault(); openLabelPicker(); } return;
      case 's': case 'S': if (S.active) { e.preventDefault(); setKindKey('sales'); } return;
      case 'h': case 'H': if (S.active) { e.preventDefault(); setKindKey('support'); } return;
      case 'x': case 'X': if (S.active) { e.preventDefault(); setKindKey('ignore'); } return;
      case 'q': case 'Q': if (S.active) { e.preventDefault(); openQuick(); } return;
      case 'c': case 'C': if (S.active) { e.preventDefault(); toggleDetails(); } return;
      case 'n': case 'N': if (S.active) { e.preventDefault(); copyNumber(); } return;
      case 'g': case 'G': if (S.active && isAdmin()) { e.preventDefault(); praiseChat(e.shiftKey); } return;
      case 'm': case 'M': e.preventDefault(); openMyDay(); return;
      case '/': case 'f': case 'F': e.preventDefault(); focusSearch(); return;
      case '?': case 'i': case 'I': e.preventDefault(); openHelp(); return;
      default:
        if (/^[1-9]$/.test(k) && MAIN_VIEWS[Number(k) - 1]) { e.preventDefault(); setView(MAIN_VIEWS[Number(k) - 1][0]); }
    }
  }

  start();
})();
