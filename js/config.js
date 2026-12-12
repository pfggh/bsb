/* Teshrij Desk — public configuration only. Secrets stay in the edge functions. */
(function () {
  'use strict';
  // Clickjacking guard (GitHub Pages cannot send frame-ancestors headers).
  try {
    if (window.top !== window.self) {
      document.documentElement.style.display = 'none';
      window.top.location = window.self.location.href;
    }
  } catch (e) {
    document.documentElement.style.display = 'none';
  }

  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const me = document.currentScript && document.currentScript.src;
  const stamp = Number((String(me || '').match(/[?&]v=(\d{12})\b/) || [])[1]) || 0;
  window.DESK = Object.freeze({
    // The local demo (demo/run.sh) serves this page and the API itself (same tokens, sending simulated).
    demo: local && !/[?&]prod\b/.test(location.search),
    supabaseUrl: 'https://kfgswynickhywzhneltu.supabase.co',
    // The page's version = the ?v= stamp index.html loads this file with (one place to change on a release, so
    // the two can never disagree again). The desk asks for a reload when the server names a newer one.
    version: stamp,
    pollMs: 8000,
    pollHiddenMs: 30000,
    threadPollMs: 4000,
    // while the live push is connected (js/push.js) the page is told about changes; these turns only keep "who is here",
    // the activity minutes and a safety check going
    pollPushMs: 12000,
    threadPushMs: 30000,
    undoMs: 5000,
  });
})();
