/* ============================================================================
   THE DOCUMENTS (Owners, 22 Dec 2026 · HS-061) — the private files and their catalogue, for the two Owners only: a guest never
   reads or writes one, a link opens ONE document folder and ends, nothing else of the store is reachable, a stored file is never
   overwritten, and whatever can carry a script runs without the site's origin. Synthetic files and guests only.
   ========================================================================== */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { world } from './gr-scale-fixture.mjs';
import { src } from './sandbox.mjs';
import worker from '../src/worker.js';
import { SANDBOX, policy, linkBase, LINK_HOURS } from '../src/library.js';

const sha = (b) => createHash('sha256').update(b).digest('hex');
/* an R2 bucket with its conditional writes and its sha256 check */
function bucket(seed = {}) {
  const m = new Map(); let n = 0;
  const wrap = (k, o) => ({ key: k, size: o.bytes.length, etag: o.etag, customMetadata: o.custom || {}, httpMetadata: o.http || {}, body: new Response(o.bytes).body, text: async () => o.bytes.toString('utf8'), arrayBuffer: async () => o.bytes });
  const B = {
    m, reads: [],
    async get(k) { B.reads.push(k); return m.has(k) ? wrap(k, m.get(k)) : null; },
    async head(k) { B.reads.push(k); if (!m.has(k)) return null; const o = wrap(k, m.get(k)); delete o.body; return o; },
    async list({ prefix }) { return { objects: [...m.keys()].filter((k) => k.startsWith(prefix)).map((k) => wrap(k, m.get(k))), truncated: false }; },
    async put(k, body, o = {}) {
      const bytes = Buffer.from(typeof body === 'string' ? body : await new Response(body).arrayBuffer());
      if (o.sha256 && o.sha256 !== sha(bytes)) throw new Error('put: The SHA-256 checksum you specified did not match what we received.');
      const c = o.onlyIf || {}, have = m.get(k);
      if (c.etagDoesNotMatch === '*' && have) return null;
      if (c.etagMatches && (!have || have.etag !== c.etagMatches)) return null;
      m.set(k, { bytes, etag: 'e' + (++n), custom: o.customMetadata, http: o.httpMetadata }); return wrap(k, m.get(k));
    },
    async delete() { throw new Error('the documents know no delete'); },
  };
  for (const [k, v] of Object.entries(seed)) m.set(k, { bytes: Buffer.from(v), etag: 'e' + (++n) });
  return B;
}
const W = await world(undefined, { admin: true });
W.env.SHEETS_ID = 'synthetic';
W.env.BILLING_LEDGER = { idFromName: () => 'billing', get: () => ({ fetch: async () => Response.json({ ok: true }) }) };
const admin = W.admin.bearer, guest = W.people.find((p) => p.bearer && p.bearer !== admin).bearer;
const O = 'https://seeyouinlaos.test';
const send = (path, { bearer = admin, method = 'GET', body, headers = {} } = {}) => worker.fetch(new Request(O + path, { method, body, headers: { ...(bearer ? { 'x-siyl-auth': bearer } : {}), ...headers }, ...(body ? { duplex: 'half' } : {}) }), W.env, { waitUntil() {} });
const putFile = (path, text, o = {}) => send('/api/billing/admin/library/file?path=' + encodeURIComponent(path), { method: 'PUT', body: text, headers: { 'x-sha256': o.sha || sha(text), 'content-length': String(o.len == null ? Buffer.byteLength(text) : o.len) }, ...o });
const INDEX = { updated: '2026-12-22', work: [{ title: 'Guests', links: [{ label: 'Finance', url: '#finance' }] }], sections: [{ id: 's', title: 'Books', docs: [
  { id: 'journey-book', name: 'Journey <b>Book</b>', what: 'Nine chapters', current: [{ label: 'v2', path: 'journey-book/v2.html', type: 'html', size: 9 }], original: [{ label: 'v1', path: 'journey-book/v1.html' }], edit: [{ label: 'Design', url: 'https://example.com/x' }], versions: [{ label: 'bad', url: 'javascript:alert(1)' }] },
  { id: 'sheet', name: 'Function Sheet', current: [{ label: 'v8', path: 'sheet/v8.pdf' }], original: [], edit: [], versions: [] }] }] };
const putIndex = (index, expectVersion, o = {}) => send('/api/billing/admin/library/index', { method: 'PUT', body: JSON.stringify({ expectVersion, index }), ...o });

test('OWNERS ONLY · no bearer 401, a guest 403, on every route; nothing is stored and nothing read', async () => {
  W.env.GR_TOKEN = 'a-test-secret'; W.env.DOCS = bucket();
  for (const [bearer, status] of [[null, 401], [guest, 403]]) {
    assert.equal((await send('/api/billing/admin/library', { bearer })).status, status);
    assert.equal((await putFile('journey-book/v1.html', 'x', { bearer })).status, status);
    assert.equal((await putIndex(INDEX, 0, { bearer })).status, status);
  }
  assert.equal(W.env.DOCS.m.size, 0); assert.deepEqual(W.env.DOCS.reads, []);
  for (const [p, method] of [['/api/billing/admin/library', 'POST'], ['/api/billing/admin/library/file?path=a/b.pdf', 'DELETE'], ['/api/billing/admin/library/index', 'POST']]) assert.equal((await send(p, { method })).status, 405, p);
});

test('WRITE-ONCE · a new file 201, the same bytes 200, other bytes 409 and the first stay; the checksum, the length, the name and the type are checked', async () => {
  const B = W.env.DOCS = bucket({ 'doc/INV-1/passport': 'SECRET' });
  assert.equal((await putFile('journey-book/v1.html', '<p>one</p>')).status, 201);
  assert.equal((await putFile('journey-book/v1.html', '<p>one</p>')).status, 200);
  assert.equal((await putFile('journey-book/v1.html', '<p>two</p>')).status, 409);
  assert.equal(B.m.get('library/files/journey-book/v1.html').bytes.toString(), '<p>one</p>');
  const both = await Promise.all([putFile('sheet/race.pdf', 'A'), putFile('sheet/race.pdf', 'B')]);
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 409], 'two at once: one is stored, the other refused');
  assert.equal((await putFile('sheet/x.pdf', 'abc', { sha: sha('other') })).status, 422);
  assert.equal((await putFile('sheet/x.pdf', 'abc', { len: 96 * 1024 * 1024 })).status, 413);
  for (const bad of ['../doc/INV-1/passport', 'sheet/../x.pdf', 'sheet/.hidden.pdf', 'sheet/a/b.pdf', 'sheet/x.svg', 'sheet/x.xml', 'sheet/x.xhtml', 'sheet/x.js', 'sheet/x', '/x.pdf', 'Sheet/x.pdf', '']) assert.equal((await putFile(bad, 'abc')).status, 400, bad);
  assert.equal(B.m.has('library/files/sheet/x.pdf'), false);
});

test('THE CATALOGUE · versioned, the replaced one is kept, a stale save is refused', async () => {
  const B = W.env.DOCS = bucket();
  assert.deepEqual(await (await send('/api/billing/admin/library')).json(), { ok: true, index: null, version: 0, base: {} });
  assert.equal((await (await putIndex(INDEX, 0)).json()).version, 1);
  assert.equal((await putIndex(INDEX, 0)).status, 409, 'stale');
  const two = await Promise.all([putIndex({ ...INDEX, updated: 'a' }, 1), putIndex({ ...INDEX, updated: 'b' }, 1)]);
  assert.deepEqual(two.map((r) => r.status).sort(), [200, 409]);
  const old = [...B.m.keys()].filter((k) => k.startsWith('library/index-history/v1-')); assert.equal(old.length, 1);
  assert.equal(JSON.parse(B.m.get(old[0]).bytes.toString()).updated, '2026-12-22');
  assert.equal((await putIndex({ nothing: 1 }, 2)).status, 400); assert.equal((await putIndex({ sections: [{ title: 'no documents' }] }, 2)).status, 400);
  const r = await send('/api/billing/admin/library'), j = await r.json();
  assert.equal(j.version, 2); assert.deepEqual(Object.keys(j.base).sort(), ['journey-book', 'sheet']);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.ok(Math.abs(j.until - Date.now() / 1000 - LINK_HOURS * 3600) < 5);
});

test('THE LINK · opens its own document without a bearer, never another one, never after its end, never a changed one', async () => {
  const B = W.env.DOCS = bucket({ 'doc/INV-1/passport.pdf': 'SECRET', 'settlement/S.pdf': 'SECRET' });
  await putFile('journey-book/v2.html', '<p>two</p>'); await putFile('sheet/v8.pdf', '%PDF'); await putIndex(INDEX, 0);
  const { base, until } = await (await send('/api/billing/admin/library')).json();
  const open = (p, o = {}) => send(p, { bearer: null, ...o });
  const r = await open(base['journey-book'] + 'v2.html');
  assert.equal(r.status, 200); assert.equal(await r.text(), '<p>two</p>');
  const csp = r.headers.get('content-security-policy');
  assert.ok(csp.startsWith(SANDBOX + ';')); assert.doesNotMatch(csp, /allow-same-origin|allow-top-navigation|allow-forms/);
  /* a document loads nothing from another website; the whole policy is written out here, so that loosening one word of it fails */
  assert.equal(csp, 'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals; default-src \'none\'; '
    + 'script-src \'unsafe-inline\' \'unsafe-eval\' blob: data:; style-src \'unsafe-inline\' blob: data:; img-src blob: data: ' + O + '; media-src blob: data: ' + O
    + '; font-src blob: data:; connect-src blob: data:; frame-src blob: data:; worker-src blob:; base-uri \'none\'; form-action \'none\'');
  for (const [h, v] of [['cache-control', 'private, no-store'], ['x-robots-tag', 'noindex, nofollow'], ['referrer-policy', 'no-referrer'], ['x-content-type-options', 'nosniff'], ['content-type', 'text/html; charset=utf-8']]) assert.equal(r.headers.get(h), v);
  const pdf = await open(base.sheet + 'v8.pdf'); assert.equal(pdf.headers.get('content-type'), 'application/pdf'); assert.equal(pdf.headers.get('content-security-policy'), null, 'a sandboxed PDF does not open');
  assert.equal((await open(base.sheet + 'v8.pdf', { method: 'HEAD' })).status, 200);
  B.reads.length = 0;
  const jb = base['journey-book'].split('/')[2];
  for (const p of ['/library/' + jb + '/sheet/v8.pdf', '/library/' + jb.replace(/.$/, (c) => (c === '0' ? '1' : '0')) + '/journey-book/v2.html', '/library/' + (until + 9) + jb.slice(10) + '/journey-book/v2.html',
    '/library/journey-book/v2.html', base['journey-book'] + '..%2F..%2F..%2Fdoc%2FINV-1%2Fpassport.pdf', base['journey-book'] + '%2e%2e', base['journey-book'] + '%E0%A4%A', base['journey-book'], '/library/', '/library/' + jb + '/doc/INV-1/passport.pdf'])
    assert.equal((await open(p)).status, 404, p);
  assert.deepEqual(B.reads, [], 'a refused link reads nothing from the store');
  const past = Math.floor(Date.now() / 1000) - 60;
  assert.equal((await open((await linkBase(W.env, 'sheet', past)) + 'v8.pdf')).status, 410);
  assert.equal((await open(base.sheet + 'v8.pdf', { method: 'POST' })).status, 405);
  assert.equal((await open(base.sheet + 'missing.pdf')).status, 404);
  const keep = W.env.GR_TOKEN; W.env.GR_TOKEN = ''; assert.equal((await open(base.sheet + 'v8.pdf')).status, 503); assert.equal((await send('/api/billing/admin/library')).status, 503); W.env.GR_TOKEN = keep;
});

test('EVERY TYPE · only pictures and PDFs come without the sandbox; the type follows the name, never the upload', async () => {
  W.env.DOCS = bucket(); const base = await linkBase(W.env, 'a', Math.floor(Date.now() / 1000) + 600);
  for (const e of ['pdf', 'png', 'jpg', 'webp', 'avif', 'html', 'md', 'txt', 'csv', 'xlsx', 'docx', 'zip']) {
    assert.equal((await putFile('a/f.' + e, 'x', { headers: { 'x-sha256': sha('x'), 'content-length': '1', 'content-type': 'text/html' } })).status, 201, e);
    const r = await send(base + 'f.' + e, { bearer: null });
    assert.equal(r.headers.get('content-security-policy'), /^(pdf|png|jpg|webp|avif)$/.test(e) ? null : policy(O), e);
    assert.equal(r.headers.get('cross-origin-resource-policy'), /^(pdf|png|jpg|webp|avif)$/.test(e) ? 'cross-origin' : 'same-origin', 'a picture beside a sandboxed page loads: ' + e);
    if (e !== 'html') assert.doesNotMatch(r.headers.get('content-type'), /^(text\/html|text\/xml|application\/xml|image\/svg|application\/xhtml)/, e);
    if (/xlsx|docx|zip/.test(e)) assert.match(r.headers.get('content-disposition'), /^attachment/);
  }
});

test('THE TAB · names escaped, only safe addresses are links, files open in a new tab through the signed base; the other tabs stay', async () => {
  const many = { id: 'manuals', name: 'Manuals', current: Array.from({ length: 6 }, (_, i) => ({ label: '<i>m' + i, path: 'sheet/m' + i + '.pdf' })), original: [], edit: [], versions: [] };
  let resolve; const answer = { ok: true, status: 200, j: { ok: true, version: 3, until: Date.now() / 1000 + 9999, index: { ...INDEX, sections: [...INDEX.sections, { id: 'p', title: 'Project', docs: [many] }] }, base: { 'journey-book': '/library/1.a/journey-book/', sheet: '/library/1.b/sheet/' } } };
  const w = { SIYL_ADMIN_EXT: { views: { pwd: () => 'PWD' }, tabs: [['pwd', 'Dinner']], state: () => 7, unsaved: () => true } };
  vm.runInNewContext(src('assets/admin-library.js'), { window: w, document: { addEventListener() {}, querySelectorAll: () => [] }, setTimeout: () => 1, clearTimeout() {}, Date, Math, console });
  const X = w.SIYL_ADMIN_EXT; const done = new Promise((r) => { resolve = r; });
  assert.equal(Array.from(X.tabs, (t) => t[0]).join(), 'documents,pwd'); assert.equal(X.views.pwd(), 'PWD'); assert.equal(X.state(), 7); assert.equal(X.unsaved(), true);
  let calls = 0; X.init({ esc: (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'), draw() { if (X.library.state().phase === 'ready') resolve(); }, api: async () => { calls++; return answer; } });
  X.enter('documents'); await done; X.enter('documents'); assert.equal(calls, 1, 'read once while its links last');
  const h = X.views.documents();
  assert.match(h, /Journey &lt;b&gt;Book&lt;\/b&gt;/); assert.doesNotMatch(h, /<b>Book|javascript:/);
  assert.match(h, /href="\/library\/1\.a\/journey-book\/v2\.html" data-lib-path="journey-book\/v2\.html" target="_blank" rel="noopener noreferrer"/);
  assert.match(h, /href="\/admin\/billing#finance">Finance/); assert.match(h, /Original[\s\S]*Edit[\s\S]*Versions/);
  /* more than four current files: a plain list, escaped and renewable like every other link */
  const list = /<div class="lib-g lib-many">([\s\S]*?)<\/div>/.exec(h)[1];
  assert.equal((list.match(/data-lib-path="sheet\/m\d\.pdf"/g) || []).length, 6); assert.doesNotMatch(h, /<i>m/); assert.equal((h.match(/lib-many/g) || []).length, 1);
  /* while a name is typed the list of all documents steps aside; an empty field brings it back */
  const doc = (name) => ({ getAttribute: () => name, hidden: false }), docs = [doc('journey book'), doc('function sheet')], jump = { hidden: false }, none = { hidden: true }, on = {};
  X.wire({ querySelector: (s) => ({ '.lib': {}, '.lib-jump': jump, '.lib-none': none })[s] || null, querySelectorAll: (s) => (s === '.lib-doc' ? docs : []) }, (s, e, fn) => { on[s] = fn; });
  const type = (value) => { on['[data-lib-q]']({ value }); return [jump.hidden, ...docs.map((d) => d.hidden), none.hidden].join(); };
  assert.equal(type('Journey'), 'true,false,true,true'); assert.equal(type('zzz'), 'true,true,true,false'); assert.equal(type(' '), 'false,false,false,true');
  assert.equal(X.library.hrefOf({ url: '//evil.example' }), ''); assert.equal(X.library.hrefOf({ url: 'http://x' }), ''); assert.equal(X.library.hrefOf({ path: 'other/x.pdf' }), '');
});

test('THE REPOSITORY · no document and no address of one is in the public code', () => {
  for (const f of ['src/library.js', 'assets/admin-library.js', 'src/admin/billing.html']) assert.doesNotMatch(src(f), /docs\.google|drive\.google|claude\.ai\/(design|artifact)|netlify/, f);
  assert.match(src('src/admin/billing.html'), /assets\/admin-library\.js/);
});

test('THE RENEWAL · a quiet renewal that fails is tried again; once it works the open page gets the new links without a redraw', async () => {
  const timers = []; let draws = 0, ok = true, base = '/library/1.a/journey-book/';
  const a = { attrs: { 'data-lib-path': 'journey-book/v2.html', href: 'old' }, getAttribute(k) { return this.attrs[k]; }, setAttribute(k, v) { this.attrs[k] = v; } };
  const w = {}; let resolve;
  vm.runInNewContext(src('assets/admin-library.js'), { window: w, document: { addEventListener() {}, querySelectorAll: () => [a] }, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {}, Date, Math, console });
  const X = w.SIYL_ADMIN_EXT, until = () => Date.now() / 1000 + 4 * 3600;
  X.init({ esc: String, draw() { draws++; if (X.library.state().phase === 'ready') resolve(); }, api: async () => (ok ? { ok: true, j: { ok: true, version: 1, until: until(), index: INDEX, base: { 'journey-book': base } } } : { ok: false, j: {} }) });
  const first = new Promise((r) => { resolve = r; }); X.enter('documents'); await first;
  assert.equal(timers.length, 1); assert.ok(timers[0].ms > 3 * 3600e3, 'renewed 20 minutes before the end');
  const seen = draws; ok = false; timers[0].fn(); await new Promise((r) => setImmediate(r));
  assert.equal(timers.length, 2); assert.equal(timers[1].ms, 60000); assert.equal(draws, seen, 'a failed renewal never blanks the page');
  ok = true; base = '/library/2.b/journey-book/'; timers[1].fn(); await new Promise((r) => setImmediate(r));
  assert.equal(a.attrs.href, '/library/2.b/journey-book/v2.html'); assert.equal(draws, seen);
});
