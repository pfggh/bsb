/* Teshrij Desk — messages that are not confirmed sent yet, kept on this device.
 * Every reply is written here the moment Send is pressed and removed when the server confirms it, so a
 * refresh, a crash or a dropped connection never loses it. Text and details: localStorage (written at once,
 * before the request leaves). Photos, files and voice notes: IndexedDB (too big for localStorage).
 * Nothing here sends anything by itself: staff press retry. */
(function () {
  'use strict';
  const KEY = 'desk_outbox';
  const MAX_AGE_MS = 14 * 86400000; // longer than any reply window (Instagram: 7 days)

  function read() {
    try { const x = JSON.parse(localStorage.getItem(KEY) || '{}'); return x && typeof x === 'object' && !Array.isArray(x) ? x : {}; } catch (e) { return {}; }
  }
  function write(all) {
    try { localStorage.setItem(KEY, JSON.stringify(all)); return true; } catch (e) { return false; } // full or private mode
  }
  // One entry at a time, always on the newest copy: another tab may have its own entries.
  function put(entry) { const all = read(); all[entry.id] = entry; return write(all); }
  function remove(id) {
    const all = read();
    if (all[id]) { delete all[id]; write(all); }
    delFile(id);
  }
  // The entries of the person signed in here (a colleague's unsent messages stay theirs), oldest first.
  function mine(owner) {
    const ok = (e) => e && e.id && e.contact && typeof e.at === 'number';
    return Object.values(read()).filter((e) => ok(e) && e.owner === owner).sort((x, y) => x.at - y.at);
  }
  // Once per page load: very old entries go, and files whose entry is gone.
  async function sweep() {
    const all = read();
    let cut = false;
    for (const id of Object.keys(all)) if (!all[id] || !(Date.now() - all[id].at < MAX_AGE_MS)) { delete all[id]; cut = true; }
    if (cut) write(all);
    try {
      const keys = await tx('readonly', (s) => s.getAllKeys());
      const now = read();
      for (const k of keys) if (!now[k]) await delFile(k);
    } catch (e) { /* no IndexedDB here */ }
  }

  let dbP = null;
  function db() {
    if (!dbP) {
      dbP = new Promise((res, rej) => {
        const r = indexedDB.open('desk_outbox', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('files');
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      dbP.catch(() => { dbP = null; });
    }
    return dbP;
  }
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction('files', mode);
      const r = fn(t.objectStore('files'));
      t.oncomplete = () => res(r.result);
      t.onerror = t.onabort = () => rej(t.error);
    });
  }
  const putFile = (id, base64) => tx('readwrite', (s) => s.put(base64, id));
  const getFile = (id) => tx('readonly', (s) => s.get(id)).catch(() => null);
  const delFile = (id) => tx('readwrite', (s) => s.delete(id)).catch(() => {});

  window.DeskOutbox = { KEY, put, remove, mine, sweep, putFile, getFile };
})();
