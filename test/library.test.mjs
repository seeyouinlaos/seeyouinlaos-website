/* ============================================================================
   THE DOCUMENTS (Owners, 22 and 23 Dec 2026 · HS-061) — the private files and their catalogue, for the two Owners only: a guest never
   reads or writes one, an address passed on opens nothing, a file opens only in a browser where an Owner is signed in, nothing else of
   the store is reachable, a stored file is never overwritten, and whatever can carry a script runs without the site's origin.
   Synthetic files and guests only.
   ========================================================================== */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { world } from './gr-scale-fixture.mjs';
import { src } from './sandbox.mjs';
import worker from '../src/worker.js';
import { authIdOf } from '../src/auth.js';
import { SANDBOX, POLICY, TICKET, TICKET_SECONDS, ticketOf } from '../src/library.js';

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
/* the ticket a browser keeps after the console's read, and an opening of a document with or without it */
const soon = () => Math.floor(Date.now() / 1000) + 600;
const ownTicket = async () => /^__Secure-siyl-library=[^;]+/.exec((await send('/api/billing/admin/library?open=1')).headers.get('set-cookie'))[0];
const open = (path, cookie, o = {}) => send(path, { bearer: null, headers: cookie ? { cookie } : {}, ...o });
const putIndex = (index, expectVersion, o = {}) => send('/api/billing/admin/library/index', { method: 'PUT', body: JSON.stringify({ expectVersion, index }), ...o });

test('OWNERS ONLY · no bearer 401, a guest 403, on every route; nothing is stored and nothing read', async () => {
  W.env.GR_TOKEN = 'a-test-secret'; W.env.DOCS = bucket();
  for (const [bearer, status] of [[null, 401], [guest, 403]]) {
    for (const q of ['', '?open=1']) { const r = await send('/api/billing/admin/library' + q, { bearer }); assert.equal(r.status, status); assert.equal(r.headers.get('set-cookie'), null, 'no ticket for anyone else'); }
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
  assert.deepEqual(await (await send('/api/billing/admin/library')).json(), { ok: true, index: null, version: 0 });
  assert.equal((await (await putIndex(INDEX, 0)).json()).version, 1);
  assert.equal((await putIndex(INDEX, 0)).status, 409, 'stale');
  const two = await Promise.all([putIndex({ ...INDEX, updated: 'a' }, 1), putIndex({ ...INDEX, updated: 'b' }, 1)]);
  assert.deepEqual(two.map((r) => r.status).sort(), [200, 409]);
  const old = [...B.m.keys()].filter((k) => k.startsWith('library/index-history/v1-')); assert.equal(old.length, 1);
  assert.equal(JSON.parse(B.m.get(old[0]).bytes.toString()).updated, '2026-12-22');
  assert.equal((await putIndex({ nothing: 1 }, 2)).status, 400); assert.equal((await putIndex({ sections: [{ title: 'no documents' }] }, 2)).status, 400);
  const r = await send('/api/billing/admin/library'), j = await r.json();
  assert.equal(j.version, 2); assert.deepEqual(Object.keys(j).sort(), ['index', 'ok', 'version'], 'no link and no key in the answer');
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('THE ADDRESS ALONE · opens nothing: a stranger, a guest, an old signed link, a missing file and a changed address get one and the same answer, and the store is not touched', async () => {
  const B = W.env.DOCS = bucket({ 'doc/INV-1/passport.pdf': 'SECRET', 'settlement/S.pdf': 'SECRET' });
  await putFile('journey-book/v2.html', '<p>two</p>'); await putFile('sheet/v8.pdf', '%PDF'); await putIndex(INDEX, 0); B.reads.length = 0;
  const bodies = new Set(), old = '/library/' + soon() + '.' + 'a'.repeat(64) + '/sheet/v8.pdf';
  for (const p of ['/library/sheet/v8.pdf', '/library/journey-book/v2.html', '/library/sheet/missing.pdf', old, '/library/', '/library/..%2F..%2Fdoc%2FINV-1%2Fpassport.pdf', '/library/<b>x</b>/y.html'])
    for (const headers of [{}, { 'x-siyl-auth': guest }, { 'x-siyl-auth': admin }, { cookie: 'a=1; siyl-library=x' }, { cookie: TICKET + '=' }]) {
      const r = await send(p, { bearer: null, headers }); assert.equal(r.status, 401, p); assert.equal(r.headers.get('set-cookie'), null);
      const t = await r.text(), nonce = /nonce="([0-9a-f]{32})"/.exec(t)[1]; bodies.add(t.replaceAll(nonce, 'N')); assert.doesNotMatch(t, /two|%PDF|SECRET|<b>x|passport/);
      assert.equal(r.headers.get('content-security-policy'), "default-src 'none'; script-src 'nonce-" + nonce + "'; style-src 'nonce-" + nonce + "'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
      for (const [h, v] of [['cache-control', 'no-store'], ['x-frame-options', 'DENY'], ['referrer-policy', 'no-referrer'], ['x-robots-tag', 'noindex, nofollow']]) assert.equal(r.headers.get(h), v);
    }
  assert.equal(bodies.size, 1, 'the answer never says whether a file exists'); assert.deepEqual(B.reads, []);
  const one = await open('/library/sheet/v8.pdf'), two = await open('/library/sheet/v8.pdf'); assert.notEqual(one.headers.get('content-security-policy'), two.headers.get('content-security-policy'), 'a new nonce every time');
  const head = await open('/library/sheet/v8.pdf', null, { method: 'HEAD' }); assert.equal(head.status, 401); assert.equal(await head.text(), '');
  const plainHttp = await worker.fetch(new Request('http://seeyouinlaos.test/library/sheet/v8.pdf?x=1'), W.env, { waitUntil() {} }); assert.equal(plainHttp.status, 301); assert.equal(plainHttp.headers.get('location'), O + '/library/sheet/v8.pdf');
});

test('THE TICKET · the console leaves it in the browser that is signed in; it opens the documents of the store and nothing else; a changed, ended, foreign or withdrawn one opens nothing', async () => {
  const B = W.env.DOCS = bucket({ 'doc/INV-1/passport.pdf': 'SECRET', 'settlement/S.pdf': 'SECRET' });
  await putFile('journey-book/v2.html', '<p>two</p>'); await putFile('sheet/v8.pdf', '%PDF'); await putIndex(INDEX, 0);
  const set = (await send('/api/billing/admin/library')).headers.get('set-cookie');
  assert.match(set, /^__Secure-siyl-library=\d{10}\.[0-9a-f]{64}\.[0-9a-f]{64}; Path=\/library\/; Secure; HttpOnly; SameSite=Strict$/, 'no script reads it, no other website uses it, it ends with the browser');
  assert.ok(!set.includes(admin), 'never the bearer'); assert.ok(Math.abs(Number(/=(\d{10})/.exec(set)[1]) - Date.now() / 1000 - TICKET_SECONDS) < 5); assert.ok(TICKET_SECONDS <= 3600);
  const mine = set.split(';')[0], [exp, who, sig] = mine.split('=')[1].split('.');
  const r = await open('/library/journey-book/v2.html', 'theme=x; ' + mine + '; b=2');
  assert.equal(r.status, 200); assert.equal(await r.text(), '<p>two</p>');
  const csp = r.headers.get('content-security-policy');
  assert.ok(csp.startsWith(SANDBOX + ';')); assert.doesNotMatch(csp, /allow-same-origin|allow-top-navigation|allow-forms/);
  /* a document loads nothing from any website; the whole policy is written out here, so that loosening one word of it fails */
  assert.equal(csp, 'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals; default-src \'none\'; '
    + 'script-src \'unsafe-inline\' \'unsafe-eval\' blob: data:; style-src \'unsafe-inline\' blob: data:; img-src blob: data:; media-src blob: data:'
    + '; font-src blob: data:; connect-src blob: data:; frame-src blob: data:; worker-src blob:; base-uri \'none\'; form-action \'none\'');
  for (const [h, v] of [['cache-control', 'private, no-store'], ['x-robots-tag', 'noindex, nofollow'], ['referrer-policy', 'no-referrer'], ['x-content-type-options', 'nosniff'], ['content-type', 'text/html; charset=utf-8']]) assert.equal(r.headers.get(h), v);
  const pdf = await open('/library/sheet/v8.pdf', mine); assert.equal(pdf.headers.get('content-type'), 'application/pdf'); assert.equal(pdf.headers.get('content-security-policy'), null, 'a sandboxed PDF does not open');
  assert.equal((await open('/library/sheet/v8.pdf', mine, { method: 'HEAD', headers: { cookie: mine } })).status, 200);
  assert.equal((await open('/library/sheet/v8.pdf', TICKET + '=' + exp + '.' + who + '.' + 'b'.repeat(64) + '; ' + mine)).status, 200, 'a false one beside it does not lock the Owner out');
  /* with a ticket: only a document folder and a file of it */
  B.reads.length = 0;
  for (const p of ['/library/', '/library/sheet', '/library/sheet/', '/library/' + exp + '.' + sig + '/sheet/v8.pdf', '/library/..%2F..%2F..%2Fdoc%2FINV-1%2Fpassport.pdf', '/library/sheet/..%2F..%2F..%2Fdoc%2FINV-1%2Fpassport.pdf', '/library/sheet/%2e%2e', '/library/sheet/%E0%A4%A', '/library/sheet/v8.svg', '/library/Sheet/v8.pdf'])
    assert.equal((await open(p, mine)).status, 404, p);
  assert.deepEqual(B.reads, [], 'a refused address reads nothing from the store');
  assert.equal((await open('/library/doc/passport.pdf', mine)).status, 404); assert.deepEqual(B.reads, ['library/files/doc/passport.pdf'], 'every read stays inside library/files/');
  assert.equal((await open('/library/sheet/missing.pdf', mine)).status, 404); assert.equal((await open('/library/sheet/v8.pdf', mine, { method: 'POST', headers: { cookie: mine } })).status, 405);
  /* what opens nothing */
  const t = async (id, at) => TICKET + '=' + await ticketOf(W.env, id, at), past = Math.floor(Date.now() / 1000) - 1;
  for (const [why, cookie] of [['the end moved', TICKET + '=' + (Number(exp) + 9) + '.' + who + '.' + sig], ['another person', TICKET + '=' + exp + '.' + await authIdOf(guest) + '.' + sig], ['one sign changed', mine.replace(/.$/, (c) => (c === '0' ? '1' : '0'))],
    ['ended', await t(who, past)], ['a guest, truly signed', await t(await authIdOf(guest), soon())], ['a code withdrawn or issued anew', await t('c'.repeat(64), soon())], ['signed for someone else, the Owner\'s id written in', (await t('c'.repeat(64), soon())).replace('c'.repeat(64), who)], ['shorter', mine.slice(0, -2)], ['longer', mine + 'ab']])
    assert.equal((await open('/library/sheet/v8.pdf', cookie)).status, 401, why);
  const keep = W.env.GR_TOKEN; W.env.GR_TOKEN = 'another-secret'; assert.equal((await open('/library/sheet/v8.pdf', mine)).status, 401, 'signed with another key');
  W.env.GR_TOKEN = ''; assert.equal((await open('/library/sheet/v8.pdf', mine)).status, 401); assert.equal((await send('/api/billing/admin/library')).status, 503); W.env.GR_TOKEN = keep;
});

test('THE DOOR · opens by itself where an Owner is signed in, asks everyone else to sign in, and never runs in a circle', async () => {
  const html = await (await open('/library/sheet/v8.pdf')).text(), code = /<script nonce="[0-9a-f]{32}">([\s\S]*)<\/script>/.exec(html)[1];
  const run = async ({ auth = JSON.stringify({ bearer: 'B' }), answer = { ok: true, status: 200 }, asked = null, keeps = true, storage = true } = {}) => {
    const el = { say: { textContent: '' }, way: { hidden: true } }, went = [], calls = [], ses = { ...(asked ? { 'siyl.library.asked': String(asked) } : {}) };
    const no = () => { throw new Error('SecurityError'); };
    vm.runInNewContext(code, { document: { getElementById: (i) => el[i] }, location: { pathname: '/library/sheet/v8.pdf', replace: (u) => went.push(u) }, setTimeout() {}, Date, JSON, Number, String,
      localStorage: { getItem: storage ? (k) => (k === 'siyl.auth' ? auth : null) : no }, sessionStorage: { getItem: storage ? (k) => ses[k] || null : no, setItem: (k, v) => { if (keeps) ses[k] = v; } },
      fetch: (u, o) => { calls.push([u, o.headers['x-siyl-auth']]); return answer ? Promise.resolve(answer) : Promise.reject(new Error('offline')); } });
    await new Promise((r) => setImmediate(r)); return { went, calls, say: el.say.textContent, way: el.way.hidden };
  };
  assert.deepEqual(await run(), { went: ['/library/sheet/v8.pdf'], calls: [['/api/billing/admin/library?open=1', 'B']], say: '', way: true });
  for (const o of [{ auth: null }, { auth: '{}' }, { auth: 'broken' }, { storage: false }]) { const r = await run(o); assert.deepEqual([r.went, r.calls, r.way], [[], [], false]); assert.match(r.say, /only for Haruthai and Suthep/); }
  for (const status of [401, 403]) { const r = await run({ answer: { ok: false, status } }); assert.deepEqual(r.went, []); assert.match(r.say, /only for Haruthai and Suthep/); }
  assert.match((await run({ answer: { ok: false, status: 503 } })).say, /not available just now/); assert.match((await run({ answer: null })).say, /could not be reached/);
  assert.equal((await run({ asked: Date.now() - 2000 })).went.length, 1, 'a second link in the same tab opens too');
  const again = await run({ asked: [6000, 4000, 2000].map((x) => Date.now() - x).join() }); assert.deepEqual([again.went, again.calls], [[], []]); assert.match(again.say, /allow cookies/);
  assert.equal((await run({ asked: [90000, 80000, 70000].map((x) => Date.now() - x).join() })).went.length, 1); assert.deepEqual((await run({ keeps: false })).went, [], 'a browser that keeps nothing is told so');
});

test('EVERY TYPE · only pictures and PDFs come without the sandbox; the type follows the name, never the upload', async () => {
  W.env.DOCS = bucket(); const mine = await ownTicket();
  for (const e of ['pdf', 'png', 'jpg', 'webp', 'avif', 'html', 'md', 'txt', 'csv', 'xlsx', 'docx', 'zip']) {
    assert.equal((await putFile('a/f.' + e, 'x', { headers: { 'x-sha256': sha('x'), 'content-length': '1', 'content-type': 'text/html' } })).status, 201, e);
    const r = await open('/library/a/f.' + e, mine);
    assert.equal(r.headers.get('content-security-policy'), /^(pdf|png|jpg|webp|avif)$/.test(e) ? null : POLICY, e);
    assert.equal(r.headers.get('cross-origin-resource-policy'), 'same-origin', 'no other website shows it: ' + e);
    if (e !== 'html') assert.doesNotMatch(r.headers.get('content-type'), /^(text\/html|text\/xml|application\/xml|image\/svg|application\/xhtml)/, e);
    if (/xlsx|docx|zip/.test(e)) assert.match(r.headers.get('content-disposition'), /^attachment/);
  }
});

test('THE TAB · names escaped, only safe addresses are links, files open in a new tab under their plain address; the other tabs stay', async () => {
  const many = { id: 'manuals', name: 'Manuals', current: Array.from({ length: 6 }, (_, i) => ({ label: '<i>m' + i, path: 'sheet/m' + i + '.pdf' })), original: [], edit: [], versions: [] };
  let resolve; const answer = { ok: true, status: 200, j: { ok: true, version: 3, index: { ...INDEX, sections: [...INDEX.sections, { id: 'p', title: 'Project', docs: [many] }] } } };
  const w = { SIYL_ADMIN_EXT: { views: { pwd: () => 'PWD' }, tabs: [['pwd', 'Dinner']], state: () => 7, unsaved: () => true } };
  vm.runInNewContext(src('assets/admin-library.js'), { window: w, document: {}, Math, console });
  const X = w.SIYL_ADMIN_EXT; const done = new Promise((r) => { resolve = r; });
  assert.equal(Array.from(X.tabs, (t) => t[0]).join(), 'documents,pwd'); assert.equal(X.views.pwd(), 'PWD'); assert.equal(X.state(), 7); assert.equal(X.unsaved(), true);
  let calls = 0; X.init({ esc: (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'), draw() { if (X.library.state().phase === 'ready') resolve(); }, api: async () => { calls++; return answer; } });
  X.enter('documents'); await done; X.enter('documents'); assert.equal(calls, 1, 'read once');
  const h = X.views.documents();
  assert.match(h, /Journey &lt;b&gt;Book&lt;\/b&gt;/); assert.doesNotMatch(h, /<b>Book|javascript:/);
  assert.match(h, /href="\/library\/journey-book\/v2\.html" target="_blank" rel="noopener noreferrer"/); assert.match(h, /a link passed on to someone else opens nothing/);
  assert.match(h, /href="\/admin\/billing#finance">Finance/); assert.match(h, /Original[\s\S]*Edit[\s\S]*Versions/);
  /* more than four current files: a plain list, escaped like every other link */
  const list = /<div class="lib-g lib-many">([\s\S]*?)<\/div>/.exec(h)[1];
  assert.equal((list.match(/href="\/library\/sheet\/m\d\.pdf"/g) || []).length, 6); assert.doesNotMatch(h, /<i>m/); assert.equal((h.match(/lib-many/g) || []).length, 1);
  /* while a name is typed the list of all documents steps aside; an empty field brings it back */
  const doc = (name) => ({ getAttribute: () => name, hidden: false }), docs = [doc('journey book'), doc('function sheet')], jump = { hidden: false }, none = { hidden: true }, on = {};
  X.wire({ querySelector: (s) => ({ '.lib': {}, '.lib-jump': jump, '.lib-none': none })[s] || null, querySelectorAll: (s) => (s === '.lib-doc' ? docs : []) }, (s, e, fn) => { on[s] = fn; });
  const type = (value) => { on['[data-lib-q]']({ value }); return [jump.hidden, ...docs.map((d) => d.hidden), none.hidden].join(); };
  assert.equal(type('Journey'), 'true,false,true,true'); assert.equal(type('zzz'), 'true,true,true,false'); assert.equal(type(' '), 'false,false,false,true');
  assert.equal(X.library.hrefOf({ url: '//evil.example' }), ''); assert.equal(X.library.hrefOf({ url: 'http://x' }), ''); for (const path of ['../x.pdf', 'a/b/c.pdf', '//evil.example/x', 'x.pdf', '/x']) assert.equal(X.library.hrefOf({ path }), '', path);
});

test('THE REPOSITORY · no document and no address of one is in the public code', () => {
  for (const f of ['src/library.js', 'assets/admin-library.js', 'src/admin/billing.html']) assert.doesNotMatch(src(f), /docs\.google|drive\.google|claude\.ai\/(design|artifact)|netlify/, f);
  assert.match(src('src/admin/billing.html'), /assets\/admin-library\.js/);
});
