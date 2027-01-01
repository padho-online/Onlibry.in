import { filePurchasePrice } from '../lib/content-price.js';

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const order = 'pinned DESC,featured DESC,position ASC,name COLLATE NOCASE,id';
const fileOrder = {
  manual: 'm.position,f.name COLLATE NOCASE,f.id',
  name: 'f.name COLLATE NOCASE,f.id',
  newest: 'f.created_at DESC,f.id',
  price: 'CASE WHEN f.is_premium=0 THEN 0 ELSE f.price END,f.name COLLATE NOCASE,f.id'
};
const fields = ['slug','name','description','category','parent_id','mode','match_mode','access_filter',
  'published','featured','pinned','position','thumbnail','icon','accent','seo_title','seo_description'];
const str = (value, length) => typeof value === 'string' ? value.trim().slice(0, length) : '';
const pageOf = url => Math.max(1, Math.min(1000, Number.parseInt(url.searchParams.get('page'), 10) || 1));
const all = async (db, sql, ...params) => (await db.prepare(sql).bind(...params).all()).results;
const first = (db, sql, ...params) => db.prepare(sql).bind(...params).first();
const prepare = (db, sql, ...params) => db.prepare(sql).bind(...params);
const unique = values => [...new Set(values)];
const publicFile = row => ({
  id: row.id, name: row.name, tags: row.tags || '', category: row.category || '',
  price: filePurchasePrice(row), createdAt: row.created_at,
  access: row.is_premium === 0 ? 'free' : filePurchasePrice(row) > 0 ? 'paid' : 'unavailable'
});
const publicCollection = ({ revision, ...row }) => row;

function inputError(message, status = 400) {
  return Object.assign(Error(message), { status });
}

function tokens(value) {
  const parts = (Array.isArray(value) ? value : [value]).flatMap(item =>
    typeof item === 'string' ? item.split(/[,\t\r\n]+/) : []);
  return parts.map(item => item.trim()).filter(Boolean);
}

async function normalizeTags(db, groups) {
  const raw = groups.flatMap((group,index) => {
    const values = unique(tokens(group).map(tag => tag.toLowerCase().replaceAll('.', '').replaceAll('-', ' ').replace(/\s+/g,' ').trim()));
    if (values.length > 40 || values.some(tag => tag.length > 120)) throw inputError('Use up to 40 tags per field');
    return values.filter(Boolean).map(tag => ({tag,index}));
  });
  if (!raw.length) return groups.map(() => []);
  const rows = await all(db,`SELECT DISTINCT json_extract(j.value,'$.index') AS position,
    COALESCE(a.canonical,json_extract(j.value,'$.tag')) AS tag FROM json_each(?) j
    LEFT JOIN file_collection_tag_aliases a ON a.alias=json_extract(j.value,'$.tag') ORDER BY tag`,JSON.stringify(raw));
  return groups.map((_,index) => rows.filter(row => row.position === index).map(row => row.tag));
}

async function draftFrom(db, body) {
  const name = str(body.name, 140);
  const slug = str(body.slug, 120);
  const mode = body.mode || 'manual';
  const match = body.match_mode || 'all';
  const access = body.access_filter || 'all';
  if (!name || !slugPattern.test(slug)) throw inputError('Enter a name and a lowercase URL slug');
  if (!['manual','dynamic','hybrid'].includes(mode) || !['any','all'].includes(match) ||
      !['all','free','paid'].includes(access)) throw inputError('Invalid collection rules');
  const ids = mode === 'dynamic' ? [] : tokens(body.include_ids);
  const excluded = unique(tokens(body.exclude_ids));
  if (ids.length > 500 || excluded.length > 500 || [...ids,...excluded].some(id => id.length > 160)) {
    throw inputError('Use up to 500 valid file IDs per field');
  }
  const thumbnail = str(body.thumbnail, 500);
  if (thumbnail && !/^https:\/\/[^\s]+$/.test(thumbnail)) throw inputError('Use an HTTPS thumbnail URL');
  const [include, require, exclude] = await normalizeTags(db,[
    mode === 'manual' ? [] : body.include_tags, mode === 'manual' ? [] : body.required_tags, body.exclude_tags
  ]);
  if (mode !== 'manual' && !include.length && !require.length) {
    throw inputError('Dynamic rules need at least one include or required tag');
  }
  return {
    row: { slug, name, mode, match_mode: match, access_filter: access, thumbnail,
      description: str(body.description, 1800), category: str(body.category, 120),
      parent_id: str(body.parent_id, 80) || null, icon: str(body.icon, 32), accent: str(body.accent, 32),
      seo_title: str(body.seo_title, 140), seo_description: str(body.seo_description, 320),
      position: Math.max(-9999, Math.min(9999, Math.trunc(Number(body.position) || 0))),
      published: Number(body.published === true), featured: Number(body.featured === true), pinned: Number(body.pinned === true)
    },
    ids: unique(ids), excluded, include, require, exclude, duplicates: ids.length - unique(ids).length
  };
}

// selected, explicit_files and rules let preview run the same query entirely
// in memory through JSON bindings. Public requests use indexed references.
function membersSql(source) {
  return `WITH ${source},
    rule_counts AS (
      SELECT collection_id,
        COUNT(CASE WHEN kind='include' THEN 1 END) AS inc_cnt,
        COUNT(CASE WHEN kind='require' THEN 1 END) AS req_cnt
      FROM rules GROUP BY collection_id
    ),
    dynamic AS (
      SELECT c.id AS collection_id,t.file_id,COUNT(CASE WHEN r.kind='include' THEN 1 END) AS wanted,
        COUNT(CASE WHEN r.kind='require' THEN 1 END) AS required
      FROM selected c JOIN rules r ON r.collection_id=c.id AND r.kind IN ('include','require')
      JOIN file_collection_indexed_tags t ON t.tag=r.tag
      WHERE c.mode<>'manual' GROUP BY c.id,t.file_id
    ),
    candidates AS (
      SELECT collection_id,file_id,position FROM explicit_files WHERE excluded=0
      UNION ALL
      SELECT d.collection_id,d.file_id,500 FROM dynamic d
      JOIN selected c ON c.id=d.collection_id
      LEFT JOIN rule_counts rc ON rc.collection_id=c.id
      WHERE d.required=COALESCE(rc.req_cnt,0)
        AND (c.match_mode='all' AND d.wanted=COALESCE(rc.inc_cnt,0)
          OR c.match_mode='any' AND (d.wanted>0 OR COALESCE(rc.inc_cnt,0)=0))
    ),
    members AS (
      SELECT a.collection_id,a.file_id,MIN(a.position) AS position,
        MAX(f.is_premium) AS is_premium,MAX(f.price) AS price
      FROM candidates a JOIN selected c ON c.id=a.collection_id JOIN files f ON f.id=a.file_id
      WHERE f.show_on_website=1 AND f.status='active'
        AND (c.access_filter='all' OR c.access_filter='free' AND f.is_premium=0
          OR c.access_filter='paid' AND f.is_premium=1 AND f.price>0 AND typeof(f.price) IN ('integer','real'))
        AND NOT EXISTS(SELECT 1 FROM explicit_files x WHERE x.collection_id=c.id AND x.file_id=f.id AND x.excluded=1)
        AND NOT EXISTS(SELECT 1 FROM rules r JOIN file_collection_indexed_tags t ON t.tag=r.tag AND t.file_id=f.id
          WHERE r.collection_id=c.id AND r.kind='exclude')
      GROUP BY a.collection_id,a.file_id
    )`;
}

function storedMembers(selection) {
  return membersSql(`selected AS (${selection}),
    explicit_files AS (SELECT f.* FROM selected c JOIN file_collection_files f ON f.collection_id=c.id),
    rules AS (SELECT t.* FROM selected c JOIN file_collection_tags t ON t.collection_id=c.id)`);
}

const countsSql = `SELECT c.*,COUNT(m.file_id) AS total,
  COUNT(CASE WHEN m.is_premium=0 THEN 1 END) AS free,
  COUNT(CASE WHEN m.is_premium=1 AND m.price>0 AND typeof(m.price) IN ('integer','real') THEN 1 END) AS paid
  FROM selected c LEFT JOIN members m ON m.collection_id=c.id
  GROUP BY c.id`;

async function preview(db, draft) {
  const refs = unique([...draft.ids,...draft.excluded]);
  const ruleRows = [['include',draft.include],['require',draft.require],['exclude',draft.exclude]]
    .flatMap(([kind,tags]) => tags.map(tag => ({tag,kind})));
  const files = [...draft.ids.map((id,position) => ({id,position,excluded:0})),
    ...draft.excluded.map(id => ({id,position:0,excluded:1}))];
  const sql = membersSql(`selected AS (SELECT 'preview' AS id, ? AS mode, ? AS match_mode, ? AS access_filter),
    explicit_files AS (SELECT 'preview' AS collection_id,json_extract(value,'$.id') AS file_id,
      json_extract(value,'$.position') AS position,json_extract(value,'$.excluded') AS excluded FROM json_each(?)),
    rules AS (SELECT 'preview' AS collection_id,json_extract(value,'$.tag') AS tag,
      json_extract(value,'$.kind') AS kind FROM json_each(?))`);
  const args = [draft.row.mode,draft.row.match_mode,draft.row.access_filter,JSON.stringify(files),JSON.stringify(ruleRows)];
  const [counts, examples, references] = await db.batch([
    prepare(db, sql + countsSql, ...args),
    prepare(db, sql + 'SELECT f.* FROM members m JOIN files f ON f.id=m.file_id ORDER BY '+fileOrder.manual+' LIMIT 50', ...args),
    prepare(db,`SELECT id,name,is_premium,price,show_on_website,status FROM files
      WHERE id IN (SELECT value FROM json_each(?))`,JSON.stringify(refs))
  ]);
  const rows = references.results;
  const records = new Set(rows.map(row => row.id));
  const [summary] = counts.results;
  return { total: summary.total, free: summary.free, paid: summary.paid, files: examples.results.map(publicFile),
    invalid: refs.filter(id => !records.has(id)), duplicates: draft.duplicates,
    hidden: rows.filter(row => row.show_on_website !== 1 || row.status !== 'active').map(publicFile) };
}

async function prepareSave(db, body, draft) {
  const id = str(body.id,80) || crypto.randomUUID();
  const previous = body.id ? await first(db,'SELECT revision FROM file_collections WHERE id=?',id) : null;
  if (body.id && !previous) throw inputError('Collection no longer exists',404);
  if (previous && previous.revision !== body.revision) throw inputError('Collection changed. Reload and try again.',409);
  const conflicts = await first(db,'SELECT id FROM file_collections WHERE slug=? AND id<>?',draft.row.slug,id);
  if (conflicts) throw inputError('This collection URL already exists',409);
  const refs = unique([...draft.ids,...draft.excluded]);
  if (refs.length) {
    const valid = await first(db,'SELECT COUNT(*) AS total FROM files WHERE id IN (SELECT value FROM json_each(?))',JSON.stringify(refs));
    if (valid.total !== refs.length) throw inputError('Preview and remove invalid file IDs before saving');
  }

  const rev = crypto.randomUUID();
  const timestamp = new Date().toISOString();
  const args = [...fields.map(key => draft.row[key]),rev,timestamp];
  // The recursive condition runs inside the mutation. Concurrent parent edits
  // cannot pass validation against an earlier parent tree.
  const cycleTest = `NOT EXISTS(WITH RECURSIVE chain(id) AS (
    SELECT ? UNION SELECT c.parent_id FROM file_collections c JOIN chain ON chain.id=c.id WHERE c.parent_id IS NOT NULL
  ) SELECT 1 FROM chain WHERE id=?)`;
  const change = previous
    ? prepare(db,`UPDATE file_collections SET ${[...fields,'revision','updated_at'].map(field => field+'=?')}
      WHERE id=? AND revision=? AND ${cycleTest}`,...args,id,previous.revision,draft.row.parent_id,id)
    : prepare(db,`INSERT INTO file_collections (${[...fields,'revision','updated_at','id','created_at']})
      SELECT ${[...args,id,timestamp].map(() => '?')} WHERE ${cycleTest}`,...args,id,timestamp,draft.row.parent_id,id);
  const guard = 'EXISTS(SELECT 1 FROM file_collections WHERE id=? AND revision=?)';
  const operations = [change,
    prepare(db,`DELETE FROM file_collection_files WHERE collection_id=? AND ${guard}`,id,id,rev),
    prepare(db,`DELETE FROM file_collection_tags WHERE collection_id=? AND ${guard}`,id,id,rev)
  ];
  for (const [excluded, ids] of [[0,draft.ids],[1,draft.excluded]]) {
    operations.push(prepare(db,`INSERT INTO file_collection_files
      SELECT ?,value,?,CAST(key AS INTEGER) FROM json_each(?) WHERE ${guard}`,id,excluded,JSON.stringify(ids),id,rev));
  }
  for (const [kind,tags] of [['include',draft.include],['require',draft.require],['exclude',draft.exclude]]) {
    operations.push(prepare(db,`INSERT INTO file_collection_tags
      SELECT ?,value,? FROM json_each(?) WHERE ${guard}`,id,kind,JSON.stringify(tags),id,rev));
  }
  return { outcome:{id,revision:rev,slug:draft.row.slug}, operations };
}

async function hasMaterializedTables(db) {
  try {
    const row = await first(db, "SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name='file_collection_counts'");
    return Boolean(row?.ok);
  } catch {
    return false;
  }
}

export async function refreshCollectionMembership(db, collectionId) {
  if (!(await hasMaterializedTables(db))) return false;
  const source = storedMembers('SELECT * FROM file_collections WHERE id=?');
  const [counts, memberRows] = await Promise.all([
    first(db, source + countsSql, collectionId),
    all(db, source + 'SELECT collection_id, file_id, position FROM members', collectionId),
  ]);
  if (!counts) return false;
  const now = new Date().toISOString();
  const ops = [
    prepare(db, 'DELETE FROM file_collection_membership WHERE collection_id=?', collectionId),
    prepare(db, `INSERT INTO file_collection_counts(collection_id, total, free, paid, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(collection_id) DO UPDATE SET total=excluded.total, free=excluded.free, paid=excluded.paid, updated_at=excluded.updated_at`,
      collectionId, counts.total || 0, counts.free || 0, counts.paid || 0, now),
  ];
  for (let i = 0; i < memberRows.length; i += 50) {
    const chunk = memberRows.slice(i, i + 50);
    ops.push(prepare(db, `INSERT OR REPLACE INTO file_collection_membership(collection_id, file_id, position)
      SELECT ?, json_extract(value, '$.file_id'), json_extract(value, '$.position') FROM json_each(?)`,
      collectionId, JSON.stringify(chunk)));
  }
  await db.batch(ops);
  return true;
}

export async function findAffectedCollectionsForFile(db, fileId, extraTags = []) {
  if (!fileId || !(await hasMaterializedTables(db))) return [];
  const normalizedTags = unique(tokens(extraTags).map(tag => tag.toLowerCase().replaceAll('.', '').replaceAll('-', ' ').replace(/\s+/g, ' ').trim()).filter(Boolean));
  const affected = await all(db, `
    SELECT DISTINCT collection_id FROM (
      SELECT collection_id FROM file_collection_files WHERE file_id = ?
      UNION
      SELECT collection_id FROM file_collection_membership WHERE file_id = ?
      UNION
      SELECT t.collection_id FROM file_collection_tags t
      WHERE t.tag IN (
        SELECT tag FROM file_collection_indexed_tags WHERE file_id = ?
        UNION
        SELECT value FROM json_each(?)
      )
    ) LIMIT 100`, fileId, fileId, fileId, JSON.stringify(normalizedTags));
  return affected.map(row => row.collection_id);
}

export async function refreshCollectionIds(db, collectionIds = []) {
  if (!collectionIds.length || !(await hasMaterializedTables(db))) return 0;
  let refreshed = 0;
  for (const cid of unique(collectionIds)) {
    try {
      if (await refreshCollectionMembership(db, cid)) refreshed += 1;
    } catch {
      // Clear stale materialized count so reads safely fall back to CTE.
      await prepare(db, 'DELETE FROM file_collection_counts WHERE collection_id=?', cid).run().catch(() => {});
    }
  }
  return refreshed;
}

export async function refreshCollectionsForFile(db, fileId, extraTags = []) {
  const ids = await findAffectedCollectionsForFile(db, fileId, extraTags);
  return refreshCollectionIds(db, ids);
}

export async function backfillCollections(db, { cursor = '', limit = 5 } = {}) {
  if (!(await hasMaterializedTables(db))) return { processed: 0, nextCursor: null, done: true, skipped: true };
  const cap = Math.max(1, Math.min(20, Number(limit) || 5));
  const rows = await all(db, 'SELECT id FROM file_collections WHERE id > ? ORDER BY id ASC LIMIT ?', cursor, cap + 1);
  const hasMore = rows.length > cap;
  const batch = hasMore ? rows.slice(0, cap) : rows;
  for (const row of batch) {
    await refreshCollectionMembership(db, row.id);
  }
  return {
    processed: batch.length,
    nextCursor: hasMore && batch.length ? batch[batch.length - 1].id : null,
    done: !hasMore,
  };
}

export async function verifyCollectionEquivalence(db, collectionId) {
  if (!(await hasMaterializedTables(db))) return { ok: false, reason: 'not_migrated' };
  const source = storedMembers('SELECT * FROM file_collections WHERE id=?');
  const [liveCounts, matCounts, liveMembers, matMembers] = await Promise.all([
    first(db, source + countsSql, collectionId),
    first(db, 'SELECT total, free, paid FROM file_collection_counts WHERE collection_id=?', collectionId),
    all(db, source + 'SELECT file_id, position FROM members ORDER BY file_id', collectionId),
    all(db, 'SELECT file_id, position FROM file_collection_membership WHERE collection_id=? ORDER BY file_id', collectionId),
  ]);
  if (!liveCounts || !matCounts) return { ok: false, reason: 'missing_row' };
  const countsMatch = liveCounts.total === matCounts.total && liveCounts.free === matCounts.free && liveCounts.paid === matCounts.paid;
  const membersMatch = liveMembers.length === matMembers.length && liveMembers.every((row, i) =>
    row.file_id === matMembers[i].file_id && row.position === matMembers[i].position);
  return { ok: countsMatch && membersMatch, countsMatch, membersMatch, liveTotal: liveCounts.total, matTotal: matCounts.total };
}

async function save(db,body) {
  const { outcome, operations } = await prepareSave(db,body,await draftFrom(db,body));
  const [result] = await db.batch(operations);
  if (!result.meta?.changes) throw inputError('Parent relationship or revision is invalid. Reload and try again.',409);
  await refreshCollectionMembership(db, outcome.id);
  return outcome;
}

async function bulk(db, body) {
  if (!Array.isArray(body.rows) || !body.rows.length || body.rows.length > 10) {
    throw inputError('Import between 1 and 10 collections per batch');
  }
  const prepared = [];
  const results = [];
  const slugs = new Set();
  for (const [index,input] of body.rows.entries()) {
    try {
      if (!input || typeof input !== 'object' || input.id || input.parent_id) {
        throw inputError('Bulk import creates new collections. Assign parents after import.');
      }
      const draft = await draftFrom(db,input);
      if (slugs.has(draft.row.slug)) throw inputError('This URL appears twice in the import');
      slugs.add(draft.row.slug);
      const plan = await prepareSave(db,input,draft);
      const check = body.commit === true ? null : await preview(db,draft);
      results.push({row:index+1,slug:draft.row.slug,...(check ? {
        total:check.total,free:check.free,paid:check.paid,duplicates:check.duplicates,hidden:check.hidden.length
      } : {})});
      prepared.push(plan);
    } catch (error) {
      if (!error.status) throw error;
      results.push({row:index+1,error:error.message});
    }
  }
  if (body.commit !== true || results.some(row => row.error)) return {rows:results,saved:0};
  await db.batch(prepared.flatMap(item => item.operations));
  for (const item of prepared) await refreshCollectionMembership(db, item.outcome.id);
  return {rows:results,saved:prepared.length};
}

async function index(db, url, admin) {
  const size = 24;
  const page = pageOf(url);
  const search = str(url.searchParams.get('q'),120);
  const category = str(url.searchParams.get('category'),120);
  const ids = (url.searchParams.get('ids') || '').split(',').filter(id => /^[a-z0-9-]{1,80}$/.test(id)).slice(0,24);
  const where = `(? OR published=1) AND (?='' OR category=? COLLATE NOCASE)
    AND (?=0 OR id IN (SELECT value FROM json_each(?)))
    AND (?='' OR instr(lower(name || ' ' || description || ' ' || category),lower(?))>0 OR EXISTS(
      SELECT 1 FROM file_collection_tags t WHERE collection_id=file_collections.id AND tag=lower(?)
    ))`;
  const args = [Number(admin),category,category,ids.length,JSON.stringify(ids),search,search,search];
  const materialized = await hasMaterializedTables(db);
  let collections = [];
  if (materialized) {
    const fastRows = await all(db, `SELECT c.*, cc.total, cc.free, cc.paid, (cc.collection_id IS NOT NULL) AS has_mat
      FROM file_collections c LEFT JOIN file_collection_counts cc ON cc.collection_id = c.id
      WHERE ${where.replaceAll('file_collections.', 'c.')} ORDER BY ${order} LIMIT ? OFFSET ?`,
      ...args, size + 1, (page - 1) * size);
    const missingIds = fastRows.filter(row => !row.has_mat).map(row => row.id);
    if (missingIds.length) {
      const computed = await all(db, storedMembers('SELECT * FROM file_collections WHERE id IN (SELECT value FROM json_each(?))') + countsSql, JSON.stringify(missingIds));
      const byId = new Map(computed.map(row => [row.id, row]));
      collections = fastRows.map(({ has_mat, ...row }) => has_mat ? row : (byId.get(row.id) || { ...row, total: 0, free: 0, paid: 0 }));
    } else {
      collections = fastRows.map(({ has_mat, ...row }) => row);
    }
  } else {
    const selection = `SELECT * FROM file_collections WHERE ${where} ORDER BY ${order} LIMIT ? OFFSET ?`;
    collections = await all(db, storedMembers(selection)+countsSql+` ORDER BY ${order}`, ...args,size+1,(page-1)*size);
  }
  const tags = collections.length ? await all(db,`SELECT collection_id,group_concat(tag) AS tags FROM file_collection_tags
    WHERE kind IN ('include','require') AND collection_id IN (SELECT value FROM json_each(?)) GROUP BY collection_id`,
    JSON.stringify(collections.map(collection => collection.id))) : [];
  const tagsById = new Map(tags.map(row => [row.collection_id,row.tags]));
  const standalone = search && !admin ? await all(db,
    (materialized
      ? `SELECT f.* FROM files f WHERE f.show_on_website=1 AND f.status='active'
          AND instr(lower(f.name || ' ' || COALESCE(f.tags,'')), lower(?))>0
          AND NOT EXISTS (SELECT 1 FROM file_collection_membership m JOIN file_collections c ON c.id=m.collection_id WHERE m.file_id=f.id AND ${where.replaceAll('file_collections.', 'c.')})`
      : storedMembers(`SELECT * FROM file_collections WHERE ${where}`) + `
        SELECT f.* FROM files f WHERE f.show_on_website=1 AND f.status='active'
          AND instr(lower(f.name || ' ' || COALESCE(f.tags,'')), lower(?))>0
          AND NOT EXISTS (SELECT 1 FROM members m WHERE m.file_id=f.id)`) + `
    ORDER BY CASE WHEN instr(lower(f.name),lower(?))>0 THEN 0 ELSE 1 END,f.name COLLATE NOCASE,f.id LIMIT 8`,
    ...(materialized ? [search, ...args, search] : [...args, search, search])) : [];
  return { collections: collections.slice(0,size).map(row => ({
      ...(admin ? row : publicCollection(row)), tags:tagsById.get(row.id) || ''
    })),
    standalone: standalone.map(publicFile), page, next: collections.length > size };
}

async function detail(db, url, slug) {
  if (!slugPattern.test(slug)) throw inputError('Collection not found',404);
  const materialized = await hasMaterializedTables(db);
  let collection = null;
  let useMaterialized = false;
  if (materialized) {
    const fast = await first(db, `SELECT c.*, cc.total, cc.free, cc.paid, (cc.collection_id IS NOT NULL) AS has_mat
      FROM file_collections c LEFT JOIN file_collection_counts cc ON cc.collection_id = c.id
      WHERE c.slug=? AND c.published=1`, slug);
    if (!fast) throw inputError('Collection not found', 404);
    if (fast.has_mat) {
      const { has_mat, ...rest } = fast;
      collection = rest;
      useMaterialized = true;
    }
  }
  const source = storedMembers('SELECT * FROM file_collections WHERE slug=? AND published=1');
  if (!collection) {
    collection = await first(db, source + countsSql, slug);
    if (!collection) throw inputError('Collection not found',404);
  }
  if (url.searchParams.get('view') === 'checkout') {
    const rows = useMaterialized
      ? await all(db, `SELECT f.id,f.name,f.price,f.is_premium,f.tags,f.category,f.created_at,
          COALESCE((SELECT json_group_array(x.folder_id) FROM file_folder_membership x WHERE x.file_id=f.id),'[]') AS folders
          FROM file_collection_membership m JOIN files f ON f.id=m.file_id
          WHERE m.collection_id=? AND f.show_on_website=1 AND f.status='active'
            AND f.is_premium=1 AND f.price>0 AND typeof(f.price) IN ('integer','real')
          ORDER BY f.id LIMIT 1001`, collection.id)
      : await all(db, source + `SELECT f.id,f.name,f.price,f.is_premium,f.tags,f.category,f.created_at,
          COALESCE((SELECT json_group_array(x.folder_id) FROM file_folder_membership x WHERE x.file_id=f.id),'[]') AS folders
          FROM members m JOIN files f ON f.id=m.file_id
          WHERE f.is_premium=1 AND f.price>0 AND typeof(f.price) IN ('integer','real')
          ORDER BY f.id LIMIT 1001`, slug);
    return { collection: publicCollection(collection), eligible: rows.length <= 1000, files: rows.slice(0,1000).map(row => ({
      ...publicFile(row), folders: JSON.parse(row.folders)
    })) };
  }
  const requestedSort = url.searchParams.get('sort');
  const sort = Object.hasOwn(fileOrder,requestedSort) ? fileOrder[requestedSort] : fileOrder.manual;
  const access = str(url.searchParams.get('access'),12);
  const q = str(url.searchParams.get('q'),120);
  const page = pageOf(url);
  const [files, related] = await Promise.all([
    useMaterialized
      ? all(db, `SELECT f.* FROM file_collection_membership m JOIN files f ON f.id=m.file_id
          WHERE m.collection_id=? AND f.show_on_website=1 AND f.status='active'
            AND (?='' OR instr(lower(f.name || ' ' || COALESCE(f.tags,'')),lower(?))>0)
            AND (? NOT IN ('free','paid') OR ?='free' AND f.is_premium=0
              OR ?='paid' AND f.is_premium=1 AND f.price>0 AND typeof(f.price) IN ('integer','real'))
          ORDER BY ${sort} LIMIT 25 OFFSET ?`, collection.id, q, q, access, access, access, (page - 1) * 24)
      : all(db, source+` SELECT f.* FROM members m JOIN files f ON f.id=m.file_id
          WHERE (?='' OR instr(lower(f.name || ' ' || COALESCE(f.tags,'')),lower(?))>0)
            AND (? NOT IN ('free','paid') OR ?='free' AND f.is_premium=0
              OR ?='paid' AND f.is_premium=1 AND f.price>0 AND typeof(f.price) IN ('integer','real'))
          ORDER BY ${sort} LIMIT 25 OFFSET ?`,slug,q,q,access,access,access,(page-1)*24),
    all(db,`WITH overlap AS (
      SELECT other.collection_id,COUNT(DISTINCT other.tag) AS matches
      FROM file_collection_tags own JOIN file_collection_tags other ON other.tag=own.tag
      WHERE own.collection_id=? AND own.kind<>'exclude' AND other.kind<>'exclude'
      GROUP BY other.collection_id
    ) SELECT c.slug,c.name,c.category FROM file_collections c LEFT JOIN overlap o ON o.collection_id=c.id
      WHERE c.published=1 AND c.id<>? AND
        (o.matches>0 OR c.category<>'' AND c.category=? OR c.parent_id=? OR c.id=?)
      ORDER BY (CASE WHEN c.parent_id=? OR c.id=? THEN 1 ELSE 0 END) DESC,
        COALESCE(o.matches,0) DESC,c.pinned DESC,c.featured DESC,c.position,c.name COLLATE NOCASE,c.id LIMIT 8`,
      collection.id,collection.id,collection.category,collection.id,collection.parent_id,collection.id,collection.parent_id)
  ]);
  return { collection: publicCollection(collection), files: files.slice(0,24).map(publicFile), related, page, next: files.length > 24 };
}

let fcEpoch = 1;
export async function bumpCollectionCacheEpoch(origin) {
  fcEpoch += 1;
  const cache = globalThis.caches?.default;
  if (cache && origin) {
    await cache.put(
      new Request(new URL('/__cache/fc-epoch-v1', origin).href),
      new Response(String(Date.now()), { headers: { 'Cache-Control': 'public, max-age=30' } })
    ).catch(() => {});
  }
}

export async function fileCollections(request, db, url, admin) {
  const path = url.pathname;
  const privateRoute = path.startsWith('/api/admin/');
  const hasSearch = Boolean(url.searchParams.get('q'));
  const cacheablePublic = request.method === 'GET' && !privateRoute && !hasSearch &&
    url.searchParams.get('view') !== 'checkout' && url.searchParams.get('fresh') !== '1';
  const cache = cacheablePublic ? globalThis.caches?.default : null;
  let cacheKey = null;
  if (cache) {
    let popEpoch = '0';
    const epochHit = await cache.match(new Request(new URL('/__cache/fc-epoch-v1', url.origin).href)).catch(() => null);
    if (epochHit) popEpoch = await epochHit.text().catch(() => '0');
    const ver = `${fcEpoch}:${popEpoch}`;
    cacheKey = new Request(new URL(`/__cache/fc-v3-${encodeURIComponent(ver)}${url.pathname}${url.search}`, url.origin).href);
    const cached = await cache.match(cacheKey).catch(() => null);
    if (cached) return cached;
  }
  const respond = (data,status = 200) => {
    const response = Response.json(data,{status,headers:{
      'Access-Control-Allow-Origin':'*',
      'Cache-Control':privateRoute || status !== 200 || url.searchParams.get('view') === 'checkout' ? 'no-store' : 'public, max-age=30'
    }});
    if (cache && cacheKey && status === 200) {
      cache.put(cacheKey, response.clone()).catch(() => {});
    }
    return response;
  };
  try {
    if (privateRoute && !admin) throw inputError('Admin access required',401);
    if (request.method === 'GET') {
      if (path === '/api/collections' && url.searchParams.get('view') === 'sitemap') {
        const collections = await all(db,'SELECT slug,updated_at FROM file_collections WHERE published=1 ORDER BY id LIMIT 5000');
        return respond({collections});
      }
      if (path.endsWith('/collections') && url.searchParams.get('view') === 'categories') {
        const categories = await all(db,`SELECT category AS name,COUNT(*) AS total
          FROM file_collections WHERE category<>'' AND (? OR published=1)
          GROUP BY category ORDER BY category COLLATE NOCASE`,Number(privateRoute));
        return respond({ categories });
      }
      if (path.endsWith('/collections')) return respond(await index(db,url,privateRoute));
      const key = decodeURIComponent(path.split('/').at(-1));
      if (!privateRoute) return respond(await detail(db,url,key));
      const row = await first(db,'SELECT * FROM file_collections WHERE id=?',key);
      if (!row) throw inputError('Collection not found',404);
      const [files,tags] = await Promise.all([
        all(db,'SELECT file_id,excluded FROM file_collection_files WHERE collection_id=? ORDER BY position',key),
        all(db,'SELECT tag,kind FROM file_collection_tags WHERE collection_id=?',key)
      ]);
      return respond({ collection: row, include_ids: files.filter(file => !file.excluded).map(file => file.file_id),
        exclude_ids: files.filter(file => file.excluded).map(file => file.file_id),
        include_tags: tags.filter(tag => tag.kind === 'include').map(tag => tag.tag),
        required_tags: tags.filter(tag => tag.kind === 'require').map(tag => tag.tag),
        exclude_tags: tags.filter(tag => tag.kind === 'exclude').map(tag => tag.tag) });
    }
    if (privateRoute && request.method === 'POST') {
      const body = await request.json();
      if (!body || typeof body !== 'object') throw inputError('Invalid collection');
      if (path.endsWith('/preview')) return respond(await preview(db,await draftFrom(db,body)));
      if (path.endsWith('/backfill')) {
        const out = await backfillCollections(db, { cursor: str(body.cursor, 120), limit: body.limit });
        if (out.processed > 0) await bumpCollectionCacheEpoch(url.origin);
        return respond(out);
      }
      if (path.endsWith('/verify')) {
        const id = str(body.collectionId, 80);
        if (!id) throw inputError('Collection ID required');
        return respond(await verifyCollectionEquivalence(db, id));
      }
      if (path.endsWith('/bulk')) {
        const out = await bulk(db,body);
        if (out.saved > 0) await bumpCollectionCacheEpoch(url.origin);
        return respond(out);
      }
      if (path.endsWith('/category')) {
        const from = str(body.from,120);
        const to = str(body.to,120);
        if (!from || !to || from === to) throw inputError('Enter two different category names');
        const result = await prepare(db,`UPDATE file_collections SET category=?,updated_at=?,revision=lower(hex(randomblob(16)))
          WHERE category=?`,to,new Date().toISOString(),from).run();
        if (result.meta?.changes) await bumpCollectionCacheEpoch(url.origin);
        return respond({ updated:result.meta?.changes || 0 });
      }
      if (!path.endsWith('/collections')) throw inputError('Unknown collection action',404);
      const saved = await save(db,body);
      await bumpCollectionCacheEpoch(url.origin);
      return respond(saved);
    }
    if (privateRoute && request.method === 'DELETE') {
      const key = decodeURIComponent(path.split('/').at(-1));
      const revision = url.searchParams.get('revision');
      if (!revision) throw inputError('Collection revision is required');
      if (await first(db,'SELECT 1 FROM file_collections WHERE parent_id=? LIMIT 1',key)) {
        throw inputError('Move child collections before deleting this collection',409);
      }
      const result = await prepare(db,'DELETE FROM file_collections WHERE id=? AND revision=?',key,revision).run();
      if (!result.meta?.changes) throw inputError('Collection changed. Reload and try again.',409);
      await bumpCollectionCacheEpoch(url.origin);
      return respond({ deleted: true });
    }
    throw inputError('Method not allowed',405);
  } catch (error) {
    if (error.status) return respond({error:error.message},error.status);
    if (/constraint failed/i.test(error.message)) return respond({error:'Collection references changed. Reload and try again.'},409);
    if (error instanceof SyntaxError || error instanceof URIError) return respond({error:'Invalid request'},400);
    return respond({error:'Collection service unavailable'},503);
  }
}
