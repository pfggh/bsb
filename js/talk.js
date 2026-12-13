/* Teshrij Desk — "Talk to the team" (2026-12-13). The owner presses the button in Team & quality, speaks into the
 * microphone, and every open desk plays it live. Nothing is recorded.
 *   How the sound travels: microphone -> 16 kHz -> small pieces (0.2 s, 8-bit) -> Supabase Realtime (a random topic per
 *   talk) -> the staff pages. Every piece is signed with a key that exists only in the owner's page while the talk
 *   lasts; the staff pages get the matching public key from the desk server and play only pieces it fits, so nobody
 *   else can speak on the channel.
 *   Who may talk: the server decides (boot answer talk_can; desk.config talk + talk_who). Staff pages only listen.
 *   A staff page learns that a talk started from the push (event 'talk') and from every list answer ({talk: id}).
 * Owns its own screen parts: #talkBox (the owner's control, bottom right) and #talkBar (what staff see, top). */
(function () {
  'use strict';
  const RATE = 16000, CHUNK = 3200;           // 0.2 s per piece
  const LEAD_S = 0.3, MAX_AHEAD_S = 1.5;      // playback: start this far ahead; never queue more than this
  const BEAT_MS = 4000, HEAR_MS = 8000, SILENT_MS = 6000;
  const api = () => window.DeskApi;
  const enc = new TextEncoder();

  // ---------------------------------------------------------------- small tools
  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : String(v));
    }
    for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
    return e;
  }
  const SVG = {
    mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4"/>',
    micOff: '<path d="M9 9v2a3 3 0 0 0 5.1 2.1M15 9.3V5a3 3 0 0 0-5.7-1.3M19 10v1a7 7 0 0 1-.6 2.8M5 10v1a7 7 0 0 0 11 5.7M12 18v4M3 3l18 18"/>',
    sound: '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  };
  function icon(name) {
    const s = document.createElement('span');
    s.innerHTML = `<svg class="i sm" viewBox="0 0 24 24" aria-hidden="true">${SVG[name] || ''}</svg>`;
    return s.firstChild;
  }
  function b64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 4096) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 4096));
    return btoa(s);
  }
  function unb64(s) {
    const bin = atob(s), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  // 8-bit telephone coding (G.711 µ-law) of 16 kHz sound: half the size of plain 16-bit, fine for a voice
  function pack(f) {
    const o = new Uint8Array(f.length);
    for (let i = 0; i < f.length; i++) {
      let s = Math.round(Math.max(-1, Math.min(1, f[i])) * 32767), sign = 0;
      if (s < 0) { s = -s; sign = 0x80; }
      if (s > 32635) s = 32635;
      s += 132;
      let exp = 7;
      for (let m = 0x4000; (s & m) === 0 && exp > 0; m >>= 1) exp--;
      o[i] = ~(sign | (exp << 4) | ((s >> (exp + 3)) & 0x0f)) & 0xff;
    }
    return o;
  }
  function unpack(u) {
    const f = new Float32Array(u.length);
    for (let i = 0; i < u.length; i++) {
      const b = ~u[i] & 0xff, s = ((((b & 0x0f) << 3) + 132) << ((b >> 4) & 7)) - 132;
      f[i] = (b & 0x80 ? -s : s) / 32768;
    }
    return f;
  }
  // what is signed: "<talk id>.<piece number>.<kind>." followed by the sound bytes
  function signed(id, n, kind, bytes) {
    const head = enc.encode(`${id}.${n}.${kind}.`), out = new Uint8Array(head.length + (bytes ? bytes.length : 0));
    out.set(head); if (bytes) out.set(bytes, head.length);
    return out;
  }
  const ALG = { name: 'ECDSA', namedCurve: 'P-256' }, SIGN = { name: 'ECDSA', hash: 'SHA-256' };
  const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const names = (a) => a.join(', ');
  const report = (m, d) => { try { api().report('talk', m, d); } catch (e) { /* never breaks the talk */ } };

  // ---------------------------------------------------------------- one Realtime channel (same wire format as js/push.js)
  function openChannel(rt, topic, onMsg, onState) {
    const chan = `realtime:${topic}`;
    let ws = null, ref = 0, joinRef = '', joined = false, closed = false, beat = null, retryT = null, tries = 0;
    const raw = (t, ev, payload) => { const r = String(++ref); try { ws.send(JSON.stringify({ topic: t, event: ev, payload, ref: r, join_ref: joinRef || r })); } catch (e) { /* onclose reconnects */ } return r; };
    function drop() {
      clearInterval(beat); beat = null; joined = false; joinRef = '';
      const old = ws; ws = null;
      if (old) { old.onopen = old.onmessage = old.onclose = old.onerror = null; try { old.close(); } catch (e) { /* closed */ } }
      if (onState) onState(false);
    }
    function retry() {
      drop();
      if (closed || retryT) return;
      retryT = setTimeout(() => { retryT = null; connect(); }, [500, 1000, 2000, 4000][Math.min(tries++, 3)]);
    }
    function connect() {
      if (closed || ws) return;
      let sock;
      try { sock = new WebSocket(`${rt.url.replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=${encodeURIComponent(rt.key)}&vsn=1.0.0`); } catch (e) { retry(); return; }
      ws = sock;
      sock.onopen = () => { joinRef = raw(chan, 'phx_join', { config: { broadcast: { ack: false, self: false }, presence: { key: '' }, postgres_changes: [], private: false } }); };
      sock.onmessage = (e) => {
        let m;
        try { m = JSON.parse(e.data); } catch (x) { return; }
        if (m.topic !== chan) return;
        if (m.event === 'phx_reply' && m.ref === joinRef && !joined) {
          if (!m.payload || m.payload.status !== 'ok') { retry(); return; }
          joined = true; tries = 0;
          if (onState) onState(true);
        } else if (m.event === 'broadcast' && m.payload && m.payload.event === 'a') {
          if (onMsg) { try { onMsg(m.payload.payload || {}); } catch (x) { /* a bad piece never breaks the connection */ } }
        } else if (m.event === 'phx_error' || m.event === 'phx_close') retry();
      };
      sock.onclose = sock.onerror = () => retry();
      beat = setInterval(() => { if (sock.readyState === 1) raw('phoenix', 'heartbeat', {}); }, 20000);
    }
    connect();
    return {
      ready: () => joined,
      // false = not sent (not connected, or the line is backed up: live sound is dropped, never queued for later)
      send(p) { if (!joined || !ws || ws.readyState !== 1 || ws.bufferedAmount > 150000) return false; raw(chan, 'broadcast', { type: 'broadcast', event: 'a', payload: p }); return true; },
      close() { closed = true; clearTimeout(retryT); drop(); },
    };
  }

  // ---------------------------------------------------------------- state
  let me = null, can = false;
  const T = {            // the owner's side
    mode: 'off',         // off | open (box shown, not talking) | starting | live
    talk: null, chan: null, stream: null, ctx: null, node: null, keys: null, n: 0, chain: Promise.resolve(), pending: 0,
    muted: false, level: 0, sent: 0, dropped: 0, ears: [], desks: [], leftS: null, note: '', error: '', beatT: null, drawT: null, quietAt: 0,
  };
  const L = {            // a listening page
    talk: null, chan: null, ctx: null, gain: null, an: null, key: null, last: 0, nextT: 0, chain: Promise.resolve(),
    got: 0, bad: 0, lastAt: 0, level: 0, playing: false, held: false, release: null, hearT: null, watchT: null, drawT: null, saidPlaying: null, ended: false, mutedNow: false,
  };
  let seenId = 0, asking = false;

  // ================================================================= the owner's side
  function micError(e) {
    const n = e && e.name;
    if (n === 'NotAllowedError' || n === 'SecurityError') return 'The browser blocked the microphone. Allow it for this site (the icon left of the address), then press Start again.';
    if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'No microphone was found on this device.';
    if (n === 'NotReadableError') return 'Another program is using the microphone. Close it and try again.';
    return `Could not start: ${(e && e.message) || e}`;
  }
  async function start() {
    if (T.mode === 'starting' || T.mode === 'live') return;
    T.mode = 'starting'; T.error = ''; T.note = 'Asking for the microphone…'; drawBox();
    try {
      if (!navigator.mediaDevices || !window.AudioWorkletNode || !window.crypto || !crypto.subtle) throw new Error('this browser cannot do it (use a current Chrome, Edge, Firefox or Safari)');
      T.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      T.note = 'Connecting…'; drawBox();
      T.keys = await crypto.subtle.generateKey(ALG, false, ['sign', 'verify']);
      const pub = b64(new Uint8Array(await crypto.subtle.exportKey('raw', T.keys.publicKey)));
      T.ctx = new (window.AudioContext || window.webkitAudioContext)();
      await T.ctx.audioWorklet.addModule(`js/talk-worklet.js?v=${(window.DESK && window.DESK.version) || 0}`);
      const r = await api().call('talk_start', { pub });
      if (!r.talk || !r.rt) throw new Error('the server did not open the talk');
      T.talk = r.talk; seenId = r.talk.id; T.n = 0; T.sent = 0; T.dropped = 0; T.pending = 0; T.muted = false; T.ears = []; T.desks = []; T.leftS = null;
      T.chan = openChannel(r.rt, r.talk.topic, null, null);
      const src = T.ctx.createMediaStreamSource(T.stream);
      T.node = new AudioWorkletNode(T.ctx, 'talk-capture', { numberOfInputs: 1, numberOfOutputs: 1, processorOptions: { rate: RATE, chunk: CHUNK } });
      T.node.port.onmessage = (e) => piece(e.data);
      const zero = T.ctx.createGain(); zero.gain.value = 0;       // the graph must end at the speakers to run; silent
      src.connect(T.node); T.node.connect(zero); zero.connect(T.ctx.destination);
      if (T.ctx.state === 'suspended') await T.ctx.resume().catch(() => {});
      T.mode = 'live'; T.note = ''; T.startedAt = Date.now();
      T.beatT = setInterval(beat, BEAT_MS); setTimeout(beat, 1200);
      T.drawT = setInterval(drawBox, 250);
      report('started', { id: r.talk.id, rate: T.ctx.sampleRate });
      drawBox();
    } catch (e) {
      const msg = e && e.status ? e.message : micError(e);
      teardown();
      T.mode = 'open'; T.error = msg; drawBox();
      report('start failed', { why: String(msg).slice(0, 120) });
    }
  }
  // one piece of sound from the microphone (Float32Array at 16 kHz): sign it and send it, in order
  function piece(f) {
    if (T.mode !== 'live' || !T.talk) return;
    let sum = 0;
    for (let i = 0; i < f.length; i++) sum += f[i] * f[i];
    T.level = Math.sqrt(sum / f.length);
    const now = Date.now();
    let kind = 'a', bytes = null;
    if (T.muted) { if (now - T.quietAt < 1000) return; T.quietAt = now; kind = 'm'; } else bytes = pack(f);   // muted: one "still here" a second
    if (T.pending > 8) { T.dropped++; return; }                   // the device cannot keep up: skip, never lag behind
    const id = T.talk.id, n = ++T.n, chan = T.chan, key = T.keys.privateKey;
    T.pending++;
    T.chain = T.chain.then(async () => {
      const sig = new Uint8Array(await crypto.subtle.sign(SIGN, key, signed(id, n, kind, bytes)));
      if (chan.send({ i: id, n, k: kind, a: bytes ? b64(bytes) : undefined, s: b64(sig) })) T.sent++; else T.dropped++;
    }).catch(() => { T.dropped++; }).finally(() => { T.pending--; });
  }
  async function beat() {
    if (T.mode !== 'live' || !T.talk) return;
    try {
      const r = await api().call('talk_beat', { id: T.talk.id });
      if (T.mode !== 'live') return;
      if (r.ended) return stop(r.ended === 'limit' ? 'The talk reached its time limit and ended.' : r.ended === 'replaced' ? 'You started talking from another tab or device, so this one stopped.'
        : r.ended === 'off' ? 'Talking to the team was switched off.' : 'The talk ended.', true);
      T.ears = r.ears || []; T.desks = r.desks || []; T.leftS = typeof r.left_s === 'number' ? r.left_s : null;
      drawBox();
    } catch (e) { if (e && e.status === 403) stop(e.message, true); /* offline for a moment: the next beat tries again */ }
  }
  function teardown() {
    clearInterval(T.beatT); clearInterval(T.drawT); T.beatT = T.drawT = null;
    if (T.node) { try { T.node.port.onmessage = null; T.node.disconnect(); } catch (e) { /* gone */ } }
    if (T.stream) for (const t of T.stream.getTracks()) { try { t.stop(); } catch (e) { /* gone */ } }   // the browser's microphone light goes off
    if (T.ctx) T.ctx.close().catch(() => {});
    const chan = T.chan;
    if (chan) setTimeout(() => chan.close(), 400);                // let the "ended" piece leave first
    T.node = T.stream = T.ctx = T.chan = T.keys = null; T.level = 0;
  }
  function stop(note = '', serverKnows = false) {
    if (T.mode !== 'live') return;
    const t = T.talk;
    if (t && T.chan && T.keys) {                                  // tell the listeners at once (the server tells them too)
      const n = ++T.n, chan = T.chan, key = T.keys.privateKey;
      T.chain.then(async () => { const sig = new Uint8Array(await crypto.subtle.sign(SIGN, key, signed(t.id, n, 'e', null))); chan.send({ i: t.id, n, k: 'e', s: b64(sig) }); }).catch(() => {});
    }
    report('stopped', { sent: T.sent, dropped: T.dropped, s: T.startedAt ? Math.round((Date.now() - T.startedAt) / 1000) : 0, why: note ? String(note).slice(0, 60) : 'button' });
    T.mode = 'open'; T.talk = null; T.error = ''; T.note = note || 'Stopped. The team no longer hears you.';
    teardown();
    if (!serverKnows) api().call('talk_stop', {}).catch(() => {});
    drawBox();
  }
  function setMuted(m) { T.muted = !!m; T.quietAt = 0; drawBox(); }

  let box = null;
  function drawBox() {
    const ob = document.getElementById('talkOpen');   // the button in Team & quality follows at once
    if (ob) { const lv = T.mode === 'live'; if (ob.classList.contains('live') !== lv) { ob.classList.toggle('live', lv); ob.lastChild.textContent = lv ? 'You are live' : 'Talk to team'; } }
    if (T.mode === 'off') { if (box) { box.remove(); box = null; } return; }
    if (!box) { box = el('div', { id: 'talkBox', class: 'talk-box', role: 'dialog', 'aria-label': 'Talk to the team' }); document.body.append(box); }
    const live = T.mode === 'live';
    box.className = `talk-box${live ? ' live' : ''}${live && T.muted ? ' muted' : ''}`;
    const sig = JSON.stringify([T.mode, T.muted, T.note, T.error, T.ears, T.desks, T.leftS != null && T.leftS < 120]);
    if (box.dataset.sig !== sig) {
      box.dataset.sig = sig;
      const kids = [];
      if (live) {
        const hear = T.ears.filter((x) => x.playing).map((x) => x.name), tap = T.ears.filter((x) => !x.playing).map((x) => x.name);
        kids.push(
          el('div', { class: 'talk-top' }, el('span', { class: 'talk-dot' }), el('b', null, T.muted ? 'Muted' : 'You are live'), el('span', { class: 'talk-time', id: 'talkTime' }, '0:00')),
          el('div', { class: 'talk-meter', 'aria-hidden': 'true' }, el('i', { id: 'talkLevel' })),
          el('div', { class: 'talk-who', id: 'talkWho' },
            hear.length ? el('div', { class: 'ok' }, el('b', null, 'Hears you: '), names(hear)) : el('div', { class: 'wait' }, T.ears.length || T.desks.length ? 'Nobody hears you yet.' : 'Nobody has the desk open right now.'),
            tap.length ? el('div', { class: 'wait' }, el('b', null, 'Has to click on the desk first: '), names(tap)) : null,
            T.desks.length ? el('div', { class: 'wait' }, el('b', null, 'Desk open, not connected yet: '), names(T.desks)) : null,
            T.leftS != null && T.leftS < 120 ? el('div', { class: 'wait' }, `Ends by itself in ${clock(T.leftS * 1000)}.`) : null),
          el('div', { class: 'talk-btns' },
            el('button', { class: 'btn sm', id: 'talkMute', onclick: () => setMuted(!T.muted) }, icon(T.muted ? 'mic' : 'micOff'), T.muted ? 'Unmute' : 'Mute'),
            el('button', { class: 'btn sm danger', id: 'talkStop', onclick: () => stop() }, 'Stop')));
      } else {
        const busy = T.mode === 'starting';
        kids.push(
          el('div', { class: 'talk-top' }, icon('mic'), el('b', null, 'Talk to the team')),
          el('p', { class: 'talk-hint' }, 'Everyone who has the desk open hears you live through their speakers. Nothing is recorded.'),
          T.error ? el('p', { class: 'talk-err', role: 'alert' }, T.error) : T.note ? el('p', { class: 'talk-note', role: 'status' }, T.note) : null,
          el('div', { class: 'talk-btns' },
            el('button', { class: 'btn sm primary', id: 'talkStart', disabled: busy, onclick: start }, icon('mic'), busy ? 'Starting…' : 'Start talking'),
            el('button', { class: 'btn sm', id: 'talkClose', disabled: busy, onclick: () => { T.mode = 'off'; drawBox(); } }, 'Close')));
      }
      box.replaceChildren(...kids.filter(Boolean));
    }
    if (live) {
      const t = box.querySelector('#talkTime'), lv = box.querySelector('#talkLevel');
      if (t) t.textContent = clock(Date.now() - T.startedAt);
      if (lv) lv.style.width = `${T.muted ? 0 : Math.min(100, Math.round(Math.sqrt(T.level) * 140))}%`;
    }
  }
  function open() {
    if (!can) return;
    if (T.mode === 'off') { T.mode = 'open'; T.note = ''; T.error = ''; }
    drawBox();
  }

  // ================================================================= a listening page
  let bar = null;
  function drawBar() {
    if (!L.talk) { if (bar) { bar.remove(); bar = null; } return; }
    if (!bar) { bar = el('div', { id: 'talkBar', class: 'talk-bar', role: 'status', 'aria-live': 'polite' }); document.body.append(bar); }
    const who = L.talk.by || 'The owner';
    const state = L.ended ? 'ended' : !L.held ? 'other' : !L.playing ? 'tap' : L.mutedNow ? 'quiet' : 'on';
    if (bar.dataset.state !== state) {
      bar.dataset.state = state;
      bar.className = `talk-bar ${state}`;
      const text = state === 'ended' ? `${who} finished speaking.` : state === 'tap' ? `${who} is speaking to the team: click anywhere to hear` : state === 'other' ? `${who} is speaking to the team (the sound plays in your other desk tab)`
        : state === 'quiet' ? `${who} is live with the team (microphone muted)` : `${who} is speaking to the team`;
      bar.replaceChildren(icon('sound'), el('span', { class: 'talk-bar-t' }, text), el('span', { class: 'talk-eq', 'aria-hidden': 'true' }, el('i'), el('i'), el('i')));
    }
    bar.style.setProperty('--talk-level', String(Math.min(1, Math.sqrt(L.level) * 1.6)));
  }
  function hear() {
    if (!L.talk || L.ended) return;
    const playing = L.held && L.playing;
    L.saidPlaying = playing;
    api().call('talk_hear', { id: L.talk.id, playing }).catch(() => {});
  }
  // The browser lets a page make sound only after the person has clicked or typed in it once. Staff click the desk all
  // the time, so this is nearly always already so; when it is not, the bar asks and the first click starts the sound.
  function wake() {
    if (!L.ctx || !L.talk) return;
    const was = L.playing;
    const done = () => { L.playing = !!L.ctx && L.ctx.state === 'running'; if (L.playing !== was) { if (L.playing && L.held) chime(); drawBar(); if (L.saidPlaying !== (L.held && L.playing)) hear(); } };
    if (L.ctx.state === 'running') done(); else L.ctx.resume().then(done, done);
  }
  function chime() {            // two soft notes: "someone is about to speak"
    try {
      const t0 = L.ctx.currentTime + 0.02;
      [[660, 0], [880, 0.16]].forEach(([hz, at]) => {
        const o = L.ctx.createOscillator(), g = L.ctx.createGain();
        o.frequency.value = hz; g.gain.setValueAtTime(0.0001, t0 + at); g.gain.exponentialRampToValueAtTime(0.18, t0 + at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.15);
        o.connect(g); g.connect(L.ctx.destination); o.start(t0 + at); o.stop(t0 + at + 0.17);
      });
    } catch (e) { /* no chime, the voice still plays */ }
  }
  async function take(m) {      // one piece from the channel: check who signed it, then play it
    const t = L.talk;
    if (!t || L.ended || !m || m.i !== t.id || !Number.isSafeInteger(m.n) || m.n <= L.last || typeof m.s !== 'string' || !/^[ame]$/.test(m.k || '')) return;
    let bytes = null;
    try {
      if (m.k === 'a') { if (typeof m.a !== 'string' || m.a.length > 16000) return; bytes = unb64(m.a); }
      const ok = await crypto.subtle.verify(SIGN, L.key, unb64(m.s), signed(t.id, m.n, m.k, bytes));
      if (!ok) { L.bad++; return; }
    } catch (e) { L.bad++; return; }
    if (L.talk !== t || m.n <= L.last) return;
    L.last = m.n; L.lastAt = Date.now(); L.got++;
    if (m.k === 'e') return finish();
    const quiet = m.k === 'm';
    if (quiet !== L.mutedNow) { L.mutedNow = quiet; drawBar(); }
    if (quiet || !L.held || !L.ctx) { L.level = 0; return; }
    if (L.ctx.state !== 'running') { if (L.playing) { L.playing = false; drawBar(); hear(); } return; }
    if (!L.playing) wake();
    const f = unpack(bytes);
    let sum = 0;
    for (let i = 0; i < f.length; i++) sum += f[i] * f[i];
    L.level = Math.sqrt(sum / f.length);
    const now = L.ctx.currentTime;
    if (L.nextT < now + 0.03) L.nextT = now + LEAD_S;             // first piece, or the line stalled: start a little ahead again
    if (L.nextT > now + MAX_AHEAD_S) return;                      // far behind (the tab slept): skip instead of playing late
    const buf = L.ctx.createBuffer(1, f.length, RATE);
    buf.getChannelData(0).set(f);
    const src = L.ctx.createBufferSource();
    src.buffer = buf; src.connect(L.gain); src.start(L.nextT);
    L.nextT += f.length / RATE;
  }
  async function listen(talk, rt) {
    if (L.talk && L.talk.id === talk.id && !L.ended) return;
    quit();
    const mine = { talk };
    L.talk = talk; L.ended = false; L.last = 0; L.got = 0; L.bad = 0; L.nextT = 0; L.level = 0; L.playing = false; L.held = false; L.saidPlaying = null; L.mutedNow = false; L.lastAt = Date.now();
    try {
      L.key = await crypto.subtle.importKey('raw', unb64(talk.pub), ALG, false, ['verify']);
    } catch (e) { report('bad key', {}); L.talk = null; return; }
    if (L.talk !== mine.talk) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    try { L.ctx = new AC({ sampleRate: RATE, latencyHint: 'interactive' }); } catch (e) { L.ctx = new AC(); }   // at 16 kHz the pieces join without a seam
    L.gain = L.ctx.createGain(); L.an = L.ctx.createAnalyser(); L.an.fftSize = 2048;
    L.gain.connect(L.an); L.an.connect(L.ctx.destination);
    L.ctx.onstatechange = () => wake();
    L.chain = Promise.resolve();
    L.chan = openChannel(rt, talk.topic, (m) => { L.chain = L.chain.then(() => take(m)).catch(() => {}); }, null);
    // two desk tabs on one computer: only one of them plays (the other takes over when it closes)
    const got = () => { if (L.talk !== mine.talk) return null; L.held = true; wake(); drawBar(); hear(); return new Promise((res) => { L.release = res; }); };
    if (navigator.locks && navigator.locks.request) navigator.locks.request('desk-talk-sound', got).catch(() => {}); else got();
    wake();
    L.hearT = setInterval(hear, HEAR_MS);
    L.drawT = setInterval(drawBar, 200);
    // no piece for a while: ask the server whether the talk is still on (the owner's page may have lost its connection)
    L.watchT = setInterval(() => { if (L.talk && !L.ended && Date.now() - L.lastAt > SILENT_MS) { L.lastAt = Date.now(); ask(); } }, 2000);
    drawBar(); hear();
    report('listening', { id: talk.id, state: L.ctx.state });
  }
  function quit() {
    clearInterval(L.hearT); clearInterval(L.watchT); clearInterval(L.drawT); L.hearT = L.watchT = L.drawT = null;
    if (L.chan) L.chan.close();
    if (L.ctx) { L.ctx.onstatechange = null; const c = L.ctx; setTimeout(() => c.close().catch(() => {}), 600); }   // let the last piece play out
    if (L.release) L.release();
    L.chan = L.ctx = L.gain = L.an = L.key = L.release = null; L.talk = null; L.held = false; L.playing = false;
    drawBar();
  }
  function finish() {
    if (!L.talk || L.ended) return;
    L.ended = true; drawBar();
    const t = L.talk;
    report('heard', { id: t.id, got: L.got, bad: L.bad, playing: L.playing && L.held });
    setTimeout(() => { if (L.talk === t) quit(); }, 2500);
  }
  for (const ev of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(ev, () => { if (L.talk && !L.playing) wake(); }, { capture: true, passive: true });

  // ---------------------------------------------------------------- what the server says
  async function ask() {
    if (asking || !me) return;
    asking = true;
    try {
      const r = await api().call('talk_now', {});
      can = !!r.can;
      const t = r.talk;
      seenId = t ? t.id : 0;
      if (!t || !r.rt) { if (L.talk && !L.ended) finish(); }
      else if (t.by_id === me.id) { if (L.talk) quit(); }           // my own talk (this tab or another one of mine): no echo
      else listen(t, r.rt);
    } catch (e) { /* no answer: the watch asks again in a few seconds */ } finally { asking = false; }
  }
  // every boot / list answer passes here (js/app.js): {talk: id of the live talk or 0}, boot also me and talk_can
  function answer(op, d) {
    if (!d) return;
    if (op === 'boot') { if (d.me) me = d.me; can = d.talk_can === true; }
    if (typeof d.talk !== 'number' || !me) return;
    if (d.talk && d.talk !== seenId && !(T.talk && T.talk.id === d.talk)) ask();
    else if (!d.talk && L.talk && !L.ended) ask();
  }
  // the push says at once that a talk started or ended (also in a tab that is in the background)
  function pushed(p) {
    if (!me || !p || typeof p.id !== 'number') return;
    if (p.on) { if (p.id !== seenId && !(T.talk && T.talk.id === p.id)) ask(); }
    else if (L.talk && L.talk.id === p.id) finish();
  }
  if (window.DeskPush && window.DeskPush.onTalk) window.DeskPush.onTalk(pushed);
  window.addEventListener('pagehide', () => { if (T.mode === 'live') stop(); });
  // leaving the page while live would cut the talk: the browser asks first
  window.addEventListener('beforeunload', (e) => { if (T.mode === 'live') { e.preventDefault(); e.returnValue = ''; } });

  // loudest pitch playing right now (for the automatic test and for "is sound really coming out")
  function pitch() {
    if (!L.an || !L.ctx) return 0;
    const a = new Float32Array(L.an.frequencyBinCount);
    L.an.getFloatFrequencyData(a);
    let best = 0;
    for (let i = 1; i < a.length; i++) if (a[i] > a[best]) best = i;
    return a[best] > -80 ? Math.round(best * L.ctx.sampleRate / L.an.fftSize) : 0;
  }
  window.DeskTalk = {
    answer, open, can: () => can, live: () => T.mode === 'live',
    state: () => ({ can, speaker: { mode: T.mode, id: T.talk && T.talk.id, sent: T.sent, dropped: T.dropped, muted: T.muted, ears: T.ears, desks: T.desks, level: T.level },
      listener: { id: L.talk && L.talk.id, got: L.got, bad: L.bad, playing: L.held && L.playing, held: L.held, ended: L.ended, level: L.level, pitch: pitch(), ctx: L.ctx && L.ctx.state } }),
  };
})();
