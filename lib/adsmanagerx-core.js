import { firestore } from './firebase-admin.js';
import { verifyAdsAdminIdentity } from './adsmanagerx-auth.js';
import { validateConfig, safeConfig } from './adsmanagerx-config.js';
import { isV2Config } from '../src/adsmanagerx/config.js';

const SETTINGS = firestore.collection('adsmanagerx').doc('settings');
const PRIVATE = firestore.collection('adsmanagerx').doc('private');
const VERSIONS = firestore.collection('adsmanagerx_versions');
const ADSTERRA_CACHE = firestore.collection('adsmanagerx_status').doc('adsterra');
const ADSTERRA_API_BASE = 'https://api3.adsterratools.com/publisher';
const TOKEN_MAX = 4096;
const PUBLIC_CACHE_TTL_MS = 60_000;
const PUBLIC_CACHE_URL = 'https://adsmanagerx.internal/__cache/public-config-v1';
let publicConfigMemo = null;

function clearPublicConfigCache() {
  publicConfigMemo = null;
  const cache = globalThis.caches?.default;
  if (cache) return cache.delete(PUBLIC_CACHE_URL).catch(() => false);
  return Promise.resolve(false);
}

const readDoc = async ref => {
  const snapshot = await ref.get();
  return snapshot && typeof snapshot.data === 'function' ? snapshot.data() : null;
};

function parseJsonBody(req) {
  if (req.body === undefined || req.body === null || req.body === '') return {};
  if (typeof req.body === 'string') return JSON.parse(req.body);
  if (typeof req.body === 'object' && !Array.isArray(req.body)) return req.body;
  throw Error('Invalid request body');
}

async function resolveAdsterraToken() {
  const envToken = typeof globalThis.process?.env?.ADSTERRA_PUBLISHER_API_TOKEN === 'string'
    ? globalThis.process.env.ADSTERRA_PUBLISHER_API_TOKEN.trim()
    : '';
  if (envToken) return { token: envToken, source: 'env' };
  try {
    const stored = await readDoc(PRIVATE);
    const value = typeof stored?.adsterraApiToken === 'string' ? stored.adsterraApiToken.trim() : '';
    if (value) return { token: value, source: 'stored' };
  } catch {
    // A private-doc read failure must never lock public config reads; status
    // simply reports not configured until the backend recovers.
  }
  return { token: '', source: null };
}

function publicOptions(tokenInfo) {
  return {
    apiTokenConfigured: Boolean(tokenInfo?.token),
    apiTokenSource: tokenInfo?.token ? tokenInfo.source : null
  };
}

function applyTokenStatus(config, tokenInfo) {
  if (!config || !(config.schemaVersion >= 2) || !config.providers?.adsterra) return config;
  const options = publicOptions(tokenInfo);
  return {
    ...config,
    providers: {
      ...config.providers,
      adsterra: {
        ...config.providers.adsterra,
        apiTokenConfigured: options.apiTokenConfigured,
        apiTokenSource: options.apiTokenSource
      }
    }
  };
}

function legacyOrV2(value) {
  return Boolean(value && typeof value === 'object' && isV2Config(value));
}

function validateTokenInput(value) {
  if (typeof value !== 'string') throw Error('Invalid Adsterra API token');
  const token = value.trim();
  if (token.length < 8 || token.length > TOKEN_MAX || /\s/.test(token)) {
    throw Error('Invalid Adsterra API token');
  }
  return token;
}

async function requireAdmin(req, res) {
  const admin = await verifyAdsAdminIdentity(req);
  if (admin.status !== 200) {
    res.status(admin.status).json({ error: 'Unauthorized' });
    return null;
  }
  return admin;
}

async function readPublicConfig({ fresh = false } = {}) {
  const now = Date.now();
  if (!fresh && publicConfigMemo && publicConfigMemo.until > now) {
    return publicConfigMemo.value;
  }
  const cache = !fresh ? globalThis.caches?.default : null;
  if (cache) {
    const hit = await cache.match(PUBLIC_CACHE_URL).catch(() => null);
    if (hit) {
      try {
        const parsed = await hit.json();
        publicConfigMemo = { value: parsed, until: now + PUBLIC_CACHE_TTL_MS };
        return parsed;
      } catch {
        // Fall through to rebuild on corrupt cache entry.
      }
    }
  }
  const [stored, tokenInfo] = await Promise.all([
    readDoc(SETTINGS),
    resolveAdsterraToken()
  ]);
  const hasTokenOption = legacyOrV2(stored);
  const result = (hasTokenOption
    ? safeConfig(stored, publicOptions(tokenInfo))
    : safeConfig(stored)) || safeConfig(null);
  publicConfigMemo = { value: result, until: Date.now() + PUBLIC_CACHE_TTL_MS };
  if (cache) {
    await cache.put(
      PUBLIC_CACHE_URL,
      Response.json(result, { headers: { 'Cache-Control': 'public, max-age=60' } })
    ).catch(() => {});
  }
  return result;
}

async function saveConfig(req, res, admin) {
  let body;
  try {
    body = parseJsonBody(req);
  } catch {
    return res.status(400).json({ error: 'Invalid request body' });
  }

  const requestConfig = body && typeof body === 'object' && body.config && typeof body.config === 'object'
    ? body.config
    : body;
  const secrets = body && typeof body === 'object' && body.secrets !== undefined ? body.secrets : null;

  let config;
  try {
    config = validateConfig(requestConfig);
  } catch {
    return res.status(400).json({ error: 'Invalid configuration' });
  }

  const now = new Date().toISOString();
  const savedBy = admin.email || admin.uid || 'admin';

  if (secrets !== null) {
    if (typeof secrets !== 'object' || Array.isArray(secrets)) {
      return res.status(400).json({ error: 'Invalid secrets payload' });
    }
    if (secrets.adsterraApiToken !== undefined && secrets.adsterraApiToken !== '') {
      let token;
      try {
        token = validateTokenInput(secrets.adsterraApiToken);
      } catch (error) {
        return res.status(400).json({ error: error.message });
      }
      await PRIVATE.set({
        adsterraApiToken: token,
        updatedAt: now,
        updatedBy: savedBy
      });
    }
  }

  const tokenInfo = await resolveAdsterraToken();
  const existing = await readDoc(SETTINGS);
  const nextVersion = Math.max(0, Number(existing?.version) || 0) + 1;
  const storedConfig = applyTokenStatus(config, tokenInfo);
  const isV2 = storedConfig.schemaVersion >= 2;
  const persisted = {
    ...storedConfig,
    version: nextVersion,
    updatedAt: now,
    updatedBy: savedBy
  };

  await Promise.all([
    SETTINGS.set(persisted),
    VERSIONS.doc(`v${nextVersion}`).set({
      version: nextVersion,
      schemaVersion: isV2 ? 2 : 1,
      config: storedConfig,
      savedAt: now,
      savedBy
    })
  ]);
  await clearPublicConfigCache();

  if (isV2) {
    return res.status(200).json(safeConfig(persisted, publicOptions(tokenInfo)));
  }
  return res.status(200).json(config);
}

async function listHistory(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;
  const current = await readDoc(SETTINGS);
  const latest = Math.max(0, Number(current?.version) || 0);
  const versions = await Promise.all(
    Array.from({ length: Math.min(latest, 20) }, (_, index) => latest - index)
      .map(async version => {
        const entry = await readDoc(VERSIONS.doc(`v${version}`));
        if (!entry) return null;
        return {
          version: Number(entry.version) || version,
          savedAt: entry.savedAt || null,
          savedBy: entry.savedBy || null,
          rolledBackFrom: entry.rolledBackFrom || null,
          config: safeConfig(entry.config)
        };
      })
  );
  return res.status(200).json({
    versions: versions.filter(Boolean),
    currentVersion: latest,
    updatedAt: current?.updatedAt || null
  });
}

async function rollbackConfig(req, res) {
  const adminCheck = await requireAdmin(req, res);
  if (!adminCheck) return;
  let body;
  try {
    body = parseJsonBody(req);
  } catch {
    return res.status(400).json({ error: 'Invalid request body' });
  }
  const requested = Number(body?.version);
  if (!Number.isInteger(requested) || requested < 1) {
    return res.status(400).json({ error: 'Invalid version' });
  }
  const entry = await readDoc(VERSIONS.doc(`v${requested}`));
  if (!entry?.config) return res.status(404).json({ error: 'Version not found' });

  let restored;
  try {
    restored = validateConfig(entry.config);
  } catch {
    return res.status(409).json({ error: 'Stored version is invalid' });
  }

  const tokenInfo = await resolveAdsterraToken();
  const current = await readDoc(SETTINGS);
  const nextVersion = Math.max(0, Number(current?.version) || 0) + 1;
  const now = new Date().toISOString();
  const savedBy = adminCheck.email || adminCheck.uid || 'admin';
  const storedConfig = applyTokenStatus(restored, tokenInfo);
  const persisted = {
    ...storedConfig,
    version: nextVersion,
    updatedAt: now,
    updatedBy: savedBy
  };

  await Promise.all([
    SETTINGS.set(persisted),
    VERSIONS.doc(`v${nextVersion}`).set({
      version: nextVersion,
      schemaVersion: storedConfig.schemaVersion >= 2 ? 2 : 1,
      config: storedConfig,
      savedAt: now,
      savedBy,
      rolledBackFrom: requested
    })
  ]);
  await clearPublicConfigCache();

  return res.status(200).json({
    config: storedConfig.schemaVersion >= 2
      ? safeConfig(persisted, publicOptions(tokenInfo))
      : safeConfig(storedConfig),
    version: nextVersion,
    rolledBackFrom: requested
  });
}

function missingAdsterraInputs(config, tokenInfo) {
  const missing = [];
  if (!tokenInfo?.token) missing.push('ADSTERRA_PUBLISHER_API_TOKEN');
  const provider = config?.providers?.adsterra || {};
  if (!provider.publisherId) missing.push('providers.adsterra.publisherId');
  if (!provider.domain) missing.push('providers.adsterra.domain');
  const units = Object.keys(provider.units || {});
  if (!units.length) missing.push('providers.adsterra.units');
  return { missing, units };
}

async function adsterraStatus(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;
  const [stored, tokenInfo, cache] = await Promise.all([
    readDoc(SETTINGS),
    resolveAdsterraToken(),
    readDoc(ADSTERRA_CACHE).catch(() => null)
  ]);
  const config = stored ? safeConfig(stored, publicOptions(tokenInfo)) : null;
  const provider = config?.providers?.adsterra || null;
  const { missing, units } = missingAdsterraInputs(config, tokenInfo);
  return res.status(200).json({
    configured: Boolean(tokenInfo?.token),
    source: tokenInfo?.source || null,
    publisherId: provider?.publisherId || '',
    domain: provider?.domain || '',
    enabled: provider?.enabled === true,
    unitIds: units,
    missing,
    lastSync: cache || null
  });
}

function parseDomainsCsv(text) {
  const lines = String(text || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean).slice(0, 1000);
  const domains = [];
  for (const line of lines) {
    const cells = line.split(',').map(cell => cell.trim().replace(/^"|"$/g, ''));
    for (const cell of cells) {
      const value = cell.toLowerCase();
      if (/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(value)) {
        if (!domains.includes(value)) domains.push(value);
        break;
      }
    }
  }
  return { domains: domains.slice(0, 200), lineCount: lines.length };
}

async function fetchAdsterra(token, path) {
  const response = await fetch(ADSTERRA_API_BASE + path, {
    method: 'GET',
    headers: {
      'X-API-Key': token,
      Accept: 'application/json, text/csv;q=0.9, */*;q=0.5'
    },
    redirect: 'error',
    signal: AbortSignal.timeout(12000)
  });
  const text = await response.text();
  if (response.status === 401 || response.status === 403) {
    return { ok: false, status: response.status, error: 'Adsterra rejected the API token', text: '' };
  }
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      error: response.status === 404 || response.status === 405 || response.status === 422
        ? `Adsterra request was rejected (${response.status})`
        : `Adsterra API unavailable (${response.status})`,
      text: ''
    };
  }
  return { ok: true, status: response.status, text };
}

async function syncAdsterra(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;
  const [tokenInfo, stored] = await Promise.all([resolveAdsterraToken(), readDoc(SETTINGS)]);
  if (!tokenInfo.token) return res.status(400).json({ error: 'Adsterra API token is not configured' });
  let upstream;
  try {
    upstream = await fetchAdsterra(tokenInfo.token, '/domains.csv');
  } catch {
    return res.status(502).json({ error: 'Could not reach Adsterra' });
  }
  if (!upstream.ok) return res.status(502).json({ error: upstream.error, status: upstream.status });
  const parsed = parseDomainsCsv(upstream.text);
  const config = stored ? safeConfig(stored, publicOptions(tokenInfo)) : null;
  const configuredDomain = String(config?.providers?.adsterra?.domain || '').toLowerCase().replace(/^www\./, '');
  const domainMatched = Boolean(configuredDomain) && parsed.domains.includes(configuredDomain);
  const snapshot = {
    lastSyncAt: new Date().toISOString(),
    source: tokenInfo.source,
    domainCount: parsed.domains.length,
    configuredDomain: configuredDomain || null,
    domainMatched,
    domains: parsed.domains.slice(0, 100),
    checkedBy: admin.email || admin.uid || 'admin'
  };
  try {
    await ADSTERRA_CACHE.set(snapshot);
  } catch {
    // Cache failure must not invalidate a successful verification.
  }
  return res.status(200).json({ ok: true, ...snapshot });
}

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

async function adsterraStats(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;
  const [tokenInfo, stored] = await Promise.all([resolveAdsterraToken(), readDoc(SETTINGS)]);
  if (!tokenInfo.token) return res.status(400).json({ error: 'Adsterra API token is not configured' });
  const config = stored ? safeConfig(stored, publicOptions(tokenInfo)) : null;
  const provider = config?.providers?.adsterra || {};
  const query = req.query || {};
  const domain = String(query.domain || provider.domain || '').trim().toLowerCase();
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(domain)) {
    return res.status(400).json({ error: 'Configure or supply an Adsterra domain first' });
  }
  let startDate;
  let finishDate;
  if (typeof query.start_date === 'string' && typeof query.finish_date === 'string') {
    const start = Date.parse(query.start_date);
    const finish = Date.parse(query.finish_date);
    if (!Number.isFinite(start) || !Number.isFinite(finish) || start > finish) {
      return res.status(400).json({ error: 'Invalid Adsterra date range' });
    }
    startDate = isoDate(new Date(start));
    finishDate = isoDate(new Date(finish));
  } else {
    const days = Math.max(1, Math.min(90, Number(query.days) || 7));
    const finish = new Date();
    const start = new Date(finish.getTime() - (days - 1) * 86400000);
    startDate = isoDate(start);
    finishDate = isoDate(finish);
  }
  const params = new URLSearchParams({
    domain,
    start_date: startDate,
    finish_date: finishDate
  });
  for (const key of ['placement', 'group_by', 'country']) {
    const value = query[key];
    if (value === undefined || value === null || value === '') continue;
    if (typeof value !== 'string' || !/^[A-Za-z0-9_,-]{1,120}$/.test(value)) {
      return res.status(400).json({ error: `Invalid Adsterra ${key}` });
    }
    params.set(key, value);
  }
  let upstream;
  try {
    upstream = await fetchAdsterra(tokenInfo.token, '/stats.json?' + params.toString());
  } catch {
    return res.status(502).json({ error: 'Could not reach Adsterra' });
  }
  if (!upstream.ok) return res.status(502).json({ error: upstream.error, status: upstream.status });
  let data;
  try {
    data = JSON.parse(upstream.text);
  } catch {
    return res.status(502).json({ error: 'Adsterra returned an unexpected response' });
  }
  return res.status(200).json({
    ok: true,
    domain,
    start_date: startDate,
    finish_date: finishDate,
    data
  });
}

async function clearAdsterraToken(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;
  const now = new Date().toISOString();
  const savedBy = admin.email || admin.uid || 'admin';
  await PRIVATE.set({
    adsterraApiToken: '',
    updatedAt: now,
    updatedBy: savedBy
  });
  const tokenInfo = await resolveAdsterraToken();
  const existing = await readDoc(SETTINGS);
  if (existing && isV2Config(existing)) {
    const updated = applyTokenStatus(existing, tokenInfo);
    await SETTINGS.set(updated);
  }
  await clearPublicConfigCache();
  return res.status(200).json({
    success: true,
    ...publicOptions(tokenInfo)
  });
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const action = typeof req.query?.action === 'string' ? req.query.action : '';
  try {
    if (req.method === 'GET') {
      if (!action || action === 'config') {
        const fresh = req.query?.fresh === '1' || Boolean(req.headers?.authorization);
        const payload = await readPublicConfig({ fresh });
        if (!fresh) {
          res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
        }
        return res.status(200).json(payload);
      }
      if (action === 'history') return await listHistory(req, res);
      if (action === 'adsterra-status') return await adsterraStatus(req, res);
      if (action === 'adsterra-stats') return await adsterraStats(req, res);
      return res.status(400).json({ error: 'Unknown action' });
    }
    if (req.method === 'PUT') {
      if (action && action !== 'save') return res.status(400).json({ error: 'Unknown action' });
      const admin = await requireAdmin(req, res);
      if (!admin) return;
      return await saveConfig(req, res, admin);
    }
    if (req.method === 'POST') {
      if (action === 'rollback') return await rollbackConfig(req, res);
      if (action === 'clear-adsterra-token') return await clearAdsterraToken(req, res);
      if (action === 'sync-adsterra') return await syncAdsterra(req, res);
      return res.status(400).json({ error: 'Unknown action' });
    }
    res.setHeader('Allow', 'GET, PUT, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (error) {
    console.error('AdsManagerX error:', error.stack || error.message);
    return res.status(503).json({ error: 'Settings unavailable' });
  }
}
