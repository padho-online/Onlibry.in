import { load } from 'cheerio/slim';

const svgTags = new Set('svg g path line polyline polygon rect circle ellipse text tspan title desc'.split(' '));
const svgAttrs = new Set(('viewBox width height x y x1 y1 x2 y2 cx cy r rx ry d points fill stroke stroke-width stroke-linecap ' +
  'stroke-linejoin stroke-dasharray fill-opacity stroke-opacity opacity transform font-size font-weight text-anchor ' +
  'dominant-baseline preserveAspectRatio').split(' '));
const svgValue = /^[a-z0-9 .,#+%()\-\s]+$/i;
export const assetPattern = /^[a-f0-9]{64}$/;

function sanitizeSvg(input, reject) {
  if (/<!|<\?/.test(input)) reject(422, 'SVG declarations and entities are unsupported');
  const $ = load(input, { xml: true }, false);
  const root = $.root().children();
  if (root.length !== 1 || root[0].name !== 'svg' || root.find('*').length > 600) reject(422, 'Upload one bounded SVG diagram');
  const bounds = root.attr('viewBox')?.trim().split(/[\s,]+/).map(Number);
  if (bounds?.length !== 4 || !bounds.every(Number.isFinite) || bounds[2] <= 0 || bounds[3] <= 0) reject(422, 'SVG needs a valid viewBox');
  root.find('*').each((_, node) => { if (!svgTags.has(node.name) || node.name === 'svg') $(node).remove(); });
  root.add(root.find('*')).each((_, node) => {
    for (const [attribute, value] of Object.entries(node.attribs)) {
      if (!svgAttrs.has(attribute) || !svgValue.test(value) || /url\s*\(/i.test(value)) $(node).removeAttr(attribute);
    }
  });
  root.attr('xmlns', 'http://www.w3.org/2000/svg');
  return new TextEncoder().encode($.xml(root));
}

export async function normalizeMedia(bytes, reject) {
  const png = [137, 80, 78, 71, 13, 10, 26, 10];
  let mime;
  if (png.every((byte, i) => bytes[i] === byte)) mime = 'image/png';
  else if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) mime = 'image/jpeg';
  else if (String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') mime = 'image/webp';
  else if (bytes.length <= 64 * 1024) {
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { /* Unsupported binary input. */ }
    if (text?.trimStart().startsWith('<svg')) {
      bytes = sanitizeSvg(text, reject);
      mime = 'image/svg+xml';
    }
  }
  if (!mime) reject(415, 'Upload a PNG, JPEG, WebP or an SVG up to 64 KiB');
  const id = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    byte => byte.toString(16).padStart(2, '0')).join('');
  return { id, mime, bytes };
}

export async function mediaRoute({ action, request, url, query, bucket, reject, reply, admin, book, uploadKiB = 2048 }) {
  if (!bucket) reject(503, 'Books media storage is unavailable');
  if (action === 'media-list') {
    const prefix = (url.searchParams.get('q') ?? '').trim().slice(0, 120);
    const mime = url.searchParams.get('mime') ?? '';
    const after = url.searchParams.get('after') ?? '';
    if (after && !assetPattern.test(after)) reject(400, 'Invalid media cursor');
    const cursor = after ? await query('SELECT name FROM books_media WHERE id=?', after).first() : null;
    if (after && !cursor) reject(400, 'Invalid media cursor');
    const clauses = ['retired=0'];
    const bindings = [];
    if (mime) { clauses.push('mime=?'); bindings.push(mime); }
    if (prefix) {
      clauses.push('name COLLATE NOCASE >= ? AND name COLLATE NOCASE < ?');
      bindings.push(prefix, prefix + '\u{10ffff}');
    }
    if (cursor) {
      clauses.push('(name COLLATE NOCASE, id) > (?,?)');
      bindings.push(cursor.name, after);
    }
    const { results } = await query(
      'SELECT id,mime,bytes,name FROM books_media WHERE ' + clauses.join(' AND ') + ' ORDER BY name COLLATE NOCASE,id LIMIT 25',
      ...bindings).all();
    return reply({ assets: results.slice(0, 24), next: results.length > 24 ? results[23].id : null });
  }
  if (action === 'media-upload') {
    const reader = request.body?.getReader();
    if (!reader) reject(400, 'Upload an image');
    const chunks = [];
    let length = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > uploadKiB * 1024) { await reader.cancel(); reject(413, 'Image exceeds ' + uploadKiB + ' KiB'); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const input = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { input.set(chunk, offset); offset += chunk.length; }
    const { id, mime, bytes } = await normalizeMedia(input, reject);
    if (bytes.length > uploadKiB * 1024) reject(413, 'Normalized image exceeds ' + uploadKiB + ' KiB');
    const name = (url.searchParams.get('name') ?? '').trim().slice(0, 120) || 'Image';
    const existing = await query('SELECT id,mime,bytes,name FROM books_media WHERE id=? AND retired=0', id).first();
    if (existing) return reply({ asset: existing });
    await bucket.put('books/media/' + id, bytes, { onlyIf: { etagDoesNotMatch: '*' }, httpMetadata: { contentType: mime } });
    await query('INSERT INTO books_media(id,mime,bytes,name,created_by) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET retired=0',
      id, mime, bytes.length, name, admin.uid).run();
    return reply({ asset: await query('SELECT id,mime,bytes,name FROM books_media WHERE id=?', id).first() }, 201);
  }
  const id = url.searchParams.get('asset') ?? '';
  if (!assetPattern.test(id)) reject(400, 'Invalid asset ID');
  if (action === 'media-retire') {
    const result = await query(`UPDATE books_media SET retired=1 WHERE id=? AND retired=0
      AND NOT EXISTS (SELECT 1 FROM books_media_refs WHERE asset_id=?)
      AND NOT EXISTS (SELECT 1 FROM books_template_media WHERE asset_id=?)
      AND NOT EXISTS (SELECT 1 FROM books_cover_refs WHERE asset_id=?)`, id, id, id, id).run();
    if (!result.meta.changes) reject(409, 'Asset is in use, missing, or already retired');
    return reply({ id });
  }
  const asset = admin
    ? await query('SELECT mime FROM books_media WHERE id=? AND retired=0', id).first()
    : await query(`SELECT m.mime FROM books_catalog b JOIN ${action === 'cover-public' ? 'books_cover_refs' : 'books_media_refs'} r ON r.book_id=b.id AND r.version=b.published_version
      JOIN books_media m ON m.id=r.asset_id WHERE b.id=? AND b.published_version=? AND b.status='published'
        AND b.reading_access=? AND r.asset_id=? AND m.retired=0`,
      book.id, book.version, book.reading_access, id).first();
  if (!asset) reject(404, 'Image not found');
  const object = await bucket.get('books/media/' + id);
  if (!object) reject(404, 'Image not found');
  return new Response(object.body, { headers: { 'Content-Type': asset.mime, 'Cache-Control': 'private, no-store',
    'Content-Security-Policy': "sandbox; default-src 'none'", 'X-Content-Type-Options': 'nosniff' } });
}
