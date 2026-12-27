/**
 * Shared pure utilities for ExamBulkX V1.0 and BookBulkX V1.0.
 * Zero side effects, zero runtime-specific imports (works in Node, Cloudflare Workers, and browser).
 */

export const BULK_OPERATIONS = Object.freeze([
  'UPDATE',
  'ADD_TAGS',
  'REMOVE_TAGS',
  'REPLACE_TAGS',
  'CLEAR_FIELD',
  'PUBLISH',
  'UNPUBLISH',
  'SHOW',
  'HIDE',
  'MAKE_FREE',
  'MAKE_PREMIUM',
  'ARCHIVE',
  'RESTORE',
  'DELETE',
]);

export const CLEAR_TOKENS = new Set(['__CLEAR__', '<<CLEAR>>', '[CLEAR]']);

const FORMULA_PREFIX = /^[=+\-@\t\r]/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/gu;

/**
 * Neutralize spreadsheet formula injection when exporting text to Sheets/CSV/XLSX.
 */
export function escapeFormulaCell(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (!str) return '';
  return FORMULA_PREFIX.test(str) ? "'" + str : str;
}

/**
 * Strip leading formula escape quote and unsafe control characters on import.
 */
export function sanitizeCellText(value, maxLength = 2000) {
  if (value === null || value === undefined) return '';
  let str = String(value).replace(CONTROL_CHARS, '').trim();
  if (str.startsWith("'") && str.length > 1 && FORMULA_PREFIX.test(str.slice(1))) {
    str = str.slice(1);
  }
  if (maxLength > 0 && str.length > maxLength) {
    str = str.slice(0, maxLength).trim();
  }
  return str;
}

/**
 * Validate and sanitize an optional HTTPS or relative internal URL.
 */
export function sanitizeSafeUrl(value, { allowRelative = true } = {}) {
  const str = sanitizeCellText(value, 1000);
  if (!str) return '';
  if (allowRelative && /^\/[^/\\]/.test(str) && !/\s/.test(str)) return str;
  try {
    const parsed = new URL(str);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

/**
 * Check if a cell value is explicitly requesting field clearing.
 */
export function isClearToken(value) {
  if (typeof value !== 'string') return false;
  return CLEAR_TOKENS.has(value.trim().toUpperCase());
}

/**
 * Check if a cell is blank (meaning "unchanged" in bulk updates).
 */
export function isBlankCell(value) {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

/**
 * Canonicalize a taxonomy label: collapse whitespace, strip outer punctuation,
 * and match against existing canonical entries (case/punctuation-insensitive).
 */
export function taxonomyKey(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, ' ')
    .replace(/[.,;:/\\-]+$/g, '')
    .replace(/^[.,;:/\\-]+/g, '')
    .trim();
}

export function normalizeTaxonomyValue(raw, canonicalMap = null) {
  const cleaned = sanitizeCellText(raw, 160).replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const key = taxonomyKey(cleaned);
  if (!key) return '';
  if (canonicalMap && canonicalMap.has(key)) {
    return canonicalMap.get(key);
  }
  return cleaned;
}

export function buildCanonicalTaxonomyMap(entries = []) {
  const map = new Map();
  for (const entry of entries) {
    const value = typeof entry === 'string' ? entry : entry?.canonical_value || entry?.value || '';
    const aliases = Array.isArray(entry?.aliases) ? entry.aliases : [];
    const cleaned = sanitizeCellText(value, 160).replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;
    const key = taxonomyKey(cleaned);
    if (key && !map.has(key)) map.set(key, cleaned);
    for (const alias of aliases) {
      const aliasKey = taxonomyKey(alias);
      if (aliasKey && !map.has(aliasKey)) map.set(aliasKey, cleaned);
    }
  }
  return map;
}

/**
 * Parse comma/semicolon-separated tags into deduplicated, canonicalized array.
 */
export function parseTagList(input, canonicalMap = null, maxTags = 20) {
  const rawList = Array.isArray(input)
    ? input
    : String(input ?? '')
        .split(/[,;|]/)
        .map(item => item.trim());
  const seen = new Map();
  for (const item of rawList) {
    const normalized = normalizeTaxonomyValue(item, canonicalMap);
    if (!normalized) continue;
    const key = taxonomyKey(normalized);
    if (!key || seen.has(key)) continue;
    seen.set(key, normalized.slice(0, 80));
    if (seen.size >= maxTags) break;
  }
  return [...seen.values()];
}

export function applyTagOperation(existingTags = [], incomingTags = [], mode = 'REPLACE_TAGS', canonicalMap = null) {
  const current = parseTagList(existingTags, canonicalMap);
  const incoming = parseTagList(incomingTags, canonicalMap);
  if (mode === 'ADD_TAGS') {
    return parseTagList([...current, ...incoming], canonicalMap);
  }
  if (mode === 'REMOVE_TAGS') {
    const removeKeys = new Set(incoming.map(taxonomyKey));
    return current.filter(tag => !removeKeys.has(taxonomyKey(tag)));
  }
  return incoming;
}

export function parseBooleanCell(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (value === 1) return true;
    if (value === 0) return false;
    return null;
  }
  const str = String(value ?? '').trim().toLowerCase();
  if (!str) return null;
  if (['true', 'yes', '1', 'y', 'on', 'published', 'visible', 'show', 'free', 'featured'].includes(str)) return true;
  if (['false', 'no', '0', 'n', 'off', 'draft', 'hidden', 'hide', 'premium', 'paid', 'restricted'].includes(str)) return false;
  return null;
}

export function parseNonNegativeNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
  const str = String(value ?? '').trim();
  if (!str) return null;
  const num = Number(str);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

/**
 * Compute field-level diff between `before` and `after` plain objects.
 */
export function computeFieldDiff(before = {}, after = {}, fields = null) {
  const keys = fields || [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const changes = [];
  for (const field of keys) {
    const prev = before[field];
    const next = after[field];
    const prevNorm = Array.isArray(prev) ? prev.join(', ') : prev ?? '';
    const nextNorm = Array.isArray(next) ? next.join(', ') : next ?? '';
    if (String(prevNorm) !== String(nextNorm)) {
      changes.push({ field, before: prev ?? null, after: next ?? null });
    }
  }
  return changes;
}

/**
 * Parse RFC-4180 CSV text into an array of row objects keyed by header name.
 */
export function parseCsvText(csvText) {
  const text = String(csvText ?? '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  if (!rows.length) return [];
  const headers = rows[0].map(h => String(h ?? '').trim());
  const objects = [];
  for (let r = 1; r < rows.length; r++) {
    const cells = rows[r];
    if (cells.every(c => String(c ?? '').trim() === '')) continue;
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      if (!headers[c]) continue;
      obj[headers[c]] = cells[c] ?? '';
    }
    objects.push(obj);
  }
  return objects;
}

/**
 * Serialize objects into safe RFC-4180 CSV with formula-injection protection.
 */
export function toSafeCsv(rows, columns) {
  const escapeCsv = (val) => {
    const safe = escapeFormulaCell(Array.isArray(val) ? val.join(', ') : val);
    if (/[",\r\n]/.test(safe)) {
      return '"' + safe.replace(/"/g, '""') + '"';
    }
    return safe;
  };
  const headerLine = columns.map(col => escapeCsv(col)).join(',');
  const lines = rows.map(row => columns.map(col => escapeCsv(row[col])).join(','));
  return '\uFEFF' + [headerLine, ...lines].join('\r\n');
}

/**
 * Chunk an array into bounded batches.
 */
export function chunkArray(items, size = 10) {
  const safeSize = Math.max(1, Math.min(50, Number(size) || 10));
  const chunks = [];
  for (let i = 0; i < items.length; i += safeSize) {
    chunks.push(items.slice(i, i + safeSize));
  }
  return chunks;
}
