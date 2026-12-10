// Pure request and response guards for the RecruitFetchX PDF text endpoint.
//
// The Vercel function performed these checks inline. They are extracted so the
// Cloudflare implementation can reuse the exact same contract, and so the limits
// are covered by fixtures instead of relying on a deployed fetch.
//
// Contract: POST JSON `{ url, domain }` where `url` is an https PDF on
// `domain` (or a subdomain of it). At most 8 MiB, at most 40 pages and at most
// 60000 characters of extracted text.

export const PDF_MAX_BYTES = 8 * 1024 * 1024;
export const PDF_MAX_PAGES = 40;
export const PDF_MAX_TEXT = 60000;
export const PDF_FETCH_TIMEOUT_MS = 10_000;

const domainPattern = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;

export function parsePdfRequest(body) {
  const input = typeof body === 'string' ? JSON.parse(body) : body;
  const url = input?.url;
  const domain = input?.domain;
  if (typeof url !== 'string' || typeof domain !== 'string') throw new Error('Invalid URL');
  const target = new URL(url);
  if (target.protocol !== 'https:' || target.username || target.password || target.port) throw new Error('Invalid URL');
  if (!domainPattern.test(domain)) throw new Error('Invalid URL');
  if (target.hostname !== domain && !target.hostname.endsWith('.' + domain)) throw new Error('Invalid URL');
  return target;
}

export function isPdf(bytes) {
  return bytes.length > 4
    && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
}

// Reads at most `limit` bytes. The stream is cancelled as soon as the cap is
// exceeded so an oversized document never lands in memory.
export async function readPdfBytes(response, limit = PDF_MAX_BYTES) {
  if (!response.ok) throw new Error('PDF unavailable');
  if (!response.body) throw new Error('PDF unavailable');
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new Error('PDF too large');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

export function truncateText(text, limit = PDF_MAX_TEXT) {
  if (typeof text !== 'string') return '';
  return text.length > limit ? text.slice(0, limit) : text;
}
