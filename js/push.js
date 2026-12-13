/* Teshrij Desk — live push (2026-12-12). The database says "something changed" through Supabase Realtime and the
 * page asks the desk for it at once, instead of asking every few seconds whether anything happened.
 * A message carries no customer data: {l: the list changed, h: who is here changed, c: [keys of changed chats]}.
 * Everything works without it: live() is false while the connection is down, and the page polls as it always did. */
(function () {
  'use strict';
  const BEAT_MS = 20000, DEAD_MS = 45000, RETRY_MS = [1000, 2000, 5000, 10000, 30000];
  let cfg = null, ws = null, ref = 0, joinRef = '', joined = false, okAt = 0, tries = 0, retryTimer = null, beatTimer = null;
  let onChange = null, onLive = null, onTalk = null;

  const live = () => joined && Date.now() - okAt < DEAD_MS;
  function send(topic, event, payload) {
    const r = String(++ref);
    try { ws.send(JSON.stringify({ topic, event, payload, ref: r, join_ref: joinRef || r })); } catch (e) { /* the close handler reconnects */ }
    return r;
  }
  function drop() {
    clearInterval(beatTimer); beatTimer = null;
    joined = false; joinRef = '';
    const old = ws; ws = null;
    if (old) { old.onopen = old.onmessage = old.onclose = old.onerror = null; try { old.close(); } catch (e) { /* already closed */ } }
  }
  function retry() {
    drop();
    if (!cfg || retryTimer) return;
    const wait = RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)];
    retryTimer = setTimeout(() => { retryTimer = null; connect(); }, wait + Math.random() * 500);
  }
  function connect() {
    if (!cfg || ws || typeof WebSocket !== 'function') return;
    const channel = `realtime:${cfg.topic}`;
    let sock;
    try { sock = new WebSocket(`${cfg.url.replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=${encodeURIComponent(cfg.key)}&vsn=1.0.0`); } catch (e) { retry(); return; }
    ws = sock;
    okAt = Date.now();
    sock.onopen = () => {
      okAt = Date.now();
      joinRef = send(channel, 'phx_join', { config: { broadcast: { ack: false, self: false }, presence: { key: '' }, postgres_changes: [], private: false } });
    };
    sock.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch (x) { return; }
      okAt = Date.now();
      if (m.topic !== channel) return;
      if (m.event === 'phx_reply' && m.ref === joinRef && !joined) {
        if (!m.payload || m.payload.status !== 'ok') { retry(); return; }
        joined = true; tries = 0;
        if (onLive) onLive();   // anything that happened while we were not connected
      } else if (m.event === 'broadcast' && m.payload && m.payload.event === 'change') {
        if (onChange) { try { onChange(m.payload.payload || {}); } catch (x) { /* a listener never breaks the connection */ } }
      } else if (m.event === 'broadcast' && m.payload && m.payload.event === 'talk') {   // the owner started or stopped talking (js/talk.js)
        if (onTalk) { try { onTalk(m.payload.payload || {}); } catch (x) { /* a listener never breaks the connection */ } }
      } else if (m.event === 'phx_error' || m.event === 'phx_close') retry();
    };
    sock.onclose = sock.onerror = () => retry();
    beatTimer = setInterval(() => {
      if (Date.now() - okAt > DEAD_MS) { retry(); return; }
      if (sock.readyState === 1) send('phoenix', 'heartbeat', {});
    }, BEAT_MS);
  }
  // {url, key, topic} from the desk's answers; null = push is off
  function configure(c) {
    const ok = c && typeof c.url === 'string' && /^https:\/\//.test(c.url) && typeof c.key === 'string' && typeof c.topic === 'string';
    const next = ok ? { url: c.url, key: c.key, topic: c.topic } : null;
    if (JSON.stringify(next) === JSON.stringify(cfg)) return;
    cfg = next; tries = 0;
    clearTimeout(retryTimer); retryTimer = null;
    drop();
    connect();
  }
  function wake() {   // the tab is back or the network returned: do not wait for the retry timer
    if (!cfg || live()) return;
    clearTimeout(retryTimer); retryTimer = null; tries = 0;
    drop(); connect();
  }
  window.addEventListener('online', wake);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  window.DeskPush = { configure, live, listen(change, connected) { onChange = change; onLive = connected; }, onTalk(fn) { onTalk = fn; } };
})();
