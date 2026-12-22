import {
  ASSET, DEVICES, ID, MAX_BYTES, MAX_SLIDES, inlineLinkId, isEligible, mediaIds, scheduleState, validateBanner, validateSettings
} from '../src/homesliderx/model.js';

const publicCache = new WeakMap();
const variableCache = new WeakMap();
const CONTENT_LIMIT = MAX_BYTES + 8192;
const deviceNames = new Set([...Object.keys(DEVICES), 'custom']);
const expires = value => value ? Date.parse(value) : 0;
const utcDay = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);
const bad = (status, message) => { throw Object.assign(new Error(message), { status }); };
const reply = (body, status = 200, cache = 'private, no-store') => Response.json(body, {
  status, headers: { 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff' }
});
function integer(value, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) bad(400, 'Invalid integer');
  return value;
}
function identifier(value) {
  if (typeof value !== 'string' || !ID.test(value)) bad(400, 'Invalid identifier');
  return value;
}
function title(value, max = 120, optional = false) {
  if (typeof value !== 'string' || value.length > max || (!optional && !value.trim())) bad(400, 'Invalid name or category');
  return value.trim();
}
async function readBody(request, max = CONTENT_LIMIT) {
  if (!/^application\/json\b/i.test(request.headers.get('Content-Type') || '')) bad(415, 'Send application/json');
  const reader = request.body?.getReader();
  if (!reader) bad(400, 'Send a JSON body');
  const decoder = new TextDecoder();
  let length = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > max) { await reader.cancel(); bad(413, 'Request is too large'); }
    text += decoder.decode(value, { stream: true });
  }
  try {
    const body = JSON.parse(text + decoder.decode());
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch { bad(400, 'Send a valid JSON object'); }
}
function banner(value, publish) {
  try { return validateBanner(value, publish); } catch (error) { bad(422, error.message); }
}
function settings(value) {
  try { return validateSettings(value); } catch (error) { bad(422, error.message); }
}
function currentVersion(row, now) {
  if (row.state !== 'active') return null;
  return row.next_version && expires(row.next_start) <= now ? row.next_version : row.live_version;
}

async function published(db, now) {
  let cache = publicCache.get(db);
  if (!cache || cache.until <= now) {
    cache = { until: now + 30_000 };
    cache.pending = db.batch([
      db.prepare('SELECT content FROM homeslider_settings WHERE id=1').bind(),
      db.prepare(`SELECT s.id,s.legacy_id,s.position,s.state,s.live_version,s.next_version,
        json_extract(n.content,'$.schedule.start') AS next_start FROM homeslider_slides s
        LEFT JOIN homeslider_versions n ON n.id=s.next_version
        WHERE s.live_version IS NOT NULL OR s.next_version IS NOT NULL ORDER BY s.position,s.id LIMIT ${MAX_SLIDES}`).bind()
    ]).then(async ([config, slides]) => {
      // Query only the active snapshots. Bundling both versions for all slides can exceed D1's result limit.
      const rows = slides.results.map(row => {
        const nextStart = expires(row.next_start);
        if (row.state === 'active' && row.next_version && nextStart > now) cache.until = Math.min(cache.until, nextStart);
        return { id: row.id, legacyId: row.legacy_id, position: row.position, state: row.state, version: currentVersion(row, now) };
      });
      const ids = rows.map(row => row.version).filter(Boolean);
      const versions = ids.length ? (await db.prepare('SELECT id,content FROM homeslider_versions WHERE id IN (SELECT value FROM json_each(?))')
        .bind(JSON.stringify(ids)).all()).results : [];
      const byId = new Map(versions.map(row => [row.id, JSON.parse(row.content)]));
      return { settings: settings(JSON.parse(config.results[0].content)), rows: rows.map(({ version, ...row }) => ({
        ...row, active: byId.has(version) ? { version, banner: byId.get(version) } : null
      })) };
    }).catch(error => {
      if (publicCache.get(db) === cache) publicCache.delete(db);
      throw error;
    });
    publicCache.set(db, cache);
  }
  return cache.pending;
}

async function getAudience(request, auth, query, needsSubscription) {
  const token = request.headers.get('Authorization');
  if (!token) return 'guest';
  if (!token.startsWith('Bearer ')) bad(401, 'Sign in again');
  let account;
  try { account = await auth(token.slice(7)); } catch { bad(401, 'Sign in again'); }
  if (!account?.uid) bad(401, 'Sign in again');
  if (!needsSubscription) return 'signed-in';
  const now = Date.now();
  const grant = await query(`SELECT 1 FROM sub_subscriptions WHERE user_id=?
    AND status IN ('active','trial','expiring_soon','cancelled') AND starts_at<=?
    AND (is_lifetime=1 OR expires_at>?) LIMIT 1`, account.uid, now, now).first();
  return grant ? 'subscriber' : 'non-subscriber';
}

const methods = {
  public: 'GET', audience: 'GET', asset: 'GET', track: 'POST', variables: 'GET',
  slides: 'GET', draft: 'GET', create: 'POST', save: 'POST', publish: 'POST', checkpoint: 'POST', order: 'POST',
  state: 'POST', delete: 'POST', history: 'GET', restore: 'POST', rollback: 'POST',
  settings: 'POST', library: 'GET', 'library-save': 'POST', 'library-delete': 'POST', analytics: 'GET', 'analytics-reset': 'POST'
};

export async function routeHomeSlider(request, { db, bucket, catalog, verifyAdmin, verifyIdentity, verifyLegacy, blocked = false }) {
  if (blocked || !db) return reply({ error: 'HomeSliderX is unavailable on this host' }, 503);
  const url = new URL(request.url);
  const action = url.searchParams.get('action') || 'public';
  const query = (sql, ...bindings) => db.prepare(sql).bind(...bindings);
  const now = Date.now();
  try {
    if (!Object.hasOwn(methods, action)) bad(404, 'Unknown HomeSliderX action');
    if (request.method !== methods[action]) bad(405, 'Method not allowed');
    if (action === 'variables') {
      const sources = { 'books.total': 'books', 'books.free': 'books', 'files.total': 'files', 'mockTests.total': 'mocks', 'quizzes.total': 'quizzes' };
      const keys = [...new Set((url.searchParams.get('keys') || '').split(','))];
      if (keys.some(key => !Object.hasOwn(sources, key))) bad(400, 'Unknown live variable');
      const cache = variableCache.get(db) || new Map();
      variableCache.set(db, cache);
      async function load(source) {
        if (source === 'books') {
          const rows = await query("SELECT COUNT(*) AS total,SUM(reading_access='free') AS free FROM books_catalog WHERE status='published'").first();
          return { 'books.total': rows.total, 'books.free': rows.free ?? 0 };
        }
        if (!catalog) return {};
        const path = { files: '/api/files?limit=1', mocks: '/api/mock-tests', quizzes: '/api/quizzes' }[source];
        const response = await catalog.fetch('https://catalog.internal' + path);
        if (!response.ok) throw new Error('Catalog unavailable');
        const data = await response.json();
        if (!data.success) throw new Error('Catalog unavailable');
        if (source === 'files') return { 'files.total': data.pagination.total };
        if (source === 'mocks') return { 'mockTests.total': data.tests.length };
        return { 'quizzes.total': data.quizzes.length };
      }
      const results = await Promise.all([...new Set(keys.map(key => sources[key]))].map(source => {
        const current = cache.get(source);
        if (current?.until > now) return current.future;
        const future = load(source).catch(() => ({}));
        cache.set(source, { until: now + 300_000, future });
        return future;
      }));
      const values = Object.assign({}, ...results);
      return reply({ values: Object.fromEntries(keys.filter(key => Object.hasOwn(values, key)).map(key => [key, values[key]])) }, 200, 'public, max-age=60');
    }
    if (action === 'public' || action === 'audience') {
      const data = await published(db, now);
      if (action === 'audience' && !request.headers.has('Authorization')) bad(401, 'Sign in again');
      const needsSubscription = data.rows.some(({ active }) => ['subscriber', 'non-subscriber'].includes(active?.banner.schedule.audience));
      const audience = action === 'audience'
        ? await getAudience(request, verifyIdentity, query, needsSubscription) : 'guest';
      const slides = data.rows.filter(({ active }) => active && isEligible(active.banner.schedule, audience, now))
        .map(({ id, position, active }) => ({ id, position, ...active }));
      const replaced = data.rows.filter(row => row.legacyId && (row.state !== 'active' || row.active)).map(row => row.legacyId);
      const hasRestricted = data.rows.some(({ active }) => active && active.banner.schedule.audience !== 'all');
      return reply({ slides, replaced, settings: data.settings, hasRestricted }, 200,
        action === 'public' ? 'public, max-age=15' : 'private, no-store');
    }
    if (action === 'asset') {
      const id = url.searchParams.get('id') || '';
      if (!ASSET.test(id) || !bucket) bad(404, 'Image unavailable');
      const data = await published(db, now);
      const live = data.rows.some(({ active }) => active && scheduleState(active.banner.schedule, now) === 'published' && mediaIds(active.banner).includes(id));
      if (!live) bad(404, 'Image unavailable');
      const record = await query('SELECT mime FROM books_media WHERE id=? AND retired=0', id).first();
      const object = record && await bucket.get('books/media/' + id);
      if (!object) bad(404, 'Image unavailable');
      return new Response(object.body, { headers: { 'Content-Type': record.mime, 'Cache-Control': 'public, max-age=300',
        'Content-Security-Policy': "sandbox; default-src 'none'", 'X-Content-Type-Options': 'nosniff' } });
    }
    if (action === 'track') {
      const origin = request.headers.get('Origin');
      if (origin && origin !== url.origin) bad(403, 'Cross-origin events are unavailable');
      const { id, events } = await readBody(request, 12000);
      identifier(id);
      if (!Array.isArray(events) || !events.length || events.length > 40) bad(400, 'Send 1–40 event counters');
      const day = utcDay(now);
      const data = await published(db, now);
      const active = new Map(data.rows.map(row => [row.id, row.active]));
      const keys = new Set();
      const values = [];
      for (const event of events) {
        if (!event || typeof event !== 'object') bad(400, 'Invalid event');
        const slide = identifier(event.slide);
        const version = active.get(slide);
        const { device, link } = event;
        if (!deviceNames.has(device) || typeof link !== 'string' || (link && !ID.test(link))) bad(400, 'Invalid event dimension');
        const impressions = integer(event.impressions, 0, 20);
        const sessions = integer(event.sessions, 0, impressions);
        const clicks = integer(event.clicks, 0, 20);
        const key = JSON.stringify([slide, device, link]);
        if (keys.has(key) || (link && impressions) || (!link && clicks)) bad(400, 'Invalid event counters');
        keys.add(key);
        if (!version || version.version !== event.version) continue;
        if (link && link !== 'banner' && !Object.values(version.banner.layouts).some(layout =>
          layout.elements.some(element => (element.id === link && element.href) ||
            element.runs?.some((run, index) => run.href && inlineLinkId(element.id, index) === link)))) continue;
        if (link === 'banner' && !version.banner.slide.href) continue;
        if (impressions || clicks) values.push([slide, device, link, impressions, sessions, clicks]);
      }
      if (!values.length) return new Response(null, { status: 204 });
      // The single transaction makes a retried batch idempotent.
      await db.batch([
        query(`INSERT INTO homeslider_analytics
          SELECT ?,json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]'),
            json_extract(value,'$[3]'),json_extract(value,'$[4]'),json_extract(value,'$[5]')
          FROM json_each(?) WHERE NOT EXISTS (SELECT 1 FROM homeslider_batches WHERE id=?)
          ON CONFLICT(day,slide_id,device,link_id) DO UPDATE SET impressions=impressions+excluded.impressions,
            sessions=sessions+excluded.sessions,clicks=clicks+excluded.clicks`, day, JSON.stringify(values), id),
        query('INSERT OR IGNORE INTO homeslider_batches VALUES (?,?)', id, day)
      ]);
      return new Response(null, { status: 204 });
    }

    const admin = await verifyAdmin({ headers: Object.fromEntries(request.headers) });
    if (!admin.allowed) bad(admin.status || 403, 'Administrator access required');
    const id = () => identifier(url.searchParams.get('id'));
    const content = async () => readBody(request);
    const changed = result => { if (!result.meta.changes) bad(409, 'Revision changed, the record is missing, or the action conflicts with its state. Reload and retry.'); };
    const updatePublic = () => publicCache.delete(db);

    if (action === 'slides') {
      const [slides, config] = await db.batch([
        query(`SELECT s.*,json_extract(l.content,'$.schedule.start') AS live_start,
          json_extract(l.content,'$.schedule.end') AS live_end,
          json_extract(n.content,'$.schedule.start') AS next_start,
          json_extract(n.content,'$.schedule.end') AS next_end FROM homeslider_slides s
          LEFT JOIN homeslider_versions l ON l.id=s.live_version LEFT JOIN homeslider_versions n ON n.id=s.next_version
          ORDER BY s.position,s.id LIMIT ${MAX_SLIDES}`),
        query('SELECT revision,content FROM homeslider_settings WHERE id=1')
      ]);
      return reply({ slides: slides.results.map(row => {
        const version = currentVersion(row, now);
        const dates = version === row.next_version ? { start: row.next_start, end: row.next_end }
          : { start: row.live_start, end: row.live_end };
        const status = row.state !== 'active' ? row.state : row.next_version && expires(row.next_start) > now
          ? 'scheduled' : version ? scheduleState(dates, now) : 'draft';
        return { id: row.id, legacyId: row.legacy_id, position: row.position, revision: row.revision, status,
          liveVersion: version || undefined, banner: JSON.parse(row.draft), updatedAt: row.updated_at };
      }), settings: settings(JSON.parse(config.results[0].content)), settingsRevision: config.results[0].revision });
    }
    if (action === 'draft') {
      const row = await query('SELECT revision,draft FROM homeslider_slides WHERE id=?', id()).first();
      if (!row) bad(404, 'Banner draft was removed. Your local edits are still in the editor.');
      return reply({ revision: row.revision, banner: JSON.parse(row.draft) });
    }
    if (action === 'create') {
      const input = await content();
      const key = crypto.randomUUID();
      const draft = banner(input.banner);
      const legacy = input.legacyId ? identifier(input.legacyId) : null;
      if (legacy && (!verifyLegacy || !await verifyLegacy(legacy))) bad(404, 'Legacy card unavailable');
      if (legacy && await query('SELECT id FROM homeslider_slides WHERE legacy_id=?', legacy).first()) bad(409, 'This legacy card already has a draft');
      const position = legacy ? integer(input.position, -10000, 10000) : null;
      const result = await query(`INSERT OR IGNORE INTO homeslider_slides (id,legacy_id,draft,position,updated_at)
        SELECT ?,?,?,COALESCE(?,(SELECT COALESCE(MAX(position),0)+1 FROM homeslider_slides)),?
        WHERE (SELECT COUNT(*) FROM homeslider_slides) < ?`, key, legacy, JSON.stringify(draft), position, now, MAX_SLIDES).run();
      changed(result);
      return reply({ id: key, revision: 1, banner: draft }, 201);
    }
    if (action === 'save') {
      const input = await content();
      const key = id();
      const draft = banner(input.banner);
      const rev = integer(input.revision, 1, 2 ** 31 - 1);
      changed(await query('UPDATE homeslider_slides SET draft=?,revision=revision+1,updated_at=? WHERE id=? AND revision=?',
        JSON.stringify(draft), now, key, rev).run());
      return reply({ revision: rev + 1 });
    }
    if (action === 'publish' || action === 'checkpoint' || action === 'restore' || action === 'rollback') {
      const key = id();
      const input = await content();
      const rev = integer(input.revision, 1, 2 ** 31 - 1);
      const row = await query('SELECT draft,revision,live_version,next_version FROM homeslider_slides WHERE id=?', key).first();
      if (!row || row.revision !== rev) bad(409, 'Draft revision changed. Reload and retry.');
      let source = row.draft;
      if (action === 'restore' || action === 'rollback') {
        const version = await query('SELECT content FROM homeslider_versions WHERE slide_id=? AND id=?',
          key, identifier(input.version)).first();
        if (!version) bad(404, 'Version unavailable');
        source = version.content;
      }
      const makeLive = action === 'publish' || action === 'rollback';
      const draft = banner(JSON.parse(source), makeLive);
      if (action === 'rollback') {
        draft.schedule.start = '';
        draft.schedule.end = '';
      }
      if (action === 'restore') {
        changed(await query('UPDATE homeslider_slides SET draft=?,revision=revision+1,updated_at=? WHERE id=? AND revision=?',
          JSON.stringify(draft), now, key, rev).run());
        return reply({ revision: rev + 1, banner: draft });
      }
      const version = crypto.randomUUID();
      const media = mediaIds(draft);
      const saved = JSON.stringify(draft);
      const scheduled = makeLive && expires(draft.schedule.start) > now;
      const insert = query(`INSERT INTO homeslider_versions (id,slide_id,content,actor,created_at)
        SELECT ?,id,?,?,? FROM homeslider_slides WHERE id=? AND revision=?
        AND NOT EXISTS (SELECT 1 FROM json_each(?) ids LEFT JOIN books_media m ON m.id=ids.value AND m.retired=0 WHERE m.id IS NULL)`,
        version, saved, admin.uid, now, key, rev, JSON.stringify(media));
      const references = query(`INSERT INTO homeslider_media_refs SELECT ?,value FROM json_each(?)
        WHERE EXISTS (SELECT 1 FROM homeslider_versions WHERE id=?)`, version, JSON.stringify(media), version);
      const promote = scheduled && row.next_version ? await query('SELECT content FROM homeslider_versions WHERE id=?', row.next_version).first() : null;
      const previous = promote && expires(JSON.parse(promote.content).schedule.start) <= now ? row.next_version : row.live_version;
      const update = makeLive
        ? query(`UPDATE homeslider_slides SET state='active',live_version=?,next_version=?,updated_at=?,revision=revision+1
          WHERE id=? AND revision=? AND EXISTS (SELECT 1 FROM homeslider_versions WHERE id=?)`,
          scheduled ? previous : version, scheduled ? version : null, now, key, rev, version)
        : query(`UPDATE homeslider_slides SET updated_at=?,revision=revision+1
          WHERE id=? AND revision=? AND EXISTS (SELECT 1 FROM homeslider_versions WHERE id=?)`, now, key, rev, version);
      const results = await db.batch([insert, references, update]);
      if (!results[0].meta.changes) bad(409, 'The revision changed or an image was retired. Reload and check the images.');
      updatePublic();
      return reply({ revision: rev + 1, version, scheduled });
    }
    if (action === 'history') {
      const before = url.searchParams.get('before');
      const cursor = before ? integer(Number(before), 1, Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER;
      const previous = before ? identifier(url.searchParams.get('previous')) : '';
      const result = await query(`SELECT id,actor,created_at FROM homeslider_versions
        WHERE slide_id=? AND (created_at<? OR (created_at=? AND id>?))
        ORDER BY created_at DESC,id LIMIT 31`, id(), cursor, cursor, previous).all();
      const versions = result.results.slice(0, 30);
      const last = versions.at(-1);
      return reply({ versions, next: result.results.length > 30 ? { before: last.created_at, previous: last.id } : null });
    }
    if (action === 'order') {
      const { ids } = await content();
      if (!Array.isArray(ids) || !ids.length || ids.length > MAX_SLIDES || new Set(ids).size !== ids.length) bad(400, 'Invalid slide order');
      ids.forEach(identifier);
      const order = JSON.stringify(ids);
      const result = await query(`UPDATE homeslider_slides SET position=(SELECT key FROM json_each(?) WHERE value=homeslider_slides.id)
        WHERE (SELECT COUNT(*) FROM homeslider_slides)=? AND
        NOT EXISTS (SELECT 1 FROM json_each(?) ids LEFT JOIN homeslider_slides s ON s.id=ids.value WHERE s.id IS NULL)`, order, ids.length, order).run();
      if (result.meta.changes !== ids.length) bad(409, 'Slide order changed. Reload and retry.');
      updatePublic();
      return reply({ saved: true });
    }
    if (action === 'state' || action === 'delete') {
      const input = await content();
      const rev = integer(input.revision, 1, 2 ** 31 - 1);
      const key = id();
      if (action === 'delete') {
        changed(await query(`DELETE FROM homeslider_slides WHERE id=? AND revision=? AND live_version IS NULL AND next_version IS NULL
          AND NOT EXISTS (SELECT 1 FROM homeslider_versions WHERE slide_id=?)`, key, rev, key).run());
      } else {
        if (!['active', 'inactive', 'archived'].includes(input.state)) bad(400, 'Invalid slide state');
        changed(await query('UPDATE homeslider_slides SET state=?,revision=revision+1,updated_at=? WHERE id=? AND revision=?',
          input.state, now, key, rev).run());
      }
      updatePublic();
      return reply({ revision: rev + 1 });
    }
    if (action === 'settings') {
      const input = await content();
      const rev = integer(input.revision, 0, 2 ** 31 - 1);
      changed(await query('UPDATE homeslider_settings SET content=?,revision=revision+1 WHERE id=1 AND revision=?',
        JSON.stringify(settings(input.settings)), rev).run());
      updatePublic();
      return reply({ revision: rev + 1 });
    }
    if (action === 'library') {
      const result = await query('SELECT * FROM homeslider_library ORDER BY category,name,id LIMIT 50').all();
      return reply({ items: result.results.map(item => ({ ...item, content: JSON.parse(item.content) })) });
    }
    if (action === 'library-save') {
      const input = await content();
      if (!['template', 'brand'].includes(input.kind)) bad(400, 'Invalid library type');
      const key = input.id ? identifier(input.id) : crypto.randomUUID();
      const saved = JSON.stringify(banner(input.content));
      const name = title(input.name);
      const category = title(input.category || '', 80, true);
      const result = input.id
        ? await query('UPDATE homeslider_library SET name=?,category=?,content=?,modified_at=? WHERE id=? AND kind=? AND modified_at=?',
          name, category, saved, now, key, input.kind, integer(input.modifiedAt, 1, Number.MAX_SAFE_INTEGER)).run()
        : await query(`INSERT INTO homeslider_library SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM homeslider_library)<50`,
          key, input.kind, name, category, saved, now).run();
      changed(result);
      return reply({ id: key });
    }
    if (action === 'library-delete') {
      const input = await content();
      changed(await query('DELETE FROM homeslider_library WHERE id=? AND modified_at=?', id(), integer(input.modifiedAt, 1, Number.MAX_SAFE_INTEGER)).run());
      return reply({ deleted: true });
    }
    if (action === 'analytics') {
      const from = url.searchParams.get('from') || utcDay(now - 29 * 86400000);
      const to = url.searchParams.get('to') || utcDay(now);
      const validDay = day => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && utcDay(Date.parse(day)) === day;
      if (!validDay(from) || !validDay(to) || from > to || Date.parse(to) - Date.parse(from) > 90 * 86400000) bad(400, 'Select a valid date range of up to 91 UTC dates');
      const result = await query(`SELECT slide_id,device,link_id,SUM(impressions) AS impressions,SUM(sessions) AS sessions,
        SUM(clicks) AS clicks FROM homeslider_analytics WHERE day BETWEEN ? AND ?
        GROUP BY slide_id,device,link_id ORDER BY slide_id,device,link_id LIMIT 2001`, from, to).all();
      return reply({ rows: result.results.slice(0, 2000), truncated: result.results.length > 2000, from, to });
    }
    if (action === 'analytics-reset') {
      if ((await content()).confirm !== 'reset') bad(400, 'Confirm analytics reset');
      await query('DELETE FROM homeslider_analytics').run();
      return reply({ reset: true });
    }
  } catch (error) {
    if (!error.status) console.error('HomeSliderX:', error.message);
    return reply({ error: error.status ? error.message : 'HomeSliderX storage is unavailable' }, error.status || 503);
  }
}
