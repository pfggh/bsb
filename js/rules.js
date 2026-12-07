/* Teshrij Desk — AI rules (admins only).
 *
 * One screen that says, in plain English, what every automatic agent does: when it acts, when it stays silent, the exact
 * texts it sends, its limits, whether it is live / on a dry run / off right now, and what it did today.
 * Everything comes from the server (op ai_rules, refused for anyone who is not an admin): the rule list is generated from
 * the code, the switches / limits / counts are read from the live tables on each load. This file only draws it.
 * Read-only: nothing here changes a rule. No customer data is shown, only counts. Times are Beirut time.
 */
(function () {
  'use strict';
  let U = null;            // helpers handed over by app.js
  let root = null, timer = null;
  const st = { data: null, error: '', loading: false, q: '', agent: '', open: new Set(), sig: '' };
  const h = (...a) => U.h(...a);
  const TZ = 'Asia/Beirut';
  const fTime = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hourCycle: 'h12' });
  const fDate = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const arr = (v) => (Array.isArray(v) ? v : []);
  const num = (v) => (Number(v) || 0).toLocaleString('en-US');
  const usd = (v) => { const x = Number(v) || 0; return x && x < 0.01 ? '< $0.01' : `$${x.toFixed(2)}`; };
  const STATE = {
    live: { text: 'Live', cls: 'live', tip: 'Switched on: it really acts.' },
    dry_run: { text: 'Dry run', cls: 'dry', tip: 'It decides and writes down what it would do, but sends nothing.' },
    off: { text: 'Off', cls: 'off', tip: 'Switched off.' },
    unknown: { text: 'Not set', cls: 'off', tip: 'This switch has no value in the live settings (not installed yet, or it could not be read).' },
  };
  const PATH_RE = /\{((?:followup|leadcatch|autoreply|gptsupport|desk|ai)\.[a-z_]+\.[a-z0-9_]+)\}/g;

  // ---------------------------------------------------------------- live values

  const live = () => obj(st.data && st.data.live);
  const hasCfg = (path) => Object.prototype.hasOwnProperty.call(obj(live().config), path);
  const cfg = (path) => obj(live().config)[path];
  const tableOf = (path) => String(path).split('.').slice(0, 2).join('.');
  const unreadable = (path) => arr(live().unread).includes(tableOf(path));
  function clock(min) {
    const m = Number(min);
    if (!Number.isFinite(m)) return String(min);
    const hh = Math.floor(m / 60) % 24, mm = m % 60;
    return `${hh % 12 || 12}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'am' : 'pm'}`;
  }
  function show(v, unit) {
    if (v === null || v === undefined || v === '') return 'not set';
    if (typeof v === 'boolean') return v ? 'on' : 'off';
    if (Array.isArray(v)) return v.length ? v.join(', ') : 'none';
    if (typeof v === 'object') return JSON.stringify(v);
    if (unit === 'clock') return clock(v);
    return unit ? `${v} ${unit}` : String(v);
  }
  const liveText = (path, unit) => (unreadable(path) ? 'could not be read' : show(cfg(path), unit));
  // "{followup.config.x}" inside a sentence -> the current value
  const fill = (s) => String(s == null ? '' : s).replace(PATH_RE, (_m, p) => liveText(p));
  function stateOf(sw) {
    if (!sw || !sw.config || unreadable(sw.config) || !hasCfg(sw.config)) return 'unknown';
    const raw = cfg(sw.config);
    if (raw === null || raw === undefined) return 'unknown';
    return obj(sw.states)[String(raw)] || 'unknown';
  }
  // the first switch is the agent's main one; an agent without a switch always runs
  const mainState = (a) => (arr(a.switches).length ? stateOf(a.switches[0]) : 'live');
  const activity = (a) => obj(obj(live().activity)[a.id]);
  function costOf(a) {
    const by = obj(obj(live().cost).by_purpose);
    let u = 0, calls = 0; const models = new Set();
    for (const p of arr(a.ai_purposes)) {
      const x = by[p];
      if (!x) continue;
      u += Number(x.usd) || 0; calls += Number(x.calls) || 0;
      String(x.models || '').split(',').map((s) => s.trim()).filter(Boolean).forEach((m) => models.add(m));
    }
    return { usd: u, calls, models: [...models] };
  }
  const sentToday = (a) => arr(activity(a).rows).filter((r) => r[2] === 'sent').reduce((s, r) => s + (Number(r[1]) || 0), 0);

  // The reply texts that live in tables (not in code) are shown as rules of their agent, read on every load.
  function liveRules(a) {
    const t = obj(live().texts);
    if (a.id === 'auto_reply' && Array.isArray(t.auto_reply_rules)) {
      return t.auto_reply_rules.map((r) => ({
        agent: a.id, key: `reply:${r.key}`, group: 'Reply texts (live from the rules table)', live: true, off: r.enabled === false,
        title: r.customer_message ? `“${r.customer_message}”` : String(r.key),
        plain_english: `Instant reply for this landing-page message${r.page ? ` (page: ${r.page})` : ''}.${r.enabled === false ? ' Switched off.' : ''}`,
        fires_when: '', stays_silent_when: '', message_texts: [String(r.reply || '')], limits: {}, switch: '', source_file: 'table autoreply.rules',
      }));
    }
    if (a.id === 'lead_catcher' && Array.isArray(t.price_lists)) {
      const prods = arr(cfg('leadcatch.config.products')).map(String);
      return t.price_lists.map((r) => {
        const used = prods.includes(String(r.title));
        return {
          agent: a.id, key: `price_list:${r.title}`, group: 'Price lists (live from the desk quick replies)', live: true, off: !used,
          title: `Price list “${r.title}”`,
          plain_english: used ? 'Lead Catcher sends this text word for word, then one closing question. Edit it under Account → Quick replies.'
            : 'A desk quick reply with prices. Lead Catcher does not send it (the product is not on its list).',
          fires_when: '', stays_silent_when: '', message_texts: [String(r.body || '')], limits: {}, switch: '', source_file: 'table desk.quick_replies',
        };
      });
    }
    return [];
  }
  const rulesOf = (a) => [...arr(a.rules), ...liveRules(a)];
  const agents = () => arr(obj(st.data && st.data.manifest).agents);

  // ---------------------------------------------------------------- search

  const words = () => st.q.toLowerCase().split(/\s+/).filter(Boolean);
  function hay(a, r) {
    return [a.name, r.key, r.group, r.title, r.plain_english, r.fires_when, r.stays_silent_when, ...arr(r.message_texts),
      ...Object.entries(obj(r.limits)).map(([k, v]) => `${k} ${typeof v === 'string' ? v : ''}`),
      ...arr(r.owner_decisions).map((d) => d.text)].map(fill).join(' \n ').toLowerCase();
  }
  function matches(a, r) {
    const w = words();
    if (!w.length) return true;
    const t = hay(a, r);
    return w.every((x) => t.includes(x));
  }
  const ruleId = (a, r) => `${a.id}.${r.key}`;

  // ---------------------------------------------------------------- pieces

  const pill = (state, label) => {
    const d = STATE[state] || STATE.unknown;
    return h('span', { class: `ar-state ${d.cls}`, title: d.tip }, label ? h('span', { class: 'ar-state-l' }, label) : null, d.text);
  };
  function limitRows(limits) {
    const list = Object.entries(obj(limits));
    if (!list.length) return null;
    return h('dl', { class: 'ar-limits' }, list.map(([label, v]) => {
      const ref = v && typeof v === 'object' && v.config ? v : null;
      // a setting that is not in the live table yet (a rule built but not switched in): its starting value, marked
      const waiting = ref && !unreadable(ref.config) && !hasCfg(ref.config) && ref.default !== undefined;
      return h('div', { class: 'ar-limit' }, h('dt', null, label),
        waiting ? h('dd', { class: 'later', title: `${ref.config} is not in the live settings yet. This is the value it starts with.` }, show(ref.default, ref.unit), ' ', h('span', { class: 'ar-now later' }, 'not live yet'))
          : ref ? h('dd', { class: 'now', title: `Current value of ${ref.config}, read just now` }, liveText(ref.config, ref.unit), ' ', h('span', { class: 'ar-now' }, 'now'))
          : h('dd', null, fill(typeof v === 'string' ? v : show(v))));
    }));
  }
  const decisions = (list) => (arr(list).length ? h('ul', { class: 'ar-dec' }, arr(list).map((d) => h('li', null,
    d.date ? h('time', null, dateText(d.date)) : null, h('span', null, d.text)))) : null);
  function dateText(d) {
    const t = Date.parse(`${d}T12:00:00Z`);
    return Number.isFinite(t) ? fDate.format(new Date(t)) : String(d);
  }
  const part = (label, text, cls) => (text ? h('div', { class: `ar-part${cls ? ' ' + cls : ''}` }, h('span', { class: 'ar-part-l' }, label), h('p', null, fill(text))) : null);
  function copyKey(e, id) {
    e.preventDefault(); e.stopPropagation();
    const done = () => U.toast(`Copied ${id}`);
    try { navigator.clipboard.writeText(id).then(done, () => U.toast(id)); } catch { U.toast(id); }
  }
  function ruleItem(a, r, forceOpen) {
    const id = ruleId(a, r);
    const n = Number(obj(activity(a).by_key)[r.key]) || 0;
    // the switch is one config path, or a sentence that names one or more: each named setting is shown with its value now
    const swPaths = [...new Set(String(r.switch || '').match(/\b(?:followup|leadcatch|autoreply|gptsupport|desk|ai)\.(?:config|captain_config)\.[a-z][a-z0-9_]*/g) || [])];
    const swNow = (p) => (unreadable(p) ? 'could not be read' : hasCfg(p) ? show(cfg(p)) : 'not in the live settings yet');
    const el = h('details', { class: `ar-rule${r.off ? ' is-off' : ''}`, dataset: { rule: id } },
      h('summary', null,
        h('span', { class: 'ar-rule-t' }, r.title || r.key),
        h('span', { class: 'ar-rule-tags' },
          n ? h('span', { class: 'ar-count', title: `${num(n)} today` }, `${num(n)} today`) : null,
          r.off ? h('span', { class: 'ar-tag' }, 'not used') : null,
          r.from === 'v7' ? h('span', { class: 'ar-tag new', title: 'Added by the v7 update. It acts only once its switch is on.' }, 'v7') : null,
          h('button', { class: 'ar-key', type: 'button', title: `Rule key: ${id}. Click to copy it.`, 'aria-label': `Copy rule key ${id}`, onclick: (e) => copyKey(e, id) }, r.key)),
        r.plain_english ? h('span', { class: 'ar-rule-p' }, fill(r.plain_english)) : null),
      h('div', { class: 'ar-rule-b' },
        part('Fires when', r.fires_when),
        part('Stays silent when', r.stays_silent_when),
        arr(r.message_texts).length ? h('div', { class: 'ar-part' }, h('span', { class: 'ar-part-l' }, arr(r.message_texts).length > 1 ? 'Exact texts' : 'Exact text'),
          arr(r.message_texts).map((t) => h('blockquote', { class: 'ar-msg', dir: 'auto' }, fill(t)))) : (r.live ? null : h('div', { class: 'ar-part' }, h('span', { class: 'ar-part-l' }, 'Exact text'), h('p', { class: 'muted' }, 'No text of its own.'))),
        Object.keys(obj(r.limits)).length ? h('div', { class: 'ar-part' }, h('span', { class: 'ar-part-l' }, 'Limits'), limitRows(r.limits)) : null,
        r.switch ? h('div', { class: 'ar-part' }, h('span', { class: 'ar-part-l' }, 'Switch'),
          swPaths.length === 1 && swPaths[0] === r.switch ? null : h('p', null, r.switch),
          swPaths.map((p) => h('p', null, h('code', null, p), ' is ', h('b', null, swNow(p)), hasCfg(p) ? ' right now' : ''))) : null,
        arr(r.owner_decisions).length ? h('div', { class: 'ar-part' }, h('span', { class: 'ar-part-l' }, 'Owner decisions'), decisions(r.owner_decisions)) : null,
        r.source_file ? h('p', { class: 'ar-src' }, `Source: ${r.source_file}`) : null));
    el.open = forceOpen || st.open.has(id);
    el.addEventListener('toggle', () => { if (el.open) st.open.add(id); else st.open.delete(id); });
    return el;
  }
  function activityBox(a) {
    const act = activity(a), c = costOf(a);
    const rows = arr(act.rows).filter((r) => (Number(r[1]) || 0) > 0 || r[2] === 'sent');
    return h('div', { class: 'ar-box' }, h('h4', null, 'Today'),
      act.error ? h('p', { class: 'muted' }, 'Today’s numbers could not be read.') : null,
      rows.length ? h('ul', { class: 'ar-act' }, rows.map(([label, n, tone]) => h('li', { class: tone === 'alert' && n > 0 ? 'alert' : tone === 'sent' ? 'sent' : '' },
        h('span', null, label), h('b', null, num(n))))) : (act.error ? null : h('p', { class: 'muted' }, 'Nothing yet today.')),
      arr(a.ai_purposes).length ? h('p', { class: 'ar-cost' }, h('span', null, 'AI cost today'), h('b', null, usd(c.usd)),
        h('span', { class: 'muted' }, `${num(c.calls)} call${c.calls === 1 ? '' : 's'}${c.models.length ? ' · ' + c.models.join(', ') : ''}`))
        : h('p', { class: 'ar-cost' }, h('span', null, 'AI cost today'), h('b', null, '$0.00'), h('span', { class: 'muted' }, 'no AI: fixed rules only')));
  }
  function agentCard(a, list, searching) {
    // rules in the order of the file, under their group headings
    const groups = [];
    for (const r of list) {
      const g = r.group || 'Rules';
      let e = groups.find((x) => x.name === g);
      if (!e) groups.push(e = { name: g, rules: [] });
      e.rules.push(r);
    }
    const total = rulesOf(a).length;
    const sw = arr(a.switches);
    return h('section', { class: 'ar-agent', dataset: { agent: a.id }, 'aria-label': a.name },
      h('header', { class: 'ar-agent-h' },
        h('h3', null, a.name),
        h('div', { class: 'ar-states' }, sw.length ? sw.map((s, i) => pill(stateOf(s), sw.length > 1 || i ? s.label : ''))
          : h('span', { class: 'ar-state live', title: 'This agent has no switch: it always runs.' }, 'Always on'))),
      searching ? null : h('p', { class: 'ar-sum' }, fill(a.summary)),
      searching ? null : h('div', { class: 'ar-grid' },
        h('div', { class: 'ar-box' }, h('h4', null, 'How it behaves'),
          part('Acts when', a.fires_when), part('Stays silent when', a.stays_silent_when), part('AI', a.ai)),
        activityBox(a),
        Object.keys(obj(a.limits)).length ? h('div', { class: 'ar-box' }, h('h4', null, 'Limits right now'), limitRows(a.limits)) : null,
        arr(a.owner_decisions).length ? h('div', { class: 'ar-box' }, h('h4', null, 'Owner decisions'), decisions(a.owner_decisions)) : null),
      h('div', { class: 'ar-rules' },
        h('h4', { class: 'ar-rules-h' }, searching ? `${list.length} of ${total} rules match` : `${total} rule${total === 1 ? '' : 's'}`,
          searching ? null : h('button', { class: 'link', type: 'button', onclick: () => toggleAll(a, list) }, list.every((r) => st.open.has(ruleId(a, r))) ? 'Close all' : 'Open all')),
        groups.map((g) => h('div', { class: 'ar-group' }, groups.length > 1 || g.name !== 'Rules' ? h('h5', null, g.name) : null,
          g.rules.map((r) => ruleItem(a, r, searching && list.length <= 8))))));
  }
  function toggleAll(a, list) {
    const all = list.every((r) => st.open.has(ruleId(a, r)));
    for (const r of list) { if (all) st.open.delete(ruleId(a, r)); else st.open.add(ruleId(a, r)); }
    draw();
  }
  function tile(label, value, sub) {
    return h('div', { class: 'md-tile' }, h('span', { class: 'md-tile-l' }, label), h('b', { class: 'md-tile-v' }, value), sub ? h('span', { class: 'md-tile-s' }, sub) : null);
  }
  function summaryTiles() {
    const list = agents(), c = obj(live().cost);
    const sent = list.reduce((s, a) => s + sentToday(a), 0);
    const withSwitch = list.filter((a) => arr(a.switches).length);
    const notLive = withSwitch.filter((a) => mainState(a) !== 'live');
    const cap = Number(cfg('ai.config.daily_cap_usd')) || 0;
    const rules = list.reduce((s, a) => s + rulesOf(a).length, 0);
    return h('div', { class: 'md-tiles ar-tiles' },
      tile('Sent automatically today', num(sent), 'messages to customers, all agents'),
      tile('AI cost today', c.error ? '–' : usd(c.total_usd), c.error ? 'could not be read' : `${num(c.calls)} calls · ${cap > 0 ? `daily limit ${usd(cap)}` : 'no daily limit set here'}`),
      tile('Agents live', `${list.length - notLive.length} of ${list.length}`, notLive.length ? `not live: ${notLive.map((a) => a.name).join(', ')}` : 'every switch is on'),
      tile('Rules listed', num(rules), 'each with a key you can quote'));
  }
  // the owner's own decisions that span agents (newest first): approved, declined, on hold
  const DEC = { approved: ['Approved', 'live'], declined: ['Declined', 'off'], on_hold: ['On hold', 'dry'] };
  function ownerBox() {
    const all = arr(obj(st.data && st.data.manifest).decisions).filter((d) => !st.agent || !arr(d.agents).length || arr(d.agents).includes(st.agent));
    if (!all.length) return null;
    const names = Object.fromEntries(agents().map((a) => [a.id, a.name]));
    const el = h('details', { class: 'ar-owner', dataset: { rule: 'owner' } },
      h('summary', null, h('span', { class: 'ar-rule-t' }, 'Owner decisions'),
        h('span', { class: 'ar-rule-p' }, `${all.length} decision${all.length === 1 ? '' : 's'} from ${dateText(all[all.length - 1].date)}${all[0].date !== all[all.length - 1].date ? ' to ' + dateText(all[0].date) : ''}. Approved items act only once the update is deployed and their switch is on.`)),
      h('ul', { class: 'ar-owner-l' }, all.map((d) => h('li', null,
        h('span', { class: `ar-state ${(DEC[d.status] || DEC.approved)[1]}` }, (DEC[d.status] || DEC.approved)[0]),
        h('div', null, h('b', null, d.title), h('p', null, d.text),
          h('span', { class: 'ar-src' }, [dateText(d.date), ...arr(d.agents).map((id) => names[id] || id)].join(' · ')))))));
    el.open = st.open.has('owner');
    el.addEventListener('toggle', () => { if (el.open) st.open.add('owner'); else st.open.delete('owner'); });
    return el;
  }
  function chips() {
    const list = agents();
    const chip = (id, name, state) => h('button', { class: `ar-chip${st.agent === id ? ' on' : ''}`, type: 'button', 'aria-pressed': String(st.agent === id),
      onclick: () => { st.agent = id; draw(); const b = root && root.querySelector('.md-body'); if (b) b.scrollTop = 0; } },
      state ? h('span', { class: `ar-dot ${(STATE[state] || STATE.unknown).cls}`, 'aria-hidden': 'true' }) : null, name);
    return h('div', { class: 'ar-chips', role: 'toolbar', 'aria-label': 'Show one agent' }, chip('', 'All agents'), list.map((a) => chip(a.id, a.name, mainState(a))));
  }

  // ---------------------------------------------------------------- screen

  function body() {
    const d = st.data;
    if (!d) {
      return h('div', { class: 'md-wrap' }, h('div', { class: 'md-none center' },
        st.error ? [h('b', null, 'The AI rules could not be loaded.'), h('div', null, st.error), h('button', { class: 'btn', onclick: load }, 'Try again')] : 'Loading…'));
    }
    const searching = words().length > 0;
    const shown = agents().filter((a) => !st.agent || a.id === st.agent).map((a) => ({ a, list: rulesOf(a).filter((r) => matches(a, r)) }))
      .filter((x) => !searching || x.list.length);
    const unread = arr(live().unread);
    return h('div', { class: 'md-wrap' },
      st.error ? h('p', { class: 'md-none' }, `Could not refresh (${st.error}). Showing what was loaded before.`) : null,
      unread.length ? h('p', { class: 'md-none ar-warn' }, `Some live settings could not be read just now (${unread.join(', ')}). Their values show as “could not be read”.`) : null,
      searching ? null : summaryTiles(),
      searching ? null : ownerBox(),
      h('div', { class: 'ar-list' }, shown.length ? shown.map((x) => agentCard(x.a, x.list, searching))
        : h('p', { class: 'md-none' }, searching ? `No rule matches “${st.q}”. Try one word, a rule key (for example W1) or part of a message.` : 'No rules to show.')),
      h('p', { class: 'ar-foot' }, `Rules generated from the code (manifest ${obj(d.manifest).version || '?'}). Switches, limits and today's numbers read from the live tables${live().now ? ' at ' + fTime.format(new Date(live().now)) : ''}. Viewing only: nothing on this page changes a rule.`));
  }
  function draw() {
    if (!root) return;
    const old = root.querySelector('.md-body');
    const top = old ? old.scrollTop : 0;
    if (!root.querySelector('.ar-head')) {
      // the header (with the search box) is built once, so typing never loses its place
      const input = h('input', { id: 'arSearch', type: 'search', placeholder: 'Search rules, keys or message text', autocomplete: 'off', 'aria-label': 'Search the rules',
        oninput: (e) => { st.q = e.target.value.trim(); draw(); const b = root.querySelector('.md-body'); if (b) b.scrollTop = 0; } });
      root.append(h('header', { class: 'md-head ar-head' },
        h('div', { class: 'ar-head-1' },
          h('button', { class: 'btn sm', onclick: close }, U.icon('back', 'sm'), 'Back to chats', h('kbd', null, 'Esc')),
          h('div', { class: 'md-title' }, h('h2', null, 'AI rules'), h('span', { class: 'muted' }, 'What every automatic agent does · admins only · viewing only')),
          h('button', { class: 'icon-btn', title: 'Refresh the live values', 'aria-label': 'Refresh', onclick: () => load(true) }, U.icon('refresh'))),
        h('div', { class: 'ar-tools' }, h('label', { class: 'search' }, h('span', { class: 'search-ic', 'aria-hidden': 'true' }, U.icon('search', 'sm')), input),
          h('div', { class: 'ar-chips-slot' }))),
        h('div', { class: 'md-body' }));
    }
    root.querySelector('.ar-chips-slot').replaceChildren(st.data ? chips() : '');
    const b = root.querySelector('.md-body');
    b.replaceChildren(body());
    root.classList.toggle('busy', st.loading);
    b.scrollTop = top;
  }
  async function load(fresh) {
    if (st.loading) return;
    st.loading = true;
    if (root) root.classList.add('busy');
    try {
      const d = await U.api.call('ai_rules', fresh === true ? { fresh: true } : {});
      const sig = JSON.stringify(d);
      st.error = '';
      st.loading = false;
      if (sig === st.sig) { if (root) root.classList.remove('busy'); return; }   // same answer: leave the screen (and open rules) alone
      st.sig = sig; st.data = obj(d);
    } catch (e) { st.error = e.message || 'Could not load'; st.loading = false; }
    draw();
  }
  function onKey(e) {
    if (!root) return;
    // the desk's own shortcuts stay off while this screen is open
    e.stopPropagation();
    const el = document.activeElement;
    const typing = el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
    if (e.key === 'Escape') {
      e.preventDefault();
      if (typing && el.value) { el.value = ''; st.q = ''; draw(); } else close();
    } else if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      const s = root.querySelector('#arSearch'); if (s) s.focus();
    }
  }
  function open(helpers) {
    U = helpers;
    if (root) return;
    st.q = ''; st.agent = '';
    root = h('div', { class: 'team-screen md-screen ar-screen', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'AI rules' });
    document.body.append(root);
    document.addEventListener('keydown', onKey, true);
    draw();
    load();
    // switches and today's numbers are re-read quietly while the screen stays open
    timer = setInterval(() => { if (root && !document.hidden) load(); }, 60000);
    const back = root.querySelector('button');
    if (back) back.focus();
  }
  function close() {
    if (!root) return;
    clearInterval(timer);
    document.removeEventListener('keydown', onKey, true);
    root.remove(); root = null;
  }

  window.DeskRules = { open, close, isOpen: () => !!root };
})();
