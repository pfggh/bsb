/* Teshrij Desk — Whish payment check on W2W notices.
 * When a customer forwards Whish's "<Name> has sent you a W2W transfer…", the bubble gets a badge:
 *   Checking…  →  Confirmed. amount: 15$   or   Payment not found! ask for screenshot
 * The server (edge fn whish_status → public.whish_w2w_status) matches the notice against the transfers the
 * Whish phone actually received. It reads the message itself, so nothing typed here can fake a "Confirmed".
 * Badges update in place; app.js only calls DeskWhish.badge(m) while building a bubble. */
(function () {
  'use strict';
  const C = window.DESK;
  const RE = /has sent you a W2W transfer/i;
  const URL_ = `${C.supabaseUrl}/functions/v1/whish_status`;
  const FAST_MS = 4000;          // while something says Checking…
  const SLOW_MS = 60000;         // re-check "not found" now and then (a late Whish notification can still arrive)
  const state = new Map();       // message id -> { status, amount, currency, at }
  const els = new Map();         // message id -> Set of badge elements on screen
  let timer = null, busy = false, fails = 0;

  const isW2W = (m) => !!m && m.dir !== 'Outgoing' && RE.test(String(m.text || ''));
  const token = () => { try { return localStorage.getItem('desk_token') || ''; } catch (e) { return ''; } };

  function money(s) {
    const n = Number(s.amount);
    const v = Number.isFinite(n) ? (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, '')) : '?';
    const cur = String(s.currency || 'USD').toUpperCase();
    return cur === 'USD' ? `${v}$` : `${v} ${cur}`;
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function paint(b, s) {
    const st = s ? s.status : 'checking';
    b.hidden = st === 'none';
    b.className = `w2w w2w-${st}`;
    b.replaceChildren();
    if (st === 'confirmed') {
      b.title = s.paid_at ? `Received on the Whish phone at ${new Date(s.paid_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hourCycle: 'h12' })}` : '';
      b.append(el('span', 'w2w-ico', '✓'), el('span', 'w2w-txt', `Confirmed. amount: ${money(s)}`));
    } else if (st === 'not_found') {
      b.title = 'No transfer with this name reached the Whish phone around this time';
      b.append(el('span', 'w2w-ico', '!'), el('span', 'w2w-txt', 'Payment not found! ask for screenshot'));
    } else if (st === 'offline') {
      b.title = 'The Whish phone has not checked in for hours, so this cannot be verified yet';
      b.append(el('span', 'w2w-ico', '?'), el('span', 'w2w-txt', 'Can’t check: Whish phone offline'));
    } else {
      b.title = 'Looking for this transfer on the Whish phone';
      const dots = el('span', 'w2w-dots');
      dots.append(el('i'), el('i'), el('i'));
      b.append(el('span', 'w2w-coin', '$'), el('span', 'w2w-txt', 'Checking'), dots);
    }
  }

  function repaint(id) {
    const set = els.get(id);
    if (!set) return;
    for (const b of set) {
      if (!b.isConnected && b.dataset.mounted) { set.delete(b); continue; }
      paint(b, state.get(id));
    }
    if (!set.size) els.delete(id);
  }

  /** The badge for this message, or null when it is not a W2W notice. */
  function badge(m) {
    if (!isW2W(m) || C.demo) return null;
    const id = String(m.id);
    const b = el('div', 'w2w');
    b.setAttribute('role', 'status');
    b.setAttribute('aria-live', 'polite');
    requestAnimationFrame(() => { b.dataset.mounted = '1'; });
    if (!els.has(id)) els.set(id, new Set());
    els.get(id).add(b);
    paint(b, state.get(id));
    schedule(200);
    return b;
  }

  // which ids on screen still need an answer
  function due() {
    const now = Date.now(), out = [];
    for (const [id, set] of els) {
      if (![...set].some((b) => b.isConnected || !b.dataset.mounted)) { els.delete(id); continue; }
      const s = state.get(id);
      if (!s || s.status === 'checking' || s.status === 'offline'
          || (s.status === 'not_found' && now - s.at > SLOW_MS)) out.push(id);
    }
    return out.slice(0, 100);
  }

  function schedule(ms) {
    if (timer) return;
    timer = setTimeout(tick, ms);
  }

  async function tick() {
    timer = null;
    if (busy) return schedule(1000);
    const ids = due();
    if (!ids.length) {
      if ([...state.values()].some((s) => s.status === 'not_found')) schedule(SLOW_MS);
      return;
    }
    const t = token();
    if (!/^dsk_[A-Za-z0-9]{32}$/.test(t)) return;
    busy = true;
    try {
      const r = await fetch(URL_, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-desk-token': t },
        body: JSON.stringify({ ids: ids.map(Number) }),
      });
      const d = await r.json().catch(() => null);
      if (!r.ok || !d || !d.ok) throw new Error(`HTTP ${r.status}`);
      fails = 0;
      const now = Date.now();
      for (const id of ids) {
        const s = d.s && d.s[id];
        state.set(id, s ? { ...s, at: now } : { status: 'none', at: now });
        repaint(id);
      }
    } catch (e) {
      fails++;
    } finally {
      busy = false;
    }
    const waiting = [...els.keys()].some((id) => { const s = state.get(id); return !s || s.status === 'checking' || s.status === 'offline'; });
    schedule(waiting ? Math.min(FAST_MS * 2 ** Math.min(fails, 4), 60000) : SLOW_MS);
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(300); });
  window.DeskWhish = Object.freeze({ badge, isW2W });
})();
