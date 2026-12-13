const day = 24 * 60 * 60 * 1000;
const allowedMime = new Set(['image/png','image/jpeg','image/webp','image/svg+xml']);

export async function offlineRoute({ action, book, identity, capability, query, bucket, content, reply, reject }) {
  const issuedAt = Date.now();
  const expiresAt = Math.min(issuedAt + (book.reading_access === 'free' ? 7 * day : day), capability.expiresAt ?? Infinity);
  if (!capability.allowed || expiresAt <= issuedAt) reject(identity?.uid ? 403 : 401, 'Offline reading permission is required');
  const lease = { uid: identity?.uid ?? null, version: book.version, issuedAt, expiresAt };
  if (action === 'offline-status') return reply({ lease });
  const { results } = await query(`SELECT m.id,m.mime,m.bytes FROM books_media_refs r JOIN books_media m ON m.id=r.asset_id
    WHERE r.book_id=? AND r.version=? AND m.retired=0 LIMIT 41`, book.id, book.version).all();
  if (results.length > 40 || results.reduce((sum, asset) => sum + asset.bytes, 0) > 8 * 1024 * 1024) {
    reject(413, 'This book exceeds the offline image limit');
  }
  if (results.length && !bucket) reject(503, 'Offline book media is unavailable');
  const assets = [];
  for (const asset of results) {
    const object = await bucket.get('books/media/' + asset.id);
    if (!object || object.size !== asset.bytes || !allowedMime.has(asset.mime)) reject(503, 'An offline book image is unavailable');
    assets.push({ id: asset.id, mime: asset.mime, bytes: Buffer.from(await object.arrayBuffer()).toString('base64') });
  }
  const { id, slug, title, description, category, version, reading_access, metadata } = book;
  return reply({ lease, book: { id, slug, title, description, category, version, reading_access, metadata, content: await content(book) }, assets });
}
