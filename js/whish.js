/* Teshrij Desk — Whish payment check and Anghami ID button.
 * W2W notices ("<Name> has sent you a W2W transfer…") and payment screenshots get a badge:
 *   Checking…  →  Confirmed. amount: 15$   or   Payment not found! ask for screenshot
 *   (also: Sent to another number!, Old payment, several same-amount payments)
 * Anghami profile / settings screenshots get a big "Copy Anghami ID" button.
 * The server (edge fn whish_status → public.whish_w2w_status) reads screenshots once with an AI model and
 * matches them against the transfers the Whish phone actually received. It reads the messages itself, so
 * nothing typed here can fake a "Confirmed". Badges update in place; app.js only calls DeskWhish.badge(m). */
(function () {
  'use strict';
  const C = window.DESK;
  const RE = /has sent you a W2W transfer/i;
  const URL_ = `${C.supabaseUrl}/functions/v1/whish_status`;
  const FAST_MS = 1500;          // while something says Checking… or a screenshot is being read
  const SLOW_MS = 60000;         // re-check "not found" now and then (a late Whish notification can still arrive)
  const state = new Map();       // message id -> { status, amount, currency, at }
  const els = new Map();         // message id -> Set of badge elements on screen
  let timer = null, busy = false, fails = 0;

  const isImage = (m) => /^image/i.test(String(m.media_type || ''));
  const isW2W = (m) => !!m && m.dir !== 'Outgoing' && (RE.test(String(m.text || '')) || isImage(m));
  const token = () => { try { return localStorage.getItem('desk_token') || ''; } catch (e) { return ''; } };

  function money(s) {
    const n = Number(s.amount);
    const v = Number.isFinite(n) ? (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, '')) : '?';
    const cur = String(s.currency || 'USD').toUpperCase();
    return cur === 'USD' ? `${v}$` : `${v} ${cur}`;
  }

  function phone(d) {
    const s = String(d || '').replace(/\D/g, '');
    const m = s.match(/^961(\d{1,2})(\d{3})(\d{3})$/);
    return m ? `+961 ${m[1]} ${m[2]} ${m[3]}` : s;
  }
  function day(iso) {
    const d = new Date(`${iso}T12:00:00`);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  }
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; } catch (e) { /* older browsers */ }
    const ta = Object.assign(document.createElement('textarea'), { value: t });
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.append(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove(); return ok;
  }
  function anghamiButton(id) {
    const b = el('button', 'ang-copy');
    b.type = 'button';
    b.title = 'Copy this Anghami ID';
    b.setAttribute('aria-label', `Copy Anghami ID ${id}`);
    const ico = el('span', 'ang-ico');
    ico.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M9 18V5l12-2v13a3 3 0 1 1-2-2.83V7.4l-8 1.33V18a3 3 0 1 1-2-2.83z"/></svg>';
    const txt = el('span', 'ang-txt');
    txt.append(el('span', 'ang-lbl', 'Copy Anghami ID'), el('span', 'ang-id', id));
    const done = el('span', 'ang-done', 'Copied ✓');
    b.append(ico, txt, done);
    b.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const ok = await copyText(id);
      b.classList.remove('copied', 'fail'); void b.offsetWidth;
      b.classList.add(ok ? 'copied' : 'fail');
      done.textContent = ok ? 'Copied ✓' : 'Copy failed';
      clearTimeout(b._t); b._t = setTimeout(() => b.classList.remove('copied', 'fail'), 1600);
    });
    return b;
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function paint(b, s) {
    // images: nothing until the server has read them; text notices: Checking… right away
    const st = s ? s.status : (b.dataset.img ? 'reading' : 'checking');
    b.hidden = st === 'none' || st === 'reading' || !st;
    b.className = `w2w w2w-${st}`;
    b.replaceChildren();
    if (st === 'anghami') {
      b.title = '';
      b.append(anghamiButton(String(s.anghami_id)));
    } else if (st === 'wrong_number') {
      b.title = 'The receipt shows a receiver that is not one of our Whish numbers';
      b.append(el('span', 'w2w-ico', '!'), el('span', 'w2w-txt', `Sent to another number! (${phone(s.receiver)})`));
    } else if (st === 'old') {
      b.title = 'This receipt is from an earlier payment, not a new one';
      b.append(el('span', 'w2w-ico', '?'), el('span', 'w2w-txt', `Old payment from ${day(s.date)}: ask for the new one`));
    } else if (st === 'ambiguous') {
      b.title = 'The screenshot has no time and several transfers with this amount came in';
      b.append(el('span', 'w2w-ico', '?'), el('span', 'w2w-txt', 'Several payments with this amount: check Whish'));
    } else if (st === 'confirmed') {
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
    if (isImage(m)) b.dataset.img = '1';
    b.setAttribute('role', 'status');
    b.setAttribute('aria-live', 'polite');
    requestAnimationFrame(() => { b.dataset.mounted = '1'; });
    if (!els.has(id)) els.set(id, new Set());
    els.get(id).add(b);
    paint(b, state.get(id));
    schedule(40);                // one request for every badge drawn in this frame
    return b;
  }

  // which ids on screen still need an answer
  function due() {
    const now = Date.now(), out = [];
    for (const [id, set] of els) {
      if (![...set].some((b) => b.isConnected || !b.dataset.mounted)) { els.delete(id); continue; }
      const s = state.get(id);
      if (!s || s.status === 'checking' || s.status === 'offline' || s.status === 'reading'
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
    const waiting = [...els.keys()].some((id) => { const s = state.get(id); return !s || ['checking', 'offline', 'reading'].includes(s.status); });
    schedule(waiting ? Math.min(FAST_MS * 2 ** Math.min(fails, 4), 60000) : SLOW_MS);
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(40); });
  window.DeskWhish = Object.freeze({ badge, isW2W });
})();
