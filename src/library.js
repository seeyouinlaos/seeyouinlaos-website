/* ============================================================================
   THE DOCUMENTS (Owners, 22 and 23 Dec 2026 · HS-061) — every project document inside the one website, for Haruthai and Suthep only.

   The files and their catalogue live in the PRIVATE document store (R2 · DOCS) under library/. Nothing of them is in the
   repository: they name guests, vendors and rooms. The catalogue is library/index.json; a replaced one stays under
   library/index-history/. There is no delete, and a stored file is never overwritten.

   THE ROUTES
     GET  /api/billing/admin/library               the catalogue and this browser's ticket (BILLING_ADMIN); ?open=1 the ticket alone
     PUT  /api/billing/admin/library/file?path=    stores one new file, write-once, checked by its sha256 (BILLING_ADMIN)
     PUT  /api/billing/admin/library/index         replaces the catalogue (BILLING_ADMIN, expectVersion)
     GET  /library/<document>/<file>               opens a file, for a signed-in Owner only

   AN ADDRESS PROVES NOTHING (Owners, 23 Dec 2026): a link passed on opens nothing. A browser sends no bearer when it opens a document
   in a tab, so the route behind the Owners' gate leaves a ticket in that browser: a cookie that no script can read, that goes to
   /library/ only and never along with another website's request, signed here, good for TICKET_SECONDS or until the browser closes.
   Every opening checks the signature, the end, and again that this very sign-in is one of the two BILLING_ADMINs. Without a ticket
   every address gives the same answer, before the store is touched: THE DOOR. In a browser where Haruthai or Suthep is signed in the
   door fetches the ticket and opens the document by itself; everyone else is asked to sign in.

   WHY THE SANDBOX: a document may carry scripts. Everything that can run is served with a sandbox and no origin of its own, so it
   can never read the site's storage (where the bearer is) or call the site as the Owner. The type comes from the file name here,
   never from what was uploaded. A document loads nothing beside itself either: everything it needs is inside the file.
   ========================================================================== */
import { authIdOf, loadIndex } from './auth.js';
import { requireBillingAdmin } from './billing/admin.js';

const ROOT = 'library/files/';
const INDEX = 'library/index.json';
const HISTORY = 'library/index-history/';
export const TICKET = '__Secure-siyl-library';
export const TICKET_SECONDS = 3600;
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
/* a document brings its own scripts, typefaces and pictures and loads nothing from any website, this one included. What the browser
   gives no switch for: a page may still lead itself or a new tab to an address, so only documents of the Owners' own project belong here */
export const POLICY = [
  SANDBOX, "default-src 'none'", "script-src 'unsafe-inline' 'unsafe-eval' blob: data:", "style-src 'unsafe-inline' blob: data:",
  'img-src blob: data:', 'media-src blob: data:', 'font-src blob: data:', 'connect-src blob: data:',
  'frame-src blob: data:', 'worker-src blob:', "base-uri 'none'", "form-action 'none'",
].join('; ');
/* one folder and one file name, both plain: no dot first, so neither "." nor ".." nor a hidden file is a name */
const PATH_RE = /^([a-z0-9][a-z0-9-]{0,60})\/([A-Za-z0-9_][A-Za-z0-9._-]{0,180})$/;

const extOf = (name) => (/\.([a-z0-9]+)$/i.exec(name) || [0, ''])[1].toLowerCase();
const typeOf = (ext) => PASSIVE[ext] || ACTIVE[ext] || TEXT[ext] || DOWNLOAD[ext] || null;
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const say = (body, status, headers) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...(headers || {}) } });
const plain = (text, status) => new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer' } });

async function keyOf(env) {
  if (!env.GR_TOKEN) return null;
  return crypto.subtle.importKey('raw', new TextEncoder().encode(env.GR_TOKEN), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
const message = (exp, who) => new TextEncoder().encode('siyl-library-v2|' + exp + '|' + who);
const unhex = (s) => new Uint8Array(s.match(/../g).map((x) => parseInt(x, 16)));
/* one sign-in, named by its one-way id (never the bearer), until `exp` */
export async function ticketOf(env, who, exp) {
  const key = await keyOf(env);
  return key ? exp + '.' + who + '.' + hex(await crypto.subtle.sign('HMAC', key, message(exp, who))) : null;
}
const cookieOf = (ticket) => TICKET + '=' + ticket + '; Path=/library/; Secure; HttpOnly; SameSite=Strict';
const TICKET_RE = new RegExp('(?:^|;)\\s*' + TICKET + '=(\\d{10})\\.([0-9a-f]{64})\\.([0-9a-f]{64})(?=\\s*(?:;|$))', 'g');

/* does this request come from a browser in which Haruthai or Suthep is signed in */
async function ownerOpens(request, env, origin) {
  const found = [...(request.headers.get('cookie') || '').matchAll(TICKET_RE)].filter((m) => Number(m[1]) * 1000 > Date.now()).slice(0, 3);
  const key = found.length ? await keyOf(env) : null;
  if (!key) return false;
  for (const m of found) {
    if (!await crypto.subtle.verify('HMAC', key, unhex(m[3]), message(m[1], m[2]))) continue;
    const e = (await loadIndex(env, origin, false))[m[2]];
    if (e && requireBillingAdmin({ invitationId: e.i, guestId: e.g, hosts: e.h === 1 }).ok) return true;
  }
  return false;
}

/* THE DOOR — a page of this website, the same for every address and with no part of it in it. It reads the sign-in of this browser as
   the console does and asks once for the ticket; a browser that keeps none is told so, it never runs in a circle */
const DOOR = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Documents · See You In Laos</title>
<style nonce="{nonce}">body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#F3EEE7;color:#313131;font:300 17px/1.6 "Hanken Grotesk",-apple-system,"Segoe UI",Arial,sans-serif}main{max-width:30em;padding:32px 24px;text-align:center}h1{font:400 28px/1.3 Georgia,serif;margin:0 0 .6em}a{color:inherit;display:inline-block;padding:10px 12px}</style></head>
<body><main><h1>Documents</h1><p id="say" role="status">Opening the document…</p><p id="way" hidden><a href="/invitation.html">Open your invitation</a> <a href="/admin/billing#documents">All documents</a></p></main>
<script nonce="{nonce}">(function () {
  var MARK = 'siyl.library.asked', KEEPS = 'This browser does not keep the sign-in for the documents. Please allow cookies for this website, then open the document again.', a = null, asked = [];
  function say(t) { document.getElementById('say').textContent = t; document.getElementById('way').hidden = false; }
  var ONLY = 'This document opens only for Haruthai and Suthep. Please sign in with your invitation, then open it again.';
  try { a = JSON.parse(localStorage.getItem('siyl.auth') || 'null'); asked = String(sessionStorage.getItem(MARK) || '').split(',').filter(function (t) { return Date.now() - Number(t) < 60000; }); } catch (e) { a = null; }
  if (!a || !a.bearer) { say(ONLY); return; }
  if (asked.length > 2) { say(KEEPS); return; }   /* three times within a minute: the ticket does not stay here */
  fetch('/api/billing/admin/library?open=1', { headers: { 'x-siyl-auth': a.bearer }, cache: 'no-store' }).then(function (r) {
    if (!r.ok) { say(r.status === 401 || r.status === 403 ? ONLY : 'The documents are not available just now. Please try again in a moment.'); return; }
    var mark = asked.concat(String(Date.now())).join(','), kept = '';
    try { sessionStorage.setItem(MARK, mark); kept = sessionStorage.getItem(MARK); } catch (e) { kept = ''; }
    if (kept !== mark) { say(KEEPS); return; }
    location.replace(location.pathname);
    setTimeout(function () { say('The document is on its way. A ZIP, Word or Excel file is saved to your downloads.'); }, 4000);
  }, function () { say('The server could not be reached. Please try again in a moment.'); });
})();</script></body></html>`;
function door(request) {
  const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
  return new Response(request.method === 'HEAD' ? null : DOOR.replaceAll('{nonce}', nonce), { status: 401, headers: {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY',
    'content-security-policy': "default-src 'none'; script-src 'nonce-" + nonce + "'; style-src 'nonce-" + nonce + "'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" } });
}

/* GET admin/library — a read: nothing is written; the ticket of this very sign-in goes with it */
export async function readLibrary(request, env, url, cors) {
  if (!env.DOCS) return say({ ok: false, error: 'document store unavailable' }, 503, cors);
  const ticket = await ticketOf(env, await authIdOf(request.headers.get('x-siyl-auth')), Math.floor(Date.now() / 1000) + TICKET_SECONDS);
  if (!ticket) return say({ ok: false, error: 'the documents are not enabled' }, 503, cors);
  const headers = { ...cors, 'set-cookie': cookieOf(ticket) };
  if (url.searchParams.get('open') === '1') return say({ ok: true }, 200, headers);
  let obj; try { obj = await env.DOCS.get(INDEX); } catch (e) { return say({ ok: false, error: 'document store unavailable', retry: true }, 503, cors); }
  if (!obj) return say({ ok: true, index: null, version: 0 }, 200, headers);
  let index; try { index = JSON.parse(await obj.text()); } catch (e) { return say({ ok: false, error: 'the catalogue cannot be read' }, 500, cors); }
  return say({ ok: true, index, version: Number(index.version) || 0 }, 200, headers);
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

/* GET /library/<document>/<file> */
export async function openFile(request, env, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return plain('method not allowed', 405);
  /* a browser keeps no ticket for an unencrypted page: the address goes to https first (a local stage excepted) */
  if (url.protocol === 'http:' && !/^(localhost|127\.0\.0\.1)$/.test(url.hostname)) return Response.redirect('https://' + url.host + url.pathname, 301);
  if (!await ownerOpens(request, env, url.origin)) return door(request);
  let path; try { path = decodeURIComponent(url.pathname.slice('/library/'.length)); } catch (e) { path = ''; }
  const m = PATH_RE.exec(path), folder = m && m[1], name = m && m[2], ext = m ? extOf(name) : '', type = typeOf(ext);
  if (!m || !type) return plain('Not found. Please open the document again from the admin console, Documents.', 404);
  if (!env.DOCS) return plain('The documents are not available just now.', 503);
  let obj; try { obj = request.method === 'HEAD' ? await env.DOCS.head(ROOT + folder + '/' + name) : await env.DOCS.get(ROOT + folder + '/' + name); } catch (e) { return plain('The documents are not available just now.', 503); }
  if (!obj) return plain('Not found. Please open the document again from the admin console, Documents.', 404);
  const headers = {
    'content-type': type, 'content-length': String(obj.size), 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff',
    'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer', 'cross-origin-resource-policy': 'same-origin',
    'content-disposition': (DOWNLOAD[ext] ? 'attachment' : 'inline') + '; filename="' + name + '"',
  };
  if (!PASSIVE[ext]) headers['content-security-policy'] = POLICY;
  return new Response(request.method === 'HEAD' ? null : obj.body, { status: 200, headers });
}
