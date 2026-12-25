import { slugPattern } from './content.mjs';

const publicFields = 'book_id AS id,slug,title,category,description,reading_access';

export const catalogFacets = {
  category: ['Category', 120], subject: ['Subject', 120], course: ['Course', 120], university: ['University', 160],
  examination: ['Examination', 140], language: ['Language', 80], year: ['Publication year', 4],
  academicYear: ['Academic year', 40], semester: ['Semester', 40], difficulty: ['Difficulty', 60], tag: ['Tag', 80],
};
const catalogOrders = {
  slug: { key: 'd.slug' },
  title: { key: 'd.title COLLATE NOCASE', cursor: 'title' },
  recent: { key: 'd.published_at', cursor: 'published_at', descending: true },
};
export const catalogSearchFields = {
  title: 'Title', author: 'Author', subject: 'Subject', examination: 'Examination',
  course: 'Course', university: 'University', category: 'Category', tag: 'Tag',
};

export async function catalogBooks({ query, params, pageSize, reject }) {
  const after = params.get('after') ?? '';
  const sort = params.get('sort') ?? 'slug';
  const access = params.get('access') ?? 'all';
  const term = (params.get('q') ?? '').trim();
  const searchBy = params.get('searchBy') || 'title';
  const filters = Object.entries(catalogFacets).map(([field, [, max]]) => {
    const value = (params.get(field) ?? '').trim();
    if (value.length > max || (field === 'year' && value && !/^[1-9]\d{3}$/.test(value))) {
      reject(400, 'Invalid book catalog filters');
    }
    return [field, value];
  }).filter(([, value]) => value);
  if (!Object.hasOwn(catalogOrders, sort) || !Object.hasOwn(catalogSearchFields, searchBy) ||
      !['all','free','restricted'].includes(access) || term.length > 80) {
    reject(400, 'Invalid book catalog filters');
  }
  const order = catalogOrders[sort];
  const predicates = [];
  const args = [];
  const matches = (predicate, ...values) => {
    predicates.push(predicate);
    args.push(...values);
  };
  if (after) {
    let slug = after;
    let value;
    if (order.cursor) {
      try {
        const cursor = after.length <= 1300 && JSON.parse(after);
        if (!Array.isArray(cursor) || cursor.length !== 3 || cursor[0] !== sort) throw Error();
        [, value, slug] = cursor;
      } catch { reject(400, 'Invalid catalog cursor'); }
      if (typeof value !== 'string' || (sort === 'title' ? !value || value.length > 180
        : !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value))) reject(400, 'Invalid catalog cursor');
    }
    if (typeof slug !== 'string' || slug.length > 100 || !slugPattern.test(slug)) reject(400, 'Invalid catalog cursor');
    if (order.cursor) matches(`(${order.key},d.slug) ${order.descending ? '<' : '>'} (?,?)`, value, slug);
    else matches('d.slug>?', slug);
  }
  if (access !== 'all') matches('d.reading_access=?', access);
  if (term) {
    const end = term + String.fromCodePoint(0x10ffff);
    if (searchBy === 'title' || searchBy === 'category') {
      matches(`d.${searchBy} COLLATE NOCASE>=? AND d.${searchBy} COLLATE NOCASE<?`, term, end);
    } else if (searchBy === 'author') {
      const author = "json_extract(a.metadata,'$.author') COLLATE NOCASE";
      matches(`d.book_id IN (SELECT a.book_id FROM books_versions a
        JOIN books_catalog b ON b.id=a.book_id AND b.published_version=a.version
        WHERE ${author}>=? AND ${author}<?)`, term, end);
    } else {
      matches('d.book_id IN (SELECT book_id FROM books_discovery_facets WHERE field=? AND value>=? AND value<?)', searchBy, term, end);
    }
  }
  for (const [field, value] of filters) {
    if (field === 'category') matches('d.category=? COLLATE NOCASE', value);
    else matches('d.book_id IN (SELECT book_id FROM books_discovery_facets WHERE field=? AND value=?)', field, value);
  }
  matches("COALESCE(json_extract(v.metadata,'$.visibility'),'visible')<>'hidden'");
  const orderBy = order.cursor ? order.key + (order.descending ? ' DESC,d.slug DESC' : ',d.slug') : order.key;
  const { results } = await query(
    `SELECT d.book_id AS id,d.slug,d.title,d.category,d.reading_access,d.published_at,b.published_version AS version,c.asset_id AS coverAssetId,
            COALESCE(json_extract(v.metadata,'$.shortDescription'),d.description) AS description,
            json_extract(v.metadata,'$.author') AS author, json_extract(v.metadata,'$.publisher') AS publisher,
            json_extract(v.metadata,'$.subject') AS subject, json_extract(v.metadata,'$.language') AS language,
            json_extract(v.metadata,'$.course') AS course, json_extract(v.metadata,'$.semester') AS semester,
            json_extract(v.metadata,'$.university') AS university, json_extract(v.metadata,'$.examination') AS examination,
            json_extract(v.metadata,'$.academicYear') AS academicYear, json_extract(v.metadata,'$.year') AS year,
            json_extract(v.metadata,'$.difficulty') AS difficulty
     FROM books_discovery d JOIN books_catalog b ON b.id=d.book_id
     JOIN books_versions v ON v.book_id=b.id AND v.version=b.published_version
     LEFT JOIN books_cover_refs c ON c.book_id=b.id AND c.version=b.published_version
     ${predicates.length ? 'WHERE ' + predicates.join(' AND ') : ''} ORDER BY ${orderBy} LIMIT ?`, ...args, pageSize + 1).all();
  const books = results.slice(0, pageSize);
  const last = books.at(-1);
  const next = results.length <= pageSize ? null : order.cursor ? JSON.stringify([sort, last[order.cursor], last.slug]) : last.slug;
  return { books, next };
}

export async function discoverBooks(db, term) {
  const conditions = ' COLLATE NOCASE>=? AND ';
  const end = term + String.fromCodePoint(0x10ffff);
  const matches = field => db.prepare(`SELECT d.book_id AS id,d.slug,d.title,d.category,d.description,d.reading_access
    FROM books_discovery d
    JOIN books_catalog b ON b.id=d.book_id
    JOIN books_versions v ON v.book_id=b.id AND v.version=b.published_version
    WHERE COALESCE(json_extract(v.metadata,'$.visibility'),'visible')<>'hidden' AND d.` +
    field + conditions + 'd.' + field + ' COLLATE NOCASE<? ORDER BY d.' + field + ' COLLATE NOCASE,d.slug LIMIT 15').bind(term,end).all();
  const [title, category] = await Promise.all([matches('title'), matches('category')]);
  return [...new Map([...title.results, ...category.results].map(book => [book.id, book])).values()].slice(0,15);
}

export async function booksInCollection(db, slug) {
  const { results } = await db.prepare(`SELECT d.book_id AS id,d.slug,d.title,d.category,
    COALESCE(json_extract(v.metadata,'$.shortDescription'),d.description) AS description,
    d.reading_access,b.published_version AS version,c.asset_id AS coverAssetId,
    json_extract(v.metadata,'$.subject') AS subject, json_extract(v.metadata,'$.course') AS course,
    json_extract(v.metadata,'$.semester') AS semester, json_extract(v.metadata,'$.university') AS university,
    json_extract(v.metadata,'$.examination') AS examination, json_extract(v.metadata,'$.academicYear') AS academicYear,
    json_extract(v.metadata,'$.year') AS year
    FROM books_collection_refs r JOIN books_catalog b ON b.id=r.book_id AND b.published_version=r.version
    JOIN books_discovery d ON d.book_id=b.id
    JOIN books_versions v ON v.book_id=b.id AND v.version=b.published_version
    LEFT JOIN books_cover_refs c ON c.book_id=b.id AND c.version=b.published_version
    WHERE r.collection_slug=? AND COALESCE(json_extract(v.metadata,'$.visibility'),'visible')<>'hidden' ORDER BY r.book_id LIMIT 200`).bind(slug).all();
  return results;
}

export function bookSeoRow(db, slug) {
  return db.prepare('SELECT slug,title,description,sample_text,indexable FROM books_discovery WHERE slug=?').bind(slug).first();
}

export async function bookSitemapRows(db) {
  const { results } = await db.prepare(`SELECT d.slug,d.published_at FROM books_discovery d
    JOIN books_catalog b ON b.id=d.book_id
    JOIN books_versions v ON v.book_id=b.id AND v.version=b.published_version
    WHERE d.indexable=1 AND COALESCE(json_extract(v.metadata,'$.visibility'),'visible')<>'hidden'
    ORDER BY d.slug LIMIT 1000`).bind().all();
  return results.map(row => ({ path: '/books/' + row.slug, updated: row.published_at }));
}
