const publicFields = 'book_id AS id,slug,title,category,description,reading_access';

export async function discoverBooks(db, term) {
  const conditions = ' COLLATE NOCASE>=? AND ';
  const end = term + String.fromCodePoint(0x10ffff);
  const matches = field => db.prepare('SELECT ' + publicFields + ' FROM books_discovery WHERE ' +
    field + conditions + field + ' COLLATE NOCASE<? ORDER BY ' + field + ' COLLATE NOCASE,slug LIMIT 15').bind(term,end).all();
  const [title, category] = await Promise.all([matches('title'), matches('category')]);
  return [...new Map([...title.results, ...category.results].map(book => [book.id, book])).values()].slice(0,15);
}

export async function booksInCollection(db, slug) {
  const { results } = await db.prepare(`SELECT d.book_id AS id,d.slug,d.title,d.category,d.description,d.reading_access
    FROM books_collection_refs r JOIN books_catalog b ON b.id=r.book_id AND b.published_version=r.version
    JOIN books_discovery d ON d.book_id=b.id WHERE r.collection_slug=? ORDER BY r.book_id LIMIT 15`).bind(slug).all();
  return results;
}

export function bookSeoRow(db, slug) {
  return db.prepare('SELECT slug,title,description,sample_text,indexable FROM books_discovery WHERE slug=?').bind(slug).first();
}

export async function bookSitemapRows(db) {
  const { results } = await db.prepare(`SELECT slug,published_at FROM books_discovery
    WHERE indexable=1 ORDER BY slug LIMIT 1000`).bind().all();
  return results.map(row => ({ path: '/books/' + row.slug, updated: row.published_at }));
}
