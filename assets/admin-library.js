/* ============================================================================
   DOCUMENTS (Owners, 22 Dec 2026 · HS-061) — one place for every project document, in the Owners' console. Each document shows its
   name, the current edition, and underneath the originals, the place where it is edited and every earlier version. The files open from
   the website's own private store (src/library.js) through links that end after some hours; they are read again before that.
   Merged into window.SIYL_ADMIN_EXT, never replacing it. BILLING_ADMIN only (the route's gate).
   ========================================================================== */
(function () {
  'use strict';
  var prev = window.SIYL_ADMIN_EXT || { views: {}, tabs: [] };
  var C = null, L = { phase: 'idle', data: null, error: '', q: '', timer: null, open: {} };
  function esc(t) { return C ? C.esc(t) : String(t == null ? '' : t); }

  function load(quiet) {
    if (!quiet) { L.phase = 'loading'; L.error = ''; C.draw(); }
    return C.api('admin/library').then(function (x) {
      if (!x.ok) {
        if (!quiet) { L.phase = 'error'; L.error = x.j.error || 'The documents could not be read just now.'; C.draw(); return; }
        /* a quiet renewal that failed is tried again, so the links under an open page do not simply end */
        if (L.timer) clearTimeout(L.timer);
        if (L.data && L.data.until * 1000 > Date.now()) L.timer = setTimeout(function () { load(true); }, 60000);
        return;
      }
      L.data = x.j; L.phase = 'ready';
      if (L.timer) clearTimeout(L.timer);
      var ms = x.j.until ? x.j.until * 1000 - Date.now() - 20 * 60000 : 0;
      if (ms > 0) L.timer = setTimeout(function () { load(true); }, ms);
      if (!quiet) C.draw(); else relink();
    });
  }
  function stale() { return !L.data || (L.data.until && L.data.until * 1000 - Date.now() < 20 * 60000); }

  /* a file of the store, a tab of this console, a page of this website, or a web address: nothing else becomes a link */
  function hrefOf(x) {
    if (x.path) { var i = x.path.indexOf('/'), b = L.data.base[x.path.slice(0, i)]; return b ? b + encodeURIComponent(x.path.slice(i + 1)) : ''; }
    var u = String(x.url || '');
    if (/^#[a-z]+$/.test(u)) return '/admin/billing' + u;
    return /^\/(?!\/)/.test(u) || /^https:\/\//.test(u) ? u : '';
  }
  function size(n) { return n >= 1048576 ? (n / 1048576).toFixed(n >= 10485760 ? 0 : 1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
  function meta(x) { return [x.type ? x.type.toUpperCase() : '', x.date || '', x.size ? size(x.size) : '', x.note || ''].filter(Boolean).join(' · '); }
  function link(x, cls) {
    var h = hrefOf(x), tab = /^#/.test(String(x.url || ''));
    if (!h) return '<span>' + esc(x.label) + '</span>';
    return '<a class="' + (cls || 'lib-a') + '" href="' + esc(h) + '"' + (x.path ? ' data-lib-path="' + esc(x.path) + '"' : '') + (tab ? '' : ' target="_blank" rel="noopener noreferrer"') + '>' + esc(x.label) + '</a>';
  }
  function row(x) { var m = meta(x); return '<li>' + link(x) + (m ? ' <small>' + esc(m) + '</small>' : '') + '</li>'; }
  function group(title, list, id) {
    if (!list || !list.length) return '';
    var long = list.length > 6;
    return '<div class="lib-g"><p class="lib-gt">' + esc(title) + (long ? ' · ' + list.length : '') + '</p>' +
      (long ? '<details data-lib-det="' + esc(id) + '"' + (L.open[id] ? ' open' : '') + '><summary>Show all ' + list.length + '</summary><ul>' + list.map(row).join('') + '</ul></details>' : '<ul>' + list.map(row).join('') + '</ul>') + '</div>';
  }
  function card(d) {
    return '<article class="lib-doc" id="lib-' + esc(d.id) + '" data-lib-find="' + esc((d.name + ' ' + (d.what || '')).toLowerCase()) + '"><h4>' + esc(d.name) + '</h4>' + (d.what ? '<p class="lib-w">' + esc(d.what) + '</p>' : '') +
      (d.current && d.current.length > 4 ? '<div class="lib-g lib-many"><ul>' + d.current.map(row).join('') + '</ul></div>' : d.current && d.current.length ? '<div class="lib-cur">' + d.current.map(function (x) { var m = meta(x); return '<div>' + link(x, 'lib-open') + (m ? '<small>' + esc(m) + '</small>' : '') + '</div>'; }).join('') + '</div>' : '<p class="lib-hist">History only, no current edition</p>') +
      (d.note ? '<p class="lib-note">' + esc(d.note) + '</p>' : '') +
      '<div class="lib-gs">' + group('Original', d.original, d.id + '-o') + group('Edit', d.edit, d.id + '-e') + group('Versions', d.versions, d.id + '-v') + '</div></article>';
  }
  function view() {
    if (L.phase === 'loading' || L.phase === 'idle') return '<section class="as-sec"><p class="t-b2">Reading the documents…</p></section>';
    if (L.phase === 'error') return '<section class="as-sec"><p class="t-b2">' + esc(L.error) + '</p><p><button type="button" class="p-link" data-lib-reload>Read again</button></p></section>';
    var i = L.data.index;
    if (!i) return '<section class="as-sec"><p class="t-b2">No document has been stored yet.</p></section>';
    var h = '<section class="as-sec lib"><h2 class="t-h2">Documents</h2><p class="t-b2 mute">Every document of the wedding, in its current edition. Underneath: the originals, where it is edited, and the earlier versions. Only the two of you can see this page; a link you open works for some hours.</p>';
    h += '<label class="lib-q"><span>Find a document</span><input type="search" data-lib-q autocomplete="off" value="' + esc(L.q) + '"></label>';
    h += '<nav class="lib-jump" aria-label="Documents">' + i.sections.map(function (s) { return '<div><p class="lib-gt">' + esc(s.title) + '</p>' + s.docs.map(function (d) { return '<button type="button" class="lib-j" data-lib-go="' + esc(d.id) + '">' + esc(d.name) + '</button>'; }).join('') + '</div>'; }).join('') + '</nav>';
    h += i.sections.map(function (s) { return '<div class="lib-sec"><h3 class="t-h3">' + esc(s.title) + '</h3><div class="lib-list">' + s.docs.map(card).join('') + '</div></div>'; }).join('');
    h += '<p class="t-b2 lib-none" hidden>No document has this name.</p>';
    h += '<div class="lib-sec"><h3 class="t-h3">Everything else in one place</h3><div class="lib-work">' + (i.work || []).map(function (w) { return '<div class="lib-g"><p class="lib-gt">' + esc(w.title) + '</p><ul>' + w.links.map(row).join('') + '</ul></div>'; }).join('') + '</div></div>';
    return h + '<p class="t-b2 mute">Catalogue version ' + esc(L.data.version) + (i.updated ? ' · ' + esc(i.updated) : '') + ' · <button type="button" class="p-link" data-lib-reload>Read again</button></p></section>';
  }

  /* fresh links under the open page, without redrawing it */
  function relink() {
    [].forEach.call(document.querySelectorAll('.lib [data-lib-path]'), function (a) { var h = hrefOf({ path: a.getAttribute('data-lib-path') }); if (h) a.setAttribute('href', h); });
  }
  function filter(root) {
    var q = L.q.trim().toLowerCase(), any = false;
    [].forEach.call(root.querySelectorAll('.lib-doc'), function (d) { var on = !q || d.getAttribute('data-lib-find').indexOf(q) >= 0; d.hidden = !on; any = any || on; });
    [].forEach.call(root.querySelectorAll('.lib-sec'), function (s) { if (s.querySelector('.lib-doc')) s.hidden = !s.querySelector('.lib-doc:not([hidden])'); });
    var n = root.querySelector('.lib-none'); if (n) n.hidden = any;
    /* while a name is typed the list of all documents steps aside, so the first match stands right under the field */
    var j = root.querySelector('.lib-jump'); if (j) j.hidden = !!q;
  }
  function wire(root, on) {
    if (prev.wire) prev.wire(root, on);
    on('[data-lib-reload]', 'click', function () { load(); });
    if (!root.querySelector('.lib')) return;
    on('[data-lib-q]', 'input', function (el) { L.q = el.value; filter(root); });
    on('[data-lib-go]', 'click', function (el) {
      if (L.q) { L.q = ''; root.querySelector('[data-lib-q]').value = ''; filter(root); }
      var d = document.getElementById('lib-' + el.getAttribute('data-lib-go')); if (!d) return;
      d.scrollIntoView({ block: 'start' }); d.setAttribute('tabindex', '-1'); d.focus({ preventScroll: true });
    });
    on('[data-lib-det]', 'toggle', function (el) { L.open[el.getAttribute('data-lib-det')] = el.open; });
    if (L.q) filter(root);
  }
  if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('visibilitychange', function () { if (!document.hidden && L.phase === 'ready' && stale()) load(true); });

  var views = {}; Object.keys(prev.views || {}).forEach(function (k) { views[k] = prev.views[k]; }); views.documents = view;
  var ext = {}; Object.keys(prev).forEach(function (k) { ext[k] = prev[k]; });
  ext.views = views;
  ext.tabs = [['documents', 'Documents']].concat(prev.tabs || []);
  ext.init = function (core) { C = core; if (prev.init) prev.init(core); };
  ext.enter = function (v) { if (v === 'documents') { if (L.phase !== 'loading' && stale()) load(); return; } if (prev.enter) prev.enter(v); };
  ext.wire = wire;
  ext.library = { state: function () { return L; }, hrefOf: hrefOf };
  window.SIYL_ADMIN_EXT = ext;
})();
