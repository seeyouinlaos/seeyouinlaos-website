/* ============================================================================
   THE DOCUMENTS (Owners, 22 Dec 2026 · HS-061) — every project document inside the one website, for Haruthai and Suthep only.

   The files and their catalogue live in the PRIVATE document store (R2 · DOCS) under library/. Nothing of them is in the
   repository: they name guests, vendors and rooms. The catalogue is library/index.json; a replaced one stays under
   library/index-history/. There is no delete, and a stored file is never overwritten.

   THE ROUTES
     GET  /api/billing/admin/library               the catalogue + one short-lived link base per document (BILLING_ADMIN)
     PUT  /api/billing/admin/library/file?path=    stores one new file, write-once, checked by its sha256 (BILLING_ADMIN)
     PUT  /api/billing/admin/library/index         replaces the catalogue (BILLING_ADMIN, expectVersion)
     GET  /library/<exp>.<sig>/<document>/<file>   opens a file

   WHY A SIGNED LINK: a browser sends no bearer when it opens a document in a tab, shows a PDF on a phone or loads a picture
   inside a page. The link is signed for ONE document folder and ends after LINK_HOURS; it reads nothing else.

   WHY THE SANDBOX: a document may carry scripts. Everything that can run is served with a sandbox and no origin of its own, so it
   can never read the site's storage (where the bearer is) or call the site as the Owner. The type comes from the file name here,
   never from what was uploaded. A document loads nothing from another website either: everything it needs is inside the file.
   ========================================================================== */

const ROOT = 'library/files/';
const INDEX = 'library/index.json';
const HISTORY = 'library/index-history/';
export const LINK_HOURS = 4;
const MAX_FILE = 95 * 1024 * 1024;
const MAX_INDEX = 512 * 1024;
const PASSIVE = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif' };
const ACTIVE = { html: 'text/html; charset=utf-8' };
const TEXT = { md: 'text/plain; charset=utf-8', txt: 'text/plain; charset=utf-8', csv: 'text/plain; charset=utf-8' };
const DOWNLOAD = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  zip: 'application/zip',
};
export const SANDBOX = 'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals';
/* a document brings its own scripts, typefaces and pictures and loads nothing from another website. What the browser gives no switch
   for: a page may still lead itself or a new tab to an address, so only documents of the Owners' own project belong here */
export const policy = (origin) => [
  SANDBOX, "default-src 'none'", "script-src 'unsafe-inline' 'unsafe-eval' blob: data:", "style-src 'unsafe-inline' blob: data:",
  'img-src blob: data: ' + origin, 'media-src blob: data: ' + origin, 'font-src blob: data:', 'connect-src blob: data:',
  'frame-src blob: data:', 'worker-src blob:', "base-uri 'none'", "form-action 'none'",
].join('; ');
/* one folder and one file name, both plain: no dot first, so neither "." nor ".." nor a hidden file is a name */
const PATH_RE = /^([a-z0-9][a-z0-9-]{0,60})\/([A-Za-z0-9_][A-Za-z0-9._-]{0,180})$/;
const FOLDER_RE = /^[a-z0-9][a-z0-9-]{0,60}$/;

const extOf = (name) => (/\.([a-z0-9]+)$/i.exec(name) || [0, ''])[1].toLowerCase();
const typeOf = (ext) => PASSIVE[ext] || ACTIVE[ext] || TEXT[ext] || DOWNLOAD[ext] || null;
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const say = (body, status, headers) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...(headers || {}) } });
const plain = (text, status) => new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer' } });

async function keyOf(env) {
  if (!env.GR_TOKEN) return null;
  return crypto.subtle.importKey('raw', new TextEncoder().encode(env.GR_TOKEN), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
const message = (exp, folder) => new TextEncoder().encode('siyl-library-v1|' + exp + '|' + folder);
export async function linkBase(env, folder, exp, key) {
  const k = key || await keyOf(env);
  return '/library/' + exp + '.' + hex(await crypto.subtle.sign('HMAC', k, message(exp, folder))) + '/' + folder + '/';
}
const unhex = (s) => new Uint8Array(s.match(/../g).map((x) => parseInt(x, 16)));

/* every document folder the catalogue names */
function foldersOf(index) {
  const out = new Set();
  for (const s of (index && index.sections) || []) for (const d of s.docs || []) {
    for (const list of [d.current, d.original, d.edit, d.versions]) for (const x of list || []) {
      const f = String((x && x.path) || '').split('/')[0]; if (FOLDER_RE.test(f)) out.add(f);
    }
  }
  return [...out];
}

/* GET admin/library — a read: nothing is written, the links are computed */
export async function readLibrary(env, cors) {
  if (!env.DOCS) return say({ ok: false, error: 'document store unavailable' }, 503, cors);
  const key = await keyOf(env);
  if (!key) return say({ ok: false, error: 'the document links are not enabled' }, 503, cors);
  let obj; try { obj = await env.DOCS.get(INDEX); } catch (e) { return say({ ok: false, error: 'document store unavailable', retry: true }, 503, cors); }
  if (!obj) return say({ ok: true, index: null, version: 0, base: {} }, 200, cors);
  let index; try { index = JSON.parse(await obj.text()); } catch (e) { return say({ ok: false, error: 'the catalogue cannot be read' }, 500, cors); }
  const exp = Math.floor(Date.now() / 1000) + LINK_HOURS * 3600;
  const base = {};
  for (const f of foldersOf(index)) base[f] = await linkBase(env, f, exp, key);
  return say({ ok: true, index, version: Number(index.version) || 0, base, until: exp }, 200, cors);
}

/* PUT admin/library/file?path=<document>/<file> — the body goes to the store as it comes; the store checks the sha256 itself */
export async function putFile(request, env, url, cors) {
  if (!env.DOCS) return say({ ok: false, error: 'document store unavailable' }, 503, cors);
  const path = url.searchParams.get('path') || '';
  const m = PATH_RE.exec(path); const type = m && typeOf(extOf(m[2]));
  if (!m || !type) return say({ ok: false, error: 'this path or file type is not accepted' }, 400, cors);
  const sha = (request.headers.get('x-sha256') || '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sha)) return say({ ok: false, error: 'x-sha256 required' }, 400, cors);
  const size = Number(request.headers.get('content-length'));
  if (!Number.isInteger(size) || size <= 0) return say({ ok: false, error: 'content-length required' }, 411, cors);
  if (size > MAX_FILE) return say({ ok: false, error: 'file too large' }, 413, cors);
  const key = ROOT + path;
  let put;
  try {
    put = await env.DOCS.put(key, request.body, { sha256: sha, onlyIf: { etagDoesNotMatch: '*' }, httpMetadata: { contentType: type }, customMetadata: { sha256: sha, storedAt: new Date().toISOString() } });
  } catch (e) { return say({ ok: false, error: 'not stored: ' + String((e && e.message) || e).slice(0, 160) }, 422, cors); }
  if (put) return say({ ok: true, stored: true, path, size, sha256: sha }, 201, cors);
  /* the key exists: the same bytes are fine, other bytes are never written over it */
  const have = await env.DOCS.head(key);
  const same = !!have && ((have.customMetadata && have.customMetadata.sha256) === sha);
  return same ? say({ ok: true, stored: false, unchanged: true, path, sha256: sha }, 200, cors)
    : say({ ok: false, error: 'a different file already has this name; a stored file is never overwritten' }, 409, cors);
}

/* PUT admin/library/index — body { expectVersion, index } */
export async function putIndex(request, env, cors) {
  if (!env.DOCS) return say({ ok: false, error: 'document store unavailable' }, 503, cors);
  const text = await request.text();
  if (text.length > MAX_INDEX) return say({ ok: false, error: 'the catalogue is too large' }, 413, cors);
  let body; try { body = JSON.parse(text); } catch (e) { return say({ ok: false, error: 'not JSON' }, 400, cors); }
  const index = body && body.index;
  if (!index || !Array.isArray(index.sections) || !index.sections.every((s) => s && Array.isArray(s.docs))) return say({ ok: false, error: 'a catalogue has sections, and every section its documents' }, 400, cors);
  const now = await env.DOCS.get(INDEX); let was = 0, old = null;
  if (now) { old = await now.text(); try { was = Number(JSON.parse(old).version) || 0; } catch (e) { was = 0; } }
  if (Number(body.expectVersion) !== was) return say({ ok: false, error: 'the catalogue changed meanwhile', version: was }, 409, cors);
  if (old !== null) await env.DOCS.put(HISTORY + 'v' + was + '-' + now.etag.replace(/[^A-Za-z0-9]/g, '') + '.json', old, { onlyIf: { etagDoesNotMatch: '*' }, httpMetadata: { contentType: 'application/json' } });
  const next = JSON.stringify({ ...index, version: was + 1 });
  const put = await env.DOCS.put(INDEX, next, { onlyIf: now ? { etagMatches: now.etag } : { etagDoesNotMatch: '*' }, httpMetadata: { contentType: 'application/json' } });
  return put ? say({ ok: true, version: was + 1 }, 200, cors) : say({ ok: false, error: 'the catalogue changed meanwhile' }, 409, cors);
}

/* GET /library/<exp>.<sig>/<document>/<file> */
export async function openFile(request, env, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return plain('method not allowed', 405);
  const m = /^\/library\/(\d{10})\.([0-9a-f]{64})\/([^/]+)\/([^/]+)$/.exec(url.pathname);
  if (!m) return plain('Not found.', 404);
  let folder, name; try { folder = decodeURIComponent(m[3]); name = decodeURIComponent(m[4]); } catch (e) { return plain('Not found.', 404); }
  const ext = extOf(name), type = typeOf(ext);
  if (!PATH_RE.test(folder + '/' + name) || !type) return plain('Not found.', 404);
  const key = await keyOf(env);
  if (!key || !env.DOCS) return plain('The documents are not available just now.', 503);
  if (!await crypto.subtle.verify('HMAC', key, unhex(m[2]), message(m[1], folder))) return plain('Not found.', 404);
  if (Number(m[1]) * 1000 < Date.now()) return plain('This link has ended. Please open the document again from the admin console, Documents.', 410);
  let obj; try { obj = request.method === 'HEAD' ? await env.DOCS.head(ROOT + folder + '/' + name) : await env.DOCS.get(ROOT + folder + '/' + name); } catch (e) { return plain('The documents are not available just now.', 503); }
  if (!obj) return plain('Not found.', 404);
  const headers = {
    'content-type': type, 'content-length': String(obj.size), 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff',
    /* a sandboxed page has no origin of its own: a picture stored beside it is "cross-origin" to it and must still load */
    'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer', 'cross-origin-resource-policy': PASSIVE[ext] ? 'cross-origin' : 'same-origin',
    'content-disposition': (DOWNLOAD[ext] ? 'attachment' : 'inline') + '; filename="' + name + '"',
  };
  if (!PASSIVE[ext]) headers['content-security-policy'] = policy(url.origin);
  return new Response(request.method === 'HEAD' ? null : obj.body, { status: 200, headers });
}
