import { parse } from 'dotenv';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import { createServer, loadEnv } from 'vite';
import puppeteer from 'puppeteer-core';
import config from '../vite.config.js';
import { evaluateAccess } from '../subscriptionx/worker.js';
import { routeBooks } from './api.mjs';
import { processBookPdf } from './pdf-jobs.mjs';
import { renderBookPrint } from './pdf-print.mjs';

const port = 4179;
const origins = new Set([`http://localhost:${port}`, `http://127.0.0.1:${port}`]);
const allowedPaths = /^\/(?:login|books(?:\/[a-z0-9-]+(?:\/read(?:\/[a-zA-Z0-9_-]+){0,3})?)?|admin\/books(?:\/create|\/[a-f0-9-]+\/edit)?)\/?$/;
const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>Local Books acceptance</title></head><body><div id="root"></div><script type="module" src="/booksenginex/loopback-app.jsx"></script></body></html>';

function openFixture() {
  const sql = new DatabaseSync(':memory:');
  const migrations = new URL('../subscriptionx/migrations/', import.meta.url);
  const applied = readdirSync(migrations).filter(file => /^\d{4}_.+\.sql$/.test(file)).sort();
  for (const name of applied) sql.exec(readFileSync(new URL(name, migrations), 'utf8'));
  return {
    applied,
    sql,
    prepare(statement) {
      const stmt = sql.prepare(statement);
      return { bind: (...params) => ({
        first: async () => stmt.get(...params) || null,
        all: async () => ({ results: stmt.all(...params) }),
        run: () => ({ meta: stmt.run(...params) }),
      }) };
    },
    async batch(statements) {
      sql.exec('BEGIN');
      try {
        const results = statements.map(stmt => stmt.run());
        sql.exec('COMMIT');
        return results;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

function openAssets() {
  const objects = new Map();
  return {
    async put(key, bytes, options) {
      if (options?.onlyIf?.etagDoesNotMatch === '*' && objects.has(key)) return null;
      objects.set(key, new Uint8Array(bytes));
    },
    async head(key) {
      return objects.has(key) ? { size: objects.get(key).byteLength } : null;
    },
    async get(key) {
      const bytes = objects.get(key);
      return bytes ? { size: bytes.byteLength, body: bytes, arrayBuffer: async () => bytes.slice().buffer } : null;
    },
  };
}

export function allowsRoleRead(input, method, projectId) {
  const url = new URL(input);
  if (url.href === 'https://oauth2.googleapis.com/token' && method === 'POST') return true;
  const prefix = `/v1/projects/${projectId}/databases/(default)/documents/users/`;
  return url.origin === 'https://firestore.googleapis.com' && method === 'GET' && url.pathname.startsWith(prefix) &&
    !url.search && /^[A-Za-z0-9_-]{1,128}$/.test(url.pathname.slice(prefix.length));
}

// Firebase Authentication needs the public token keys and the accounts:lookup
// call used by `verifyIdToken(token, true)`. Those endpoints are read-only for
// our purposes; every other outbound request from the acceptance process is
// refused so no hosted Firestore, R2, D1, Razorpay or Cloudflare call can slip
// through outside the explicitly restricted Firestore transport.
const authEndpoints = [
  /^https:\/\/www\.googleapis\.com\/robot\/v1\/metadata\/x509\/[A-Za-z0-9@._-]+$/,
  /^https:\/\/identitytoolkit\.googleapis\.com\/v1\/projects\/[a-z0-9-]+\/accounts(?::lookup)?$/,
  /^https:\/\/www\.googleapis\.com\/identitytoolkit\/v3\/relyingparty\/getAccountInfo$/,
  /^https:\/\/securetoken\.googleapis\.com\/v1\/token$/,
];

export function installNetworkGuard() {
  const realFetch = globalThis.fetch;
  const blocked = [];
  globalThis.fetch = (input, options) => {
    const target = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
    const requested = options?.method ?? (typeof input === 'object' && input ? input.method : undefined);
    const method = String(requested || 'GET').toUpperCase();
    if (authEndpoints.some(pattern => pattern.test(target ?? '')) && (method === 'GET' || method === 'POST')) {
      return realFetch(input, options);
    }
    blocked.push(target);
    return Promise.reject(new Error('The local Books acceptance environment blocks this outbound request'));
  };
  return { realFetch, blocked };
}

async function loadIdentity(projectId) {
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FIRESTORE_EMULATOR_HOST) throw Error('Unset the Firebase emulator variables');
  const allowlist = (process.env.INDEXX_ADMIN_UIDS || '').split(',').map(uid => uid.trim()).filter(Boolean);
  if (!allowlist.length || allowlist.some(uid => !/^[A-Za-z0-9_-]{20,128}$/.test(uid))) throw Error('Load the approved Firebase admin UID allowlist first');
  const local = parse(readFileSync(new URL('../.env.local', import.meta.url)));
  for (const key of ['FIREBASE_PROJECT_ID','FIREBASE_CLIENT_EMAIL','FIREBASE_PRIVATE_KEY']) {
    if (local[key]) process.env[key] = local[key];
  }
  if (process.env.FIREBASE_PROJECT_ID !== projectId) throw Error('The Firebase client and server projects differ');
  process.env.ONLIBRY_FIRESTORE_REST = 'true';
  const network = installNetworkGuard();
  const { auth, firestore } = await import('../lib/firebase-admin.js');
  firestore.client.fetchImpl = (input, options) => {
    if (!allowsRoleRead(input, options?.method || 'GET', projectId)) throw Error('The acceptance environment permits only Firebase role reads');
    return network.realFetch(input, { ...options, redirect: 'error', signal: AbortSignal.timeout(12000) });
  };
  const { verifyIndexXAdmin } = await import('../lib/indexx-auth.js');
  return { verifyAdmin: verifyIndexXAdmin, verifyIdentity: token => auth.verifyIdToken(token, true), allowlist, network };
}

const acceptanceConsole = process.env.ONLIBRY_ACCEPTANCE_CONSOLE === '1';
const grantablePermission = value => Number.isInteger(value) && value >= 0 && value <= 7;

async function actorHash(uid) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('books-acceptance-actor:' + uid));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('').slice(0, 12);
}

// Local, disposable acceptance tooling. Commercial rows exercise the production
// entitlement engine (`evaluateAccess` -> `evaluateBookAccess`) instead of
// replacing it, and every actor is addressed by a one-way local hash so raw
// account identifiers never enter the transcript. Nothing here can reach hosted
// D1 or R2.
async function acceptanceConsoleRoute({ request, url, fixture, response, actors, actions, shell }) {
  const readConsoleBody = async () => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error('Invalid acceptance payload');
    return parsed;
  };
  const json = (status, data) => response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(data));
  const count = (table, where = '', ...params) => {
    try { return fixture.sql.prepare(`SELECT COUNT(*) AS n FROM ${table} ${where}`).get(...params).n; } catch { return null; }
  };
  if (request.method === 'GET') {
    if (url.pathname === '/_acceptance/state') {
      return json(200, {
        migrations: fixture.applied.length,
        counts: {
          books: count('books_catalog'), published: count('books_catalog', "WHERE status='published'"),
          versions: count('books_versions'), media: count('books_media'),
          discovery: count('books_discovery'), facets: count('books_discovery_facets'),
          progress: count('books_account_progress'), activityEvents: count('books_activity_events'),
          activityDaily: count('books_activity_daily'), settings: count('books_module_settings'),
          rules: count('sub_entitlement_rules'), pdfJobs: count('books_pdf_jobs'), inbox: count('sub_admin_inbox'),
        },
        actors: [...actors.keys()],
        actions: actions.slice(-40),
        shellSession: shell,
      });
    }
    if (url.pathname === '/_acceptance/books') {
      const rows = fixture.sql.prepare(`SELECT id,slug,title,category,status,revision,published_version,reading_access,
        sale_price_paise,purchase_permissions,free_offline,updated_at,draft,metadata FROM books_catalog ORDER BY updated_at DESC`).all();
      return json(200, { books: rows.map(row => {
        let draft = {};
        try { draft = JSON.parse(row.draft); } catch { /* keep empty */ }
        const units = draft.units ?? [];
        const topics = units.flatMap(unit => unit.topics ?? []);
        const blocks = topics.flatMap(topic => topic.blocks ?? []);
        return { id: row.id, slug: row.slug, title: row.title, category: row.category, status: row.status,
          revision: row.revision, version: row.published_version, readingAccess: row.reading_access,
          pricePaise: row.sale_price_paise, permissions: row.purchase_permissions, freeOffline: row.free_offline,
          updatedAt: row.updated_at, units: units.length, topics: topics.length, blocks: blocks.length,
          blockTypes: [...new Set(blocks.map(block => block.type))],
          metadataKeys: Object.keys(JSON.parse(row.metadata || '{}')),
          versions: count('books_versions', 'WHERE book_id=?', row.id),
          activity: count('books_activity_events', 'WHERE book_id=?', row.id) };
      }) });
    }
    if (url.pathname === '/_acceptance/progress') {
      const rows = fixture.sql.prepare('SELECT uid,book_id,revision,updated_at,state FROM books_account_progress ORDER BY updated_at DESC LIMIT 50').all();
      const progress = [];
      for (const row of rows) {
        progress.push({ actor: await actorHash(row.uid), bookId: row.book_id, revision: row.revision,
          updatedAt: row.updated_at, keys: Object.keys(JSON.parse(row.state || '{}')) });
      }
      return json(200, { progress });
    }
    return json(404, { error: 'Unknown acceptance action' });
  }
  if (request.method !== 'POST') return json(405, { error: 'Method not allowed' });
  const body = await readConsoleBody();
  if (url.pathname === '/_acceptance/session') {
    shell.signedIn = body.signedIn === true;
    shell.at = new Date().toISOString();
    return json(200, { recorded: true });
  }
  const actor = typeof body.actor === 'string' && /^[0-9a-f]{12}$/.test(body.actor) && actors.has(body.actor)
    ? body.actor : typeof body.uid === 'string' && /^[A-Za-z0-9_-]{20,128}$/.test(body.uid) ? await actorHash(body.uid) : null;
  const uid = actor ? actors.get(actor) : null;
  if (!uid) return json(400, { error: 'Unknown acceptance actor' });
  if (url.pathname === '/_acceptance/grant') {
    const permissions = body.permissions ?? 1;
    if (!grantablePermission(permissions)) return json(400, { error: 'Invalid permission mask' });
    const expiresAt = body.expiresAt ?? null;
    if (expiresAt !== null && !Number.isSafeInteger(expiresAt)) return json(400, { error: 'Invalid expiry' });
    const now = Date.now();
    const id = 'acceptance-' + randomUUID();
    fixture.sql.prepare(`INSERT INTO sub_entitlement_rules
      (id,user_id,source_type,source_id,order_id,rule_version,conditions,condition_operator,excluded_content,download_scope,
       starts_at,expires_at,download_allowed,ad_free,explanation_allowed,status,created_at,updated_at,generation,book_permissions)
      VALUES (?,?,'admin_grant','local-acceptance',NULL,'local','[]','AND','[]','[]',?,?,?,0,0,'active',?,?,'fresh-1',?)`)
      .run(id, uid, now - 1000, expiresAt, permissions & 2 ? 1 : 0, now, now, permissions);
    return json(201, { actor, permissions });
  }
  if (url.pathname === '/_acceptance/revoke') {
    const result = fixture.sql.prepare("UPDATE sub_entitlement_rules SET status='revoked',updated_at=? WHERE user_id=? AND source_id='local-acceptance'").run(Date.now(), uid);
    return json(200, { revoked: Number(result.changes) });
  }
  if (url.pathname === '/_acceptance/expire') {
    const result = fixture.sql.prepare("UPDATE sub_entitlement_rules SET expires_at=?,updated_at=? WHERE user_id=? AND source_id='local-acceptance'").run(Date.now() - 1, Date.now(), uid);
    return json(200, { expired: Number(result.changes) });
  }
  if (url.pathname === '/_acceptance/clear') {
    const result = fixture.sql.prepare("DELETE FROM sub_entitlement_rules WHERE user_id=? AND source_id='local-acceptance'").run(uid);
    return json(200, { removed: Number(result.changes) });
  }
  return json(404, { error: 'Unknown acceptance action' });
}

export function isolationReport({ fixture, allowlist }) {
  return {
    database: 'in-memory sqlite (DatabaseSync :memory:)',
    migrations: fixture.applied.length,
    storage: 'in-memory asset map',
    checkout: 'disabled (checkoutAvailable forced false)',
    apiProxy: 'disabled (only /api/books is served locally, every other /api/* returns 404)',
    firestore: 'read-only documents under users/{uid} plus Firebase token endpoints',
    outbound: 'global fetch guard installed with a Firebase-auth allowlist',
    adminAllowlist: allowlist.length,
    servedOrigin: `http://localhost:${port} (bound to 127.0.0.1)`,
  };
}

async function main() {
  const publicEnv = loadEnv('development', process.cwd(), 'VITE_FIREBASE_');
  const authDomain = publicEnv.VITE_FIREBASE_AUTH_DOMAIN;
  if (!/^[a-z0-9.-]+$/i.test(authDomain ?? '') || !/^[a-z0-9-]+$/.test(publicEnv.VITE_FIREBASE_PROJECT_ID ?? '')) {
    throw Error('Firebase client configuration is missing');
  }
  const identity = await loadIdentity(publicEnv.VITE_FIREBASE_PROJECT_ID);
  const fixture = openFixture();
  const db = fixture;
  const bucket = openAssets();
  let pdfJob;
  function dispatchPdf() {
    const browserPath = process.env.ONLIBRY_MANUAL_BROWSER;
    if (pdfJob || !browserPath) return;
    pdfJob = processBookPdf({ db, bucket, render: async (book, assets) => {
      const browser = await puppeteer.launch({ executablePath: browserPath, headless: true, args: ['--no-sandbox','--disable-gpu'] });
      try { return await renderBookPrint(browser, book, assets, bucket); }
      finally { await browser.close(); }
    } }).catch(() => console.warn('Local Books PDF worker could not run')).finally(() => { pdfJob = undefined; });
  }
  const setup = config({ mode: 'development' });
  const actors = new Map();
  const actions = [];
  const shell = { signedIn: null, at: null };
  async function rememberActor(uid) {
    if (!uid) return null;
    const actor = await actorHash(uid);
    actors.set(actor, uid);
    return actor;
  }
  const guardedIdentity = {
    verifyAdmin: async request => {
      const result = await identity.verifyAdmin(request);
      await rememberActor(result?.uid);
      return result;
    },
    verifyIdentity: async token => {
      const result = await identity.verifyIdentity(token);
      await rememberActor(result?.uid);
      return result;
    },
  };
  setup.plugins.unshift({
    name: 'books-loopback-isolation',
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const origin = 'http://' + request.headers.host;
        if (!origins.has(origin) || (request.method === 'POST' && request.headers.origin !== origin)) {
          response.writeHead(403).end();
          return;
        }
        const url = new URL(request.url, origin);
        response.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
        response.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
        response.setHeader('Content-Security-Policy', `default-src 'self'; script-src 'self' 'unsafe-inline' https://apis.google.com; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://${authDomain}; frame-src https://${authDomain}; frame-ancestors 'none'; form-action 'self'`);
        if (url.pathname.startsWith('/_acceptance/')) {
          if (!acceptanceConsole) { response.writeHead(404).end(); return; }
          try {
            await acceptanceConsoleRoute({ request, url, fixture, response, actors, actions, shell });
          } catch {
            response.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'Invalid acceptance request' }));
          }
          return;
        }
        if (request.method === 'GET' && allowedPaths.test(url.pathname) && url.pathname !== '/books/offline') {
          response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(await server.transformIndexHtml(url.pathname, html));
          return;
        }
        if (url.pathname !== '/api/books') {
          if (url.pathname.startsWith('/api/') || !['GET','HEAD'].includes(request.method)) response.writeHead(404).end();
          else next();
          return;
        }
        const result = await routeBooks(new Request(url, {
          method: request.method, headers: request.headers,
          ...(request.method === 'POST' ? { body: Readable.toWeb(request), duplex: 'half' } : {}),
        }), {
          ...guardedIdentity, db, bucket, dispatchPdf, enabled: true,
          verifyAccess: async (userId, resourceId) => ({
            ...await evaluateAccess(db, { userId, resourceId, resourceType: 'book' }), checkoutAvailable: false,
          }),
        });
        actions.push({ at: new Date().toISOString(), action: url.searchParams.get('action') || 'catalog', method: request.method, status: result.status });
        if (actions.length > 300) actions.shift();
        response.writeHead(result.status, Object.fromEntries(result.headers));
        if (result.body) Readable.fromWeb(result.body).pipe(response);
        else response.end();
      });
    },
  });
  const server = await createServer({ ...setup, configFile: false, appType: 'custom',
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false } });
  await server.listen();
  const report = isolationReport({ fixture, allowlist: identity.allowlist });
  for (const [control, value] of Object.entries(report)) console.log(`[isolation] ${control}: ${value}`);
  if (acceptanceConsole) console.log('[isolation] acceptance console: enabled (loopback only, POST origin-checked)');
  console.log(`Local Books acceptance ready at http://localhost:${port}/login`);
}

if (process.argv[1]?.endsWith('loopback-acceptance.mjs')) await main();
