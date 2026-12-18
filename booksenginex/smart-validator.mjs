import {
  answerBlockTypes,
  blockTypes,
  bookMetadataFields,
  bookTypes,
  linkTypes,
  listTypes,
  maxAnswerBlocks,
  newId,
  presentationChoices,
  questionKinds,
  questionTypes,
  slugPattern,
  supportedBookUrl,
  validateBook,
} from './content.mjs';
import { validPdfTemplateText } from './pdf-templates.mjs';
import {
  inspectAndRepairHtmlBlockMarkup,
  JSON_CHILD_CONTAINER_KEYS,
  JSON_RAW_MARKUP_KEYS,
} from './block-markup-repair.mjs';

export const BOOK_LIMITS = {
  maxContentBytes: 1000 * 1024,
  maxDraftSaveBytes: 1150 * 1024,
  maxHtmlBytes: 3 * 1024 * 1024,
  maxImportFileBytes: 2 * 1024 * 1024,
  maxUnits: 100,
  maxTopics: 100,
  maxBlocks: 150,
  maxAnswerBlocks,
  maxTextLength: 12000,
  maxSvgLength: 30000,
  maxListItems: 100,
  maxListItemLength: 2000,
  maxTableRows: 100,
  maxTableCols: 20,
  maxTableCellLength: 2000,
  maxMcqOptions: 8,
  minMcqOptions: 2,
  maxMcqOptionLength: 1000,
  maxUnitTitleLength: 180,
  maxUnitNumberLength: 40,
  maxUnitDescriptionLength: 1600,
  maxUnitIntroductionLength: 5000,
  maxTopicTitleLength: 180,
  maxBookTitleLength: 180,
  maxSlugLength: 100,
  maxDescriptionLength: 3000,
  maxCategoryLength: 120,
  maxSampleTextLength: 1800,
  maxUrlLength: 2048,
  maxIdLength: 80,
  maxCaptionLength: 2000,
  maxTags: 20,
  maxKeywords: 20,
  maxTagLength: 80,
  maxRelatedCollections: 12,
  maxRelatedExams: 12,
};

export const BLOCK_TYPE_ALIASES = {
  // Lists
  'bullet-list': 'unordered-list',
  'bulletlist': 'unordered-list',
  'bullets': 'unordered-list',
  'bullet': 'unordered-list',
  'ul': 'unordered-list',
  'list': 'unordered-list',
  'unordered_list': 'unordered-list',
  'unordered': 'unordered-list',
  'bulleted-list': 'unordered-list',
  'numbered-list': 'ordered-list',
  'numberedlist': 'ordered-list',
  'number-list': 'ordered-list',
  'ordered_list': 'ordered-list',
  'ordered': 'ordered-list',
  'ol': 'ordered-list',
  'steps': 'ordered-list',
  'check-list': 'checklist',
  'check_list': 'checklist',
  'todo': 'checklist',
  'todo-list': 'checklist',
  'tasks': 'checklist',
  // Text & headings
  'p': 'paragraph',
  'para': 'paragraph',
  'text': 'paragraph',
  'body': 'paragraph',
  'plain': 'paragraph',
  'h1': 'heading',
  'h2': 'heading',
  'h3': 'heading',
  'title': 'heading',
  'header': 'heading',
  'section-heading': 'heading',
  'h4': 'subheading',
  'h5': 'subheading',
  'h6': 'subheading',
  'sub-heading': 'subheading',
  'sub_heading': 'subheading',
  'subtitle': 'subheading',
  'rich_text': 'rich-text',
  'richtext': 'rich-text',
  'formatted': 'rich-text',
  'formatted-text': 'rich-text',
  'markup': 'html',
  'raw-html': 'html',
  'safe-html': 'html',
  // Educational callouts
  'callout': 'note',
  'info': 'note',
  'remark': 'note',
  'hint': 'tip',
  'pro-tip': 'tip',
  'caution': 'warning',
  'alert': 'warning',
  'danger': 'warning',
  'important': 'key-concept',
  'keypoint': 'key-concept',
  'key-point': 'key-concept',
  'key_concept': 'key-concept',
  'concept': 'key-concept',
  'def': 'definition',
  'glossary': 'definition',
  'ex': 'example',
  'sample': 'example',
  'worked-example': 'example',
  'blockquote': 'quote',
  'citation': 'quote',
  'code-block': 'code',
  'code_block': 'code',
  'pre': 'code',
  'snippet': 'code',
  'hr': 'separator',
  'divider': 'separator',
  'rule': 'separator',
  'line': 'separator',
  'recap': 'summary',
  'overview': 'summary',
  'conclusion': 'summary',
  'instr': 'instruction',
  'direction': 'instruction',
  'instructions': 'instruction',
  'exp': 'explanation',
  'solution': 'explanation',
  'sol': 'explanation',
  'ans': 'answer',
  'ref': 'reference',
  'source': 'reference',
  'references': 'reference',
  // Equations & media
  'eq': 'equation',
  'math': 'equation',
  'latex': 'equation',
  'katex': 'equation',
  'tex': 'equation',
  'formula-block': 'equation',
  'display-equation': 'equation',
  'display_equation': 'equation',
  'display-math': 'equation',
  'inline_equation': 'inline-equation',
  'inline-math': 'inline-equation',
  'inline_math': 'inline-equation',
  'inline-tex': 'inline-equation',
  'inline-katex': 'inline-equation',
  'latex-inline': 'inline-equation',
  'diagram': 'svg',
  'diagram-svg': 'svg',
  'svg-diagram': 'svg',
  'vector': 'svg',
  'chart': 'svg',
  'figure': 'svg',
  'img': 'image',
  'picture': 'image',
  'photo': 'image',
  'managed_image': 'managed-image',
  'upload-image': 'managed-image',
  // Tables
  'tbl': 'table',
  'grid': 'table',
  'comparison-table': 'table',
  'data-table': 'table',
  // Links
  'link': 'external-link',
  'href': 'external-link',
  'hyperlink': 'external-link',
  'external_link': 'external-link',
  'internal_link': 'internal-link',
  'site-link': 'internal-link',
  // Questions
  'q': 'question',
  'qa': 'question',
  'qa-pair': 'question',
  'short-question': 'question',
  'long-question': 'question',
  'essay': 'question',
  'multiple-choice': 'mcq',
  'multiple_choice': 'mcq',
  'mcqs': 'mcq',
  'quiz': 'mcq',
  'single-choice': 'mcq',
  'text-block': 'paragraph',
  'rich_text_block': 'rich-text',
};

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const UNSUPPORTED_CHARS_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u;
const ALLOWED_RICH_TAGS = ['p', 'br', 'strong', 'em', 'b', 'i', 'u', 's', 'sup', 'sub', 'code', 'mark'];
const ALLOWED_HTML_TAGS = [
  ...ALLOWED_RICH_TAGS,
  'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'blockquote', 'pre', 'h4', 'h5', 'hr',
];
const ALL_ALLOWED_INLINE_TAGS = new Set(ALLOWED_RICH_TAGS);
const ALL_ALLOWED_HTML_TAGS = new Set(ALLOWED_HTML_TAGS);
const UNSAFE_HTML_RE = /<\s*(script|iframe|object|embed|form|input|button|style|link|meta|base)\b|\bon[a-z]+\s*=|javascript\s*:|vbscript\s*:|data\s*:\s*text\/html/i;
const UNSAFE_SVG_RE = /<\s*(script|foreignObject|iframe|object|embed)\b|\bon[a-z]+\s*=|javascript\s*:|xlink:href\s*=\s*["']\s*javascript:/i;

const FORMATTABLE_PLAIN_TYPES = new Set([
  'paragraph', 'note', 'tip', 'warning', 'summary', 'definition',
  'example', 'key-concept', 'explanation', 'answer', 'instruction', 'reference',
]);

const escapeHtml = value => String(value ?? '').replace(/[&<>"'\r]/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '\r': '&#13;',
})[ch]);

const unescapeHtmlEntities = value => String(value ?? '')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'")
  .replace(/&#x27;/gi, "'")
  .replace(/&#13;/g, '\r')
  .replace(/&amp;/g, '&');

const hasText = value => typeof value === 'string' && value.trim().length > 0;

/**
 * Convert character offset into 1-based line and column.
 */
export function offsetToLineCol(source, offset = 0) {
  if (typeof source !== 'string' || !source.length) return { line: 1, column: 1 };
  const clamped = Math.max(0, Math.min(offset, source.length));
  let line = 1;
  let lastNewline = -1;
  for (let i = 0; i < clamped; i++) {
    if (source.charCodeAt(i) === 10) {
      line++;
      lastNewline = i;
    }
  }
  return { line, column: clamped - lastNewline };
}

/**
 * Compute start/end character offsets for a 1-based line number.
 */
export function lineRangeOffsets(source, lineNumber) {
  if (typeof source !== 'string' || !source.length) return { start: 0, end: 0 };
  const target = Math.max(1, lineNumber || 1);
  let line = 1;
  let start = 0;
  for (let i = 0; i < source.length; i++) {
    if (line === target) {
      const next = source.indexOf('\n', i);
      return { start: i, end: next === -1 ? source.length : next };
    }
    if (source.charCodeAt(i) === 10) {
      line++;
      start = i + 1;
    }
  }
  return { start, end: source.length };
}

/**
 * Best-effort locator for a JSON property path inside raw JSON source.
 */
export function findJsonPathLocation(source, path) {
  if (typeof source !== 'string' || !source || !path) return null;
  const segments = [];
  const tokenRe = /([a-zA-Z0-9_$-]+)|\[(\d+)\]/g;
  let match;
  while ((match = tokenRe.exec(String(path)))) {
    if (match[1]) segments.push({ key: match[1] });
    else segments.push({ index: Number(match[2]) });
  }
  if (!segments.length) return null;

  // Walk JSON tokens approximately to find the start offset of the target segment.
  let pos = 0;
  const len = source.length;
  const skipWs = () => {
    while (pos < len && /[\s,]/.test(source[pos])) pos++;
  };
  const readString = () => {
    if (source[pos] !== '"') return null;
    const start = pos++;
    while (pos < len) {
      if (source[pos] === '\\') { pos += 2; continue; }
      if (source[pos] === '"') { pos++; return { start, end: pos, raw: source.slice(start + 1, pos - 1) }; }
      pos++;
    }
    return { start, end: len, raw: source.slice(start + 1) };
  };
  const skipValue = () => {
    skipWs();
    if (pos >= len) return;
    const ch = source[pos];
    if (ch === '"') { readString(); return; }
    if (ch === '{' || ch === '[') {
      const close = ch === '{' ? '}' : ']';
      let depth = 0;
      while (pos < len) {
        const c = source[pos];
        if (c === '"') { readString(); continue; }
        if (c === ch) depth++;
        else if (c === close) { depth--; if (depth === 0) { pos++; return; } }
        pos++;
      }
      return;
    }
    while (pos < len && !/[,}\]\s]/.test(source[pos])) pos++;
  };

  skipWs();
  let lastOffset = 0;
  let lastEnd = 0;
  for (let s = 0; s < segments.length; s++) {
    skipWs();
    const seg = segments[s];
    if (seg.key !== undefined) {
      if (source[pos] !== '{') break;
      pos++;
      let found = false;
      while (pos < len) {
        skipWs();
        if (source[pos] === '}' || pos >= len) break;
        const keyToken = readString();
        if (!keyToken) break;
        skipWs();
        if (source[pos] === ':') pos++;
        skipWs();
        if (keyToken.raw === seg.key) {
          lastOffset = keyToken.start;
          lastEnd = keyToken.end;
          found = true;
          break;
        }
        skipValue();
      }
      if (!found) break;
    } else if (seg.index !== undefined) {
      if (source[pos] !== '[') break;
      pos++;
      let found = false;
      for (let idx = 0; idx <= seg.index; idx++) {
        skipWs();
        if (source[pos] === ']' || pos >= len) break;
        if (idx === seg.index) {
          lastOffset = pos;
          lastEnd = Math.min(pos + 24, len);
          found = true;
          break;
        }
        skipValue();
      }
      if (!found) break;
    }
  }
  if (!lastOffset && !lastEnd) return null;
  const { line, column } = offsetToLineCol(source, lastOffset);
  return { line, column, start: lastOffset, end: Math.max(lastEnd, lastOffset + 1) };
}

/**
 * Best-effort locator for an HTML element by data-block/data-topic/data-unit ID or tag.
 */
export function findHtmlElementLocation(source, { id, tag, attr, tableCell } = {}) {
  if (typeof source !== 'string' || !source) return null;
  const patterns = [];
  if (id) {
    const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    patterns.push(new RegExp(`data-(?:block|topic|unit)\\s*=\\s*["']${escapedId}["']`));
  }
  if (attr) patterns.push(new RegExp(attr));
  if (tag) patterns.push(new RegExp(`<${tag}\\b`));
  for (const re of patterns) {
    const match = re.exec(source);
    if (match) {
      const start = Math.max(0, source.lastIndexOf('<', match.index));
      if (tableCell) {
        const blockEnd = source.indexOf('</div>', start);
        const block = source.slice(start, blockEnd < 0 ? undefined : blockEnd);
        const rows = [...block.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)];
        const row = rows[Number(tableCell[1])];
        const cell = row && [...row[0].matchAll(/<t[dh]\b[^>]*>/gi)][Number(tableCell[2])];
        if (cell) {
          const cellStart = start + row.index + cell.index;
          return { ...offsetToLineCol(source, cellStart), start: cellStart, end: cellStart + cell[0].length };
        }
      }
      const end = Math.min(source.length, source.indexOf('>', match.index) + 1 || match.index + match[0].length);
      const { line, column } = offsetToLineCol(source, start);
      return { line, column, start, end };
    }
  }
  return null;
}

/**
 * Detect closest supported block type alias.
 */
export function suggestBlockType(type) {
  if (typeof type !== 'string') return null;
  const normalized = type.trim().toLowerCase().replace(/\s+/g, '-');
  if (blockTypes.includes(normalized)) return normalized;
  if (Object.hasOwn(BLOCK_TYPE_ALIASES, normalized)) return BLOCK_TYPE_ALIASES[normalized];
  const compact = normalized.replace(/[_-]/g, '');
  if (Object.hasOwn(BLOCK_TYPE_ALIASES, compact)) return BLOCK_TYPE_ALIASES[compact];
  const exactCompact = blockTypes.find(bt => bt.replace(/-/g, '') === compact);
  return exactCompact || null;
}

/**
 * Detect Markdown inline formatting syntax in plain text.
 */
export function hasMarkdownFormatting(text) {
  if (typeof text !== 'string' || !text) return false;
  return /\*\*[^*\n]+\*\*|__[^_\n]+__|==[^=\n]+==|(?<!\*)\*[^*\s][^*\n]*\*(?!\*)|`[^`\n]+`/.test(text);
}

/**
 * Detect allowed inline/block HTML tags inside a text string.
 */
export function hasInlineHtmlFormatting(text) {
  if (typeof text !== 'string' || !text) return false;
  return /<\s*\/?\s*(strong|em|b|i|u|s|sup|sub|code|mark|br|p|ul|ol|li|dl|dt|dd|blockquote|pre|h[1-5]|hr|table|tr|td|th)\b[^>]*>/i.test(text);
}

/**
 * Convert inline Markdown formatting safely to DOMPurify-compatible HTML tags.
 * Raw HTML characters are escaped first so no script injection is possible.
 */
export function normalizeMarkdownToRichHtml(text) {
  if (typeof text !== 'string') return '';
  let out = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // Preserve inline code spans first using placeholders
  const codeSpans = [];
  out = out.replace(/`([^`\n]+)`/g, (_, code) => {
    const idx = codeSpans.push(`<code>${code}</code>`) - 1;
    return `\u0000CODE${idx}\u0000`;
  });
  out = out.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/__([^_\n]+)__/g, '<u>$1</u>');
  out = out.replace(/==([^=\n]+)==/g, '<mark>$1</mark>');
  out = out.replace(/(?<!\*)\*([^*\s][^*\n]*?)\*(?!\*)/g, '<em>$1</em>');
  out = out.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeSpans[Number(idx)]);
  return out;
}

/**
 * Strip surrounding Markdown code fences (```json, ```html, ```xhtml, ```),
 * including when wrapped in short AI intro/outro prose.
 */
export function stripCodeFences(raw) {
  if (typeof raw !== 'string') return { text: '', changed: false, language: '' };
  let text = raw.replace(/^\ufeff/, '');
  const trimmed = text.trim();
  const match = trimmed.match(/^```([a-z0-9_-]*)[^\S\r\n]*\r?\n([\s\S]*?)\r?\n```\s*$/i);
  if (match) {
    return { text: match[2].trim(), changed: true, language: (match[1] || '').toLowerCase() };
  }
  const embeddedFence = trimmed.match(/```([a-z0-9_-]*)[^\S\r\n]*\r?\n([\s\S]*?)\r?\n```/i);
  if (embeddedFence && embeddedFence[2].trim().length > 0) {
    const before = trimmed.slice(0, embeddedFence.index).trim();
    const after = trimmed.slice(embeddedFence.index + embeddedFence[0].length).trim();
    if (!before.startsWith('{') && !before.startsWith('<') && before.length < 300 && after.length < 300) {
      return { text: embeddedFence[2].trim(), changed: true, language: (embeddedFence[1] || '').toLowerCase() };
    }
  }
  return { text: text, changed: text !== raw, language: '' };
}

function extractBalancedJsonCandidate(text) {
  const firstBrace = text.indexOf('{');
  const firstBracket = text.indexOf('[');
  const start = firstBrace === -1 ? firstBracket : firstBracket === -1 ? firstBrace : Math.min(firstBrace, firstBracket);
  if (start <= 0) return null;
  const open = text[start];
  const close = open === '{' ? '}' : ']';
  const last = text.lastIndexOf(close);
  if (last <= start) return null;
  const prefix = text.slice(0, start).trim();
  const suffix = text.slice(last + 1).trim();
  if (prefix.length > 400 || suffix.length > 400) return null;
  return text.slice(start, last + 1);
}

const LATEX_CONTROL_ESCAPE_RE = /^(?:f(?:rac|orall|lat|box)|b(?:eta|egin|inom|ar|old|ig|ot|oxed|ullet)|t(?:heta|imes|ext|au|an|riangle|herefore|ilde|op|o\b)|r(?:ho|ight|angle|ceil|floor|m\b|e(?:al|f))|n(?:eq|e\b|u\b|abla|otin|atural|ot\b|i\b))/;

/**
 * Repair invalid JSON backslash escapes (such as LaTeX \frac, \theta, \begin, \sqrt, \[)
 * and literal unescaped newlines/tabs inside JSON string literals.
 */
function repairJsonStringEscapes(text) {
  let out = '';
  let inStr = false;
  let fixedEscapes = 0;
  let fixedNewlines = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (!inStr) {
      if (ch === '"') inStr = true;
      out += ch;
      continue;
    }
    if (ch === '"') {
      inStr = false;
      out += ch;
      continue;
    }
    if (ch === '\n') {
      fixedNewlines++;
      out += '\\n';
      continue;
    }
    if (ch === '\r') {
      fixedNewlines++;
      if (text[i + 1] === '\n') i++;
      out += '\\n';
      continue;
    }
    if (ch === '\t') {
      fixedNewlines++;
      out += '\\t';
      continue;
    }
    if (ch === '\\') {
      const next = text[i + 1];
      if (next === undefined) {
        fixedEscapes++;
        out += '\\\\';
        continue;
      }
      if (next === 'u') {
        const hex = text.slice(i + 2, i + 6);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out += '\\u' + hex;
          i += 5;
          continue;
        }
        fixedEscapes++;
        out += '\\\\u';
        i += 1;
        continue;
      }
      if ('"\\/'.includes(next)) {
        out += '\\' + next;
        i += 1;
        continue;
      }
      if ('bfnrt'.includes(next)) {
        const rest = text.slice(i + 1, i + 16);
        if (LATEX_CONTROL_ESCAPE_RE.test(rest)) {
          fixedEscapes++;
          out += '\\\\' + next;
          i += 1;
          continue;
        }
        out += '\\' + next;
        i += 1;
        continue;
      }
      // Any other \X is invalid JSON escape (e.g. \sqrt, \alpha, \pi, \[, \()
      fixedEscapes++;
      out += '\\\\' + next;
      i += 1;
      continue;
    }
    out += ch;
  }
  return { text: out, fixedEscapes, fixedNewlines };
}

/**
 * Convert unquoted JS object keys and single-quoted strings outside double-quoted strings,
 * plus Python True/False/None literals.
 */
function repairJsObjectSyntax(text) {
  let out = '';
  let i = 0;
  let changed = false;
  const len = text.length;
  while (i < len) {
    const ch = text[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < len) {
        if (text[j] === '\\') { j += 2; continue; }
        if (text[j] === '"') { j++; break; }
        j++;
      }
      out += text.slice(i, j);
      i = j;
      continue;
    }
    if (ch === "'") {
      changed = true;
      let j = i + 1;
      let inner = '';
      while (j < len) {
        if (text[j] === '\\' && j + 1 < len) {
          const escChar = text[j + 1];
          inner += escChar === "'" ? "'" : '\\' + escChar;
          j += 2;
          continue;
        }
        if (text[j] === "'") { j++; break; }
        if (text[j] === '"') inner += '\\"';
        else if (text[j] === '\n') inner += '\\n';
        else if (text[j] === '\r') { /* skip */ }
        else inner += text[j];
        j++;
      }
      out += `"${inner}"`;
      i = j;
      continue;
    }
    // Unquoted object key after { or ,
    if ((ch === '{' || ch === ',') || (/\s/.test(ch) && /[{,]\s*$/.test(out))) {
      out += ch;
      i++;
      while (i < len && /\s/.test(text[i])) { out += text[i]; i++; }
      const keyMatch = text.slice(i).match(/^([a-zA-Z_$][a-zA-Z0-9_$-]*)(\s*:)/);
      if (keyMatch) {
        changed = true;
        out += `"${keyMatch[1]}"${keyMatch[2]}`;
        i += keyMatch[0].length;
      }
      continue;
    }
    // Python True/False/None outside strings
    const pyMatch = text.slice(i).match(/^(True|False|None)\b/);
    if (pyMatch && (i === 0 || !/[a-zA-Z0-9_$]/.test(text[i - 1]))) {
      changed = true;
      out += pyMatch[1] === 'True' ? 'true' : pyMatch[1] === 'False' ? 'false' : 'null';
      i += pyMatch[1].length;
      continue;
    }
    out += ch;
    i++;
  }
  return { text: out, changed };
}

function insertAdjacentCommasOutsideStrings(text) {
  let out = '';
  let inStr = false;
  let esc = false;
  let inserted = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      out += ch;
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
      continue;
    }
    out += ch;
    if (ch === '}' || ch === ']') {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j++;
      if (text[j] === '{' || text[j] === '[') {
        out += ',';
        inserted++;
      }
    }
  }
  return { text: out, inserted };
}

function balanceTruncatedJsonBrackets(text) {
  const stack = [];
  let inStr = false;
  let esc = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') stack.push('}');
    else if (ch === '[') stack.push(']');
    else if (ch === '}' || ch === ']') {
      if (stack.length && stack[stack.length - 1] === ch) stack.pop();
    }
  }
  if (!stack.length || inStr) return { text, added: 0 };
  const trimmed = text.trimEnd().replace(/,\s*$/, '');
  return { text: trimmed + stack.reverse().join(''), added: stack.length };
}

/**
 * Deterministic, safe JSON syntax repair.
 * Never guesses missing educational values or truncates strings.
 */
export function repairJsonText(raw) {
  const fixes = [];
  let text = typeof raw === 'string' ? raw : '';
  if (text.startsWith('\ufeff')) {
    text = text.slice(1);
    fixes.push({ code: 'BOM_REMOVED', message: 'Removed UTF-8 byte order mark (BOM).' });
  }
  const fenced = stripCodeFences(text);
  if (fenced.changed) {
    text = fenced.text;
    fixes.push({ code: 'CODE_FENCE', message: 'Removed surrounding Markdown code fence.' });
  }

  // Test if already valid JSON
  try {
    JSON.parse(text);
    return { text, fixes, valid: true, error: null };
  } catch { /* proceed to safe repairs */ }

  // 0. Strip surrounding prose if JSON is embedded inside an AI explanation
  const extracted = extractBalancedJsonCandidate(text);
  if (extracted) {
    text = extracted;
    fixes.push({ code: 'JSON_EXTRACT', message: 'Extracted JSON payload from surrounding prose.' });
    try {
      JSON.parse(text);
      return { text, fixes, valid: true, error: null };
    } catch { /* continue */ }
  }

  // 1. Replace curly/smart quotes
  const smartFixed = text.replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'");
  if (smartFixed !== text) {
    text = smartFixed;
    fixes.push({ code: 'JSON_SMART_QUOTES', message: 'Converted curly/smart quotes to standard straight quotes.' });
  }

  // 2. Strip JS-style comments outside strings
  let withoutComments = '';
  let inStr = false;
  let esc = false;
  let removedComment = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inStr) {
      withoutComments += ch;
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; withoutComments += ch; continue; }
    if (ch === '/' && next === '/') {
      removedComment = true;
      while (i < text.length && text[i] !== '\n') i++;
      if (i < text.length) withoutComments += '\n';
      continue;
    }
    if (ch === '/' && next === '*') {
      removedComment = true;
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i++;
      continue;
    }
    withoutComments += ch;
  }
  if (removedComment) {
    text = withoutComments;
    fixes.push({ code: 'JSON_COMMENTS', message: 'Removed JavaScript-style comments from JSON source.' });
  }

  // 3. Repair invalid LaTeX/backslash escapes and unescaped newlines/tabs inside JSON strings
  const escRepaired = repairJsonStringEscapes(text);
  if (escRepaired.fixedEscapes > 0) {
    text = escRepaired.text;
    fixes.push({
      code: 'JSON_LATEX_ESCAPES',
      message: `Escaped ${escRepaired.fixedEscapes} unescaped backslash${escRepaired.fixedEscapes === 1 ? '' : 'es'} (such as LaTeX commands) inside JSON strings.`,
    });
  }
  if (escRepaired.fixedNewlines > 0) {
    text = escRepaired.text;
    fixes.push({
      code: 'JSON_STRING_NEWLINES',
      message: `Escaped ${escRepaired.fixedNewlines} literal newline/tab character${escRepaired.fixedNewlines === 1 ? '' : 's'} inside JSON strings.`,
    });
  }

  // 4. Repair JS-style unquoted keys, single-quoted strings, and Python True/False/None
  try {
    JSON.parse(text);
    return { text, fixes, valid: true, error: null };
  } catch {
    const jsFixed = repairJsObjectSyntax(text);
    if (jsFixed.changed) {
      text = jsFixed.text;
      fixes.push({ code: 'JSON_JS_SYNTAX', message: 'Normalized unquoted keys, single-quoted strings, or Python literals to strict JSON.' });
      const postJsEsc = repairJsonStringEscapes(text);
      if (postJsEsc.fixedEscapes > 0 || postJsEsc.fixedNewlines > 0) {
        text = postJsEsc.text;
        fixes.push({ code: 'JSON_LATEX_ESCAPES', message: 'Escaped backslashes/newlines inside normalized strings.' });
      }
    }
  }

  // 5. Remove trailing commas before } or ] (outside strings)
  let noTrailing = '';
  inStr = false;
  esc = false;
  let removedTrailing = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      noTrailing += ch;
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; noTrailing += ch; continue; }
    if (ch === ',') {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j++;
      if (text[j] === '}' || text[j] === ']') {
        removedTrailing++;
        continue;
      }
    }
    noTrailing += ch;
  }
  if (removedTrailing > 0) {
    text = noTrailing;
    fixes.push({ code: 'JSON_TRAILING_COMMA', message: `Removed ${removedTrailing} trailing comma${removedTrailing === 1 ? '' : 's'}.` });
  }

  // 6. Insert missing commas between adjacent JSON values (inline }{, ][, and separate lines)
  try {
    JSON.parse(text);
    return { text, fixes, valid: true, error: null };
  } catch {
    const adjacent = insertAdjacentCommasOutsideStrings(text);
    if (adjacent.inserted > 0) {
      text = adjacent.text;
      fixes.push({ code: 'JSON_MISSING_COMMA', message: 'Inserted missing comma between adjacent JSON objects/arrays.' });
    }
    try {
      JSON.parse(text);
      return { text, fixes, valid: true, error: null };
    } catch { /* try line-by-line comma insertion */ }

    const lines = text.split('\n');
    const repairedLines = [];
    let insertedCommas = 0;
    for (let i = 0; i < lines.length; i++) {
      let cur = lines[i];
      const next = lines[i + 1];
      if (next !== undefined) {
        const curTrim = cur.trimEnd();
        const nextTrim = next.trimStart();
        const endsValue = /(?:"|\btrue|\bfalse|\bnull|\d|[}\]])$/.test(curTrim) && !/[:,[{]$/.test(curTrim);
        const startsNext = /^(?:"|\{|\[|\btrue\b|\bfalse\b|\bnull\b|-?\d)/.test(nextTrim);
        if (endsValue && startsNext) {
          const quotes = (curTrim.match(/(?<!\\)"/g) || []).length;
          if (quotes % 2 === 0) {
            cur = curTrim + ',' + cur.slice(curTrim.length);
            insertedCommas++;
          }
        }
      }
      repairedLines.push(cur);
    }
    if (insertedCommas > 0) {
      text = repairedLines.join('\n');
      fixes.push({ code: 'JSON_MISSING_COMMA', message: `Inserted ${insertedCommas} missing comma${insertedCommas === 1 ? '' : 's'} between JSON entries.` });
    }
  }

  // 7. Balance truncated closing brackets at EOF if needed
  try {
    JSON.parse(text);
    return { text, fixes, valid: true, error: null };
  } catch {
    const balanced = balanceTruncatedJsonBrackets(text);
    if (balanced.added > 0) {
      try {
        JSON.parse(balanced.text);
        text = balanced.text;
        fixes.push({ code: 'JSON_UNCLOSED_BRACKETS', message: `Added ${balanced.added} missing closing bracket${balanced.added === 1 ? '' : 's'} at end of JSON.` });
        return { text, fixes, valid: true, error: null };
      } catch { /* keep un-balanced if it still doesn't parse */ }
    }
  }

  // Final parse check
  try {
    JSON.parse(text);
    return { text, fixes, valid: true, error: null };
  } catch (err) {
    const diag = diagnoseJsonSyntaxError(text, err);
    return { text, fixes, valid: false, error: diag };
  }
}

/**
 * Produce a structured diagnostic from a JSON.parse error.
 */
export function diagnoseJsonSyntaxError(source, error) {
  const msg = String(error?.message || 'Invalid JSON syntax.');
  const posMatch = msg.match(/position\s+(\d+)/i);
  const lcMatch = msg.match(/line\s+(\d+)\s+column\s+(\d+)/i);
  let line = 1;
  let column = 1;
  let start = 0;
  if (lcMatch) {
    line = Number(lcMatch[1]);
    column = Number(lcMatch[2]);
    start = lineRangeOffsets(source, line).start + Math.max(0, column - 1);
  } else if (posMatch) {
    start = Number(posMatch[1]);
    ({ line, column } = offsetToLineCol(source, start));
  }
  const range = lineRangeOffsets(source, line);
  const snippet = source.slice(range.start, range.end).trim().slice(0, 120);
  const expected = /',' or '}'/.test(msg)
    ? "A comma (,) between properties or a closing brace (})."
    : /',' or '\]'/.test(msg)
      ? "A comma (,) between array items or a closing bracket (])."
      : /property name/i.test(msg)
        ? 'A double-quoted JSON property name (e.g. "title").'
        : 'Valid JSON syntax.';
  const suggestion = /',' or '}'/.test(msg)
    ? 'Add the missing comma at the end of the previous property, or check for an unescaped double quote inside a text value.'
    : /property name/i.test(msg)
      ? 'Wrap property names in double quotes and remove any trailing comma before }.'
      : 'Check brackets, quotes and commas near the highlighted line. Use Fix All Safe Issues to repair trailing commas, missing line commas or code fences.';
  return {
    id: `json-syntax-${line}-${column}`,
    code: 'JSON_SYNTAX_ERROR',
    name: 'JSON syntax error',
    severity: 'error',
    category: 'syntax',
    line,
    column,
    start,
    end: Math.min(source.length, Math.max(start + 1, range.end)),
    path: `line ${line}, column ${column}`,
    location: `Source JSON → Line ${line}, Column ${column}`,
    unitName: '',
    topicName: '',
    questionNumber: '',
    blockId: '',
    current: snippet || '(empty)',
    expected,
    explanation: msg,
    suggestion,
    autoFixable: true,
    fixKind: 'repair-json',
  };
}

const HTML_NAMED_ENTITIES = {
  nbsp: '\u00A0', ndash: '\u2013', mdash: '\u2014', lsquo: '\u2018', rsquo: '\u2019',
  ldquo: '\u201C', rdquo: '\u201D', hellip: '\u2026', bull: '\u2022', middot: '\u00B7',
  copy: '\u00A9', reg: '\u00AE', trade: '\u2122', deg: '\u00B0', plusmn: '\u00B1',
  times: '\u00D7', divide: '\u00F7', frac12: '\u00BD', frac14: '\u00BC', frac34: '\u00BE',
  le: '\u2264', ge: '\u2265', ne: '\u2260', approx: '\u2248', infin: '\u221E',
  rarr: '\u2192', larr: '\u2190', harr: '\u2194', rArr: '\u21D2', lArr: '\u21D0',
  alpha: '\u03B1', beta: '\u03B2', gamma: '\u03B3', delta: '\u03B4', epsilon: '\u03B5',
  theta: '\u03B8', lambda: '\u03BB', mu: '\u03BC', pi: '\u03C0', sigma: '\u03C3',
  phi: '\u03C6', omega: '\u03C9', Sigma: '\u03A3', Omega: '\u03A9', Delta: '\u0394',
  euro: '\u20AC', pound: '\u00A3', yen: '\u00A5', cent: '\u00A2', sect: '\u00A7',
  para: '\u00B6', prime: '\u2032', Prime: '\u2033',
};

const CANONICAL_STRIP_ATTRS_RE = /\s+(?:class|style|id|dir|lang|title|role|tabindex|align|valign|width|height|border|cellpadding|cellspacing|scope|aria-[a-z0-9_-]+)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;

/**
 * Inspect and optionally auto-fix raw BooksEngineX HTML source.
 */
export function inspectAndNormalizeHtmlSource(raw, { expectedId = null, scope = 'book', onlyIssue = null } = {}) {
  const issues = [];
  const changes = [];
  const enabled = kind => !onlyIssue || onlyIssue.fixKind === kind;
  const selected = (blockId, offset) => !onlyIssue || (onlyIssue.blockId
    ? onlyIssue.blockId === blockId : !onlyIssue.line || offsetToLineCol(source, offset).line === onlyIssue.line);
  let source = typeof raw === 'string' ? raw : '';

  if (new TextEncoder().encode(source).byteLength > BOOK_LIMITS.maxHtmlBytes) {
    issues.push({
      id: 'html-size-limit',
      code: 'HTML_SIZE_LIMIT',
      name: 'HTML source exceeds 3 MiB limit',
      severity: 'error',
      category: 'limit',
      line: 1,
      column: 1,
      start: 0,
      end: 0,
      path: 'source',
      location: 'HTML source',
      unitName: '',
      topicName: '',
      questionNumber: '',
      blockId: '',
      current: `${(source.length / (1024 * 1024)).toFixed(2)} MiB`,
      expected: 'At most 3.00 MiB',
      explanation: 'The HTML source exceeds the maximum allowed 3 MiB import size.',
      suggestion: 'Split the book into smaller chapters or import one unit/topic at a time.',
      autoFixable: false,
      fixKind: null,
    });
    return { source, issues, changes, hasStructuredMarkup: false };
  }

  const fenced = stripCodeFences(source);
  if (enabled('strip-fence') && fenced.changed) {
    issues.push({
      id: 'html-code-fence',
      code: 'CODE_FENCE',
      name: 'Markdown code fence around HTML',
      severity: 'warning',
      category: 'formatting',
      line: 1,
      column: 1,
      start: 0,
      end: Math.min(source.length, 20),
      path: 'source',
      location: 'HTML source wrapper',
      unitName: '',
      topicName: '',
      questionNumber: '',
      blockId: '',
      current: '```html ... ```',
      expected: 'Raw HTML without Markdown fences',
      explanation: 'AI responses often wrap HTML in Markdown triple-backtick code fences.',
      suggestion: 'Remove the surrounding ``` code fences.',
      autoFixable: true,
      fixKind: 'strip-fence',
    });
    changes.push({ kind: 'code-fence', path: 'source', description: 'Removed Markdown code fence around HTML source.' });
    source = fenced.text;
  }

  // Detect XML declarations / DOCTYPE / HTML comments
  if (enabled('strip-html-comments') && /<\?xml[\s\S]*?\?>|<!DOCTYPE[^>]*>|<!--[\s\S]*?-->/i.test(source)) {
    const match = /<\?xml[\s\S]*?\?>|<!DOCTYPE[^>]*>|<!--[\s\S]*?-->/i.exec(source);
    const { line, column } = offsetToLineCol(source, match.index);
    issues.push({
      id: 'html-comments',
      code: 'HTML_DECLARATION_OR_COMMENT',
      name: 'XML declaration, DOCTYPE, or HTML comment',
      severity: 'warning',
      category: 'syntax',
      line,
      column,
      start: match.index,
      end: match.index + match[0].length,
      path: `line ${line}`,
      location: `HTML source → Line ${line}`,
      unitName: '',
      topicName: '',
      questionNumber: '',
      blockId: '',
      current: match[0].slice(0, 60),
      expected: 'Exported HTML structure without declarations or comments',
      explanation: 'The strict BooksEngineX HTML importer rejects <!DOCTYPE>, XML declarations and HTML comments.',
      suggestion: 'Remove declarations and HTML comments safely without touching book content.',
      autoFixable: true,
      fixKind: 'strip-html-comments',
    });
    source = source
      .replace(/<\?xml[\s\S]*?\?>\s*/gi, '')
      .replace(/<!DOCTYPE[^>]*>\s*/gi, '')
      .replace(/<!--[\s\S]*?-->\s*/g, '');
    changes.push({ kind: 'html-comment', path: 'source', description: 'Removed XML declaration/DOCTYPE/HTML comments.' });
  }

  // Detect dangerous script/event handlers
  let unsafeTag;
  for (const match of source.matchAll(/<[a-zA-Z](?:[^"'<>]|"[^"]*"|'[^']*')*>/g)) {
    if (UNSAFE_HTML_RE.test(match[0])) {
      unsafeTag = match;
      break;
    }
  }
  if (unsafeTag) {
    const match = unsafeTag;
    const { line, column } = offsetToLineCol(source, match.index);
    issues.push({
      id: 'html-unsafe-markup',
      code: 'UNSAFE_HTML',
      name: 'Unsafe HTML or script detected',
      severity: 'error',
      category: 'security',
      line,
      column,
      start: match.index,
      end: match.index + match[0].length,
      path: `line ${line}`,
      location: `HTML source → Line ${line}`,
      unitName: '',
      topicName: '',
      questionNumber: '',
      blockId: '',
      current: match[0].slice(0, 60),
      expected: 'Safe educational markup without scripts or event handlers',
      explanation: 'Scripts, iframes, style tags, event handlers (onclick etc.) and javascript: URLs are blocked for security.',
      suggestion: 'Remove the unsafe tag or attribute before importing.',
      autoFixable: false,
      fixKind: null,
    });
  }

  const hasStructuredMarkup = /<(?:article|section|div)\b[^>]*\bdata-(?:schema-version|book-type|unit|topic|block|type|answer-scope)\s*=/i.test(source);

  if (hasStructuredMarkup) {
    // 0a. Convert HTML named entities (&nbsp;, &mdash;, &times;, etc.) to Unicode for strict XML parser
    const namedEntityRe = /&([a-zA-Z][a-zA-Z0-9]+);/g;
    let entityCount = 0;
    let firstEntity;
    const replacedEntities = source.replace(namedEntityRe, (full, name, offset) => {
      if (!enabled('decode-named-entities') || !selected(null, offset)) return full;
      if (['amp', 'lt', 'gt', 'quot', 'apos'].includes(name)) return full;
      if (Object.hasOwn(HTML_NAMED_ENTITIES, name)) {
        entityCount++;
        firstEntity ??= { start: offset, end: offset + full.length, ...offsetToLineCol(source, offset) };
        return HTML_NAMED_ENTITIES[name];
      }
      return full;
    });
    if (entityCount > 0) {
      issues.push({
        id: 'html-named-entities',
        code: 'HTML_NAMED_ENTITY',
        name: 'HTML named entities (e.g. &nbsp;, &mdash;)',
        severity: 'error',
        category: 'syntax',
        ...firstEntity,
        path: 'source',
        location: 'HTML entities',
        unitName: '',
        topicName: '',
        questionNumber: '',
        blockId: '',
        current: `${entityCount} HTML named entit${entityCount === 1 ? 'y' : 'ies'}`,
        expected: 'Unicode characters or standard XML entities',
        explanation: 'The XML-based HTML importer only allows &amp;, &lt;, &gt;, &quot;, &apos; and rejects HTML entities like &nbsp; or &mdash;.',
        suggestion: 'Convert HTML named entities to Unicode characters safely.',
        autoFixable: true,
        fixKind: 'decode-named-entities',
      });
      source = replacedEntities;
      changes.push({ kind: 'html-entity', path: 'source', description: `Converted ${entityCount} HTML named entit${entityCount === 1 ? 'y' : 'ies'} to Unicode.` });
    }

    // 0b. Fix bare unescaped ampersands (not valid XML entities)
    const bareAmpRe = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g;
    const bareAmp = enabled('escape-ampersands') && [...source.matchAll(bareAmpRe)].find(match => selected(null, match.index));
    if (bareAmp) {
      const { line, column } = offsetToLineCol(source, bareAmp.index);
      issues.push({
        id: 'html-bare-amp',
        code: 'HTML_UNESCAPED_ENTITY',
        name: 'Unescaped ampersand (&)',
        severity: 'error',
        category: 'syntax',
        line,
        column,
        start: bareAmp.index,
        end: bareAmp.index + 1,
        path: `line ${line}`,
        location: `HTML source → Line ${line}`,
        unitName: '',
        topicName: '',
        questionNumber: '',
        blockId: '',
        current: '&',
        expected: '&amp;',
        explanation: 'The strict XML-based BooksEngineX HTML parser requires ampersands to be escaped as &amp;.',
        suggestion: 'Escape bare ampersands as &amp;.',
        autoFixable: true,
        fixKind: 'escape-ampersands',
      });
      source = source.replace(bareAmpRe, (match, offset) => selected(null, offset) ? '&amp;' : match);
      changes.push({ kind: 'escape-amp', path: 'source', description: 'Escaped bare ampersands (&) as &amp;.' });
    }

    // 0c. Self-close void HTML tags (<br>, <hr>) when unclosed for XML parser
    const unclosedVoidRe = /<(br|hr)\b([^>]*?)(?<!\/)>/gi;
    if (!onlyIssue && unclosedVoidRe.test(source)) {
      source = source.replace(unclosedVoidRe, '<$1$2/>');
      changes.push({ kind: 'void-tags', path: 'source', description: 'Self-closed <br>/<hr> tags for strict XML compatibility.' });
    }

    // 0d. Normalize <article> missing data-schema-version / data-book-type
    if (!onlyIssue) source = source.replace(/<article\b([^>]*)>/i, (full, attrs) => {
      let nextAttrs = attrs.replace(CANONICAL_STRIP_ATTRS_RE, '');
      let changed = nextAttrs !== attrs;
      if (!/\bdata-schema-version\s*=/.test(nextAttrs)) {
        nextAttrs += ' data-schema-version="1"';
        changed = true;
      }
      if (!/\bdata-book-type\s*=/.test(nextAttrs)) {
        nextAttrs += ' data-book-type="textbook"';
        changed = true;
      }
      if (changed) {
        changes.push({ kind: 'article-attrs', path: 'article', description: 'Normalized <article> attributes.' });
      }
      return `<article${nextAttrs}>`;
    });

    // 0e. Strip unsupported presentation attributes (class, style, id, etc.) from canonical wrapper tags
    let strippedAttrs = 0;
    let firstAttribute;
    source = source.replace(/<(section|div|p|ul|ol|li|table|tr|td|h2|h3)\b([^>]*)>/gi, (full, tag, attrs, offset) => {
      if (!enabled('strip-extra-attrs') || !selected(null, offset)) return full;
      const cleaned = attrs.replace(CANONICAL_STRIP_ATTRS_RE, '');
      if (cleaned !== attrs) {
        strippedAttrs++;
        firstAttribute ??= { start: offset, end: offset + full.length, ...offsetToLineCol(source, offset) };
        return `<${tag}${cleaned}>`;
      }
      return full;
    });
    if (strippedAttrs > 0) {
      issues.push({
        id: 'html-extra-attrs',
        code: 'HTML_EXTRA_ATTRIBUTES',
        name: 'Unsupported HTML presentation attributes',
        severity: 'error',
        category: 'structure',
        ...firstAttribute,
        path: 'html',
        location: 'HTML attributes',
        unitName: '',
        topicName: '',
        questionNumber: '',
        blockId: '',
        current: `${strippedAttrs} element(s) with class/style/id`,
        expected: 'Canonical BooksEngineX attributes only',
        explanation: 'The strict HTML importer rejects extra attributes such as class, style, id, or colspan on canonical elements.',
        suggestion: 'Strip unsupported presentation attributes safely.',
        autoFixable: true,
        fixKind: 'strip-extra-attrs',
      });
      changes.push({ kind: 'strip-attrs', path: 'source', description: `Removed unsupported presentation attributes from ${strippedAttrs} element(s).` });
    }

    // 0f. Normalize <table> with <thead>, <tbody>, <tfoot>, <th> -> canonical <table><tr><td>
    const firstTableGroup = /<(?:thead|tbody|tfoot|th)\b/i.exec(source);
    if (enabled('normalize-table-tags') && firstTableGroup) {
      const beforeTable = source;
      source = source
        .replace(/<\/?(?:thead|tbody|tfoot)\b[^>]*>/gi, '')
        .replace(/<th\b([^>]*)>/gi, '<td$1>')
        .replace(/<\/th>/gi, '</td>');
      if (source !== beforeTable) {
        issues.push({
          id: 'html-table-wrappers',
          code: 'HTML_TABLE_STRUCTURE',
          name: 'Table contains <thead>, <tbody>, or <th>',
          severity: 'error',
          category: 'structure',
          ...offsetToLineCol(beforeTable, firstTableGroup.index),
          start: firstTableGroup.index,
          end: firstTableGroup.index + firstTableGroup[0].length,
          path: 'table',
          location: 'HTML <table>',
          unitName: '',
          topicName: '',
          questionNumber: '',
          blockId: '',
          current: '<thead>/<tbody>/<th>',
          expected: '<table><tr><td>...</td></tr></table>',
          explanation: 'The canonical HTML importer requires <table> to contain only <tr> and <td> elements.',
          suggestion: 'Unwrap <thead>/<tbody> and convert <th> cells to <td>.',
          autoFixable: true,
          fixKind: 'normalize-table-tags',
        });
        changes.push({ kind: 'table-tags', path: 'table', description: 'Normalized <thead>/<tbody>/<th> into canonical <tr><td> structure.' });
      }
    }

    // 0g. Ensure <div data-type="..."> without data-block gets a generated data-block ID
    source = source.replace(/<div\b([^>]*)>/gi, (full, attrs, offset) => {
      if (!enabled('generate-missing-id') || !selected(null, offset)) return full;
      if (/\bdata-(?:prompt-blocks|answer-blocks|answer-scope)\b/i.test(attrs)) return full;
      if (/\bdata-type\s*=/.test(attrs) && !/\bdata-block\s*=/.test(attrs)) {
        const idMatch = attrs.match(/\bdata-id\s*=\s*["']([^"']+)["']/i);
        const generated = idMatch ? idMatch[1] : newId();
        const cleanedAttrs = attrs.replace(/\s*\bdata-id\s*=\s*["'][^"']*["']/i, '');
        const { line, column } = offsetToLineCol(source, offset);
        issues.push({
          id: `html-missing-block-id-${line}`,
          code: 'MISSING_ID',
          name: 'Block <div> missing data-block ID',
          severity: 'error',
          category: 'id',
          line,
          column,
          start: offset,
          end: offset + full.length,
          path: `div (line ${line})`,
          location: `HTML <div> → Line ${line}`,
          unitName: '',
          topicName: '',
          questionNumber: '',
          blockId: generated,
          current: full.slice(0, 60),
          expected: `<div data-block="${generated}" ...>`,
          explanation: 'Every block <div> must have a data-block attribute.',
          suggestion: 'Generate a unique data-block ID.',
          autoFixable: true,
          fixKind: 'generate-missing-id',
        });
        changes.push({ kind: 'id-generated', path: `line:${line}`, to: generated, description: `Added missing data-block="${generated}".` });
        return `<div data-block="${generated}"${cleanedAttrs}>`;
      }
      return full;
    });

    // Check unsupported block type aliases inside data-type="..."
    const dataTypeRe = /(<div\b[^>]*\bdata-type=["'])([^"']+)(["'][^>]*>)/gi;
    source = source.replace(dataTypeRe, (full, prefix, rawType, suffix, offset) => {
      if (blockTypes.includes(rawType)) return full;
      const blockIdMatch = full.match(/\bdata-block=["']([^"']+)["']/i);
      const blockId = blockIdMatch ? blockIdMatch[1] : `line-${offset}`;
      if (!enabled('alias-block-type') || !selected(blockId, offset)) return full;
      const suggested = suggestBlockType(rawType);
      const { line, column } = offsetToLineCol(source, offset);
      issues.push({
        id: `html-block-type-${blockId}`,
        code: 'UNSUPPORTED_BLOCK_TYPE',
        name: 'Unsupported block type',
        severity: 'error',
        category: 'schema',
        line,
        column,
        start: offset,
        end: offset + full.length,
        path: `div[data-block="${blockId}"]@data-type`,
        location: `Block ${blockId} → Line ${line}`,
        unitName: '',
        topicName: '',
        questionNumber: '',
        blockId,
        current: rawType,
        expected: suggested || `One of: ${blockTypes.slice(0, 8).join(', ')}...`,
        explanation: `"${rawType}" is not a canonical BooksEngineX block type.`,
        suggestion: suggested
          ? `Convert "${rawType}" to supported block type "${suggested}".`
          : 'Change data-type to a supported BooksEngineX block type.',
        autoFixable: Boolean(suggested),
        fixKind: suggested ? 'alias-block-type' : null,
      });
      if (suggested) {
        changes.push({ kind: 'block-type', path: `block:${blockId}`, from: rawType, to: suggested,
          description: `Converted block type "${rawType}" → "${suggested}" on block ${blockId}.` });
        return `${prefix}${suggested}${suffix}`;
      }
      return full;
    });

    // Check <section> attributes missing data-unit / data-topic
    const sectionRe = /<section\b([^>]*)>/gi;
    let secMatch;
    while ((secMatch = sectionRe.exec(source))) {
      const attrs = secMatch[1];
      const hasUnit = /\bdata-unit\s*=/.test(attrs);
      const hasTopic = /\bdata-topic\s*=/.test(attrs);
      if (!hasUnit && !hasTopic) {
        const { line, column } = offsetToLineCol(source, secMatch.index);
        issues.push({
          id: `html-section-attrs-${line}`,
          code: 'SECTION_ATTRIBUTES',
          name: 'Expected <section> with exported attributes',
          severity: 'error',
          category: 'structure',
          line,
          column,
          start: secMatch.index,
          end: secMatch.index + secMatch[0].length,
          path: `section (line ${line})`,
          location: `HTML <section> → Line ${line}`,
          unitName: '',
          topicName: '',
          questionNumber: '',
          blockId: '',
          current: secMatch[0].slice(0, 80),
          expected: '<section data-unit="id"> or <section data-topic="id">',
          explanation: 'Each <section> must carry either data-unit (for a chapter) or data-topic (for a topic) and no unsupported attributes.',
          suggestion: 'Restore data-unit or data-topic attribute with a valid stable ID.',
          autoFixable: false,
          fixKind: null,
        });
      }
    }

    // Check raw <svg> directly inside <div data-block="..."> (with or without <p>) and escape it
    const rawSvgDirectRe = /(<div\b[^>]*\bdata-type=["']([^"']+)["'][^>]*>\s*)(?:<p>\s*)?(<svg\b[\s\S]*?<\/svg>)(?:\s*<\/p>)?/gi;
    source = source.replace(rawSvgDirectRe, (full, divOpen, rawType, svgBody, offset) => {
      const blockId = divOpen.match(/\bdata-block=["']([^"']+)["']/i)?.[1];
      if (!enabled('escape-svg') || !selected(blockId, offset)) return full;
      const { line, column } = offsetToLineCol(source, offset);
      issues.push({
        id: `html-raw-svg-${line}`,
        code: 'INVALID_SVG_WRAP',
        name: 'Unescaped SVG inside block',
        severity: 'error',
        category: 'formatting',
        line,
        column,
        start: offset,
        end: offset + full.length,
        path: `line ${line}`,
        location: `SVG block → Line ${line}`,
        unitName: '',
        topicName: '',
        questionNumber: '',
        blockId: '',
        current: '<svg>...</svg>',
        expected: '<div data-type="svg"><p>&lt;svg ...&gt;...&lt;/svg&gt;</p></div>',
        explanation: 'The strict BooksEngineX HTML importer requires SVG markup inside <p> to be HTML-escaped text.',
        suggestion: 'Escape the SVG markup inside <p> and set data-type="svg".',
        autoFixable: true,
        fixKind: 'escape-svg',
      });
      const fixedDiv = divOpen.replace(`data-type="${rawType}"`, 'data-type="svg"').replace(`data-type='${rawType}'`, 'data-type="svg"');
      changes.push({ kind: 'svg-escape', path: `line:${line}`, description: 'Escaped raw <svg> markup inside <p> and set data-type="svg".' });
      return `${fixedDiv}<p>${escapeHtml(svgBody.trim())}</p>`;
    });

    // Check nested HTML formatting inside <p>...</p> (e.g. <strong>, <em>, <b>, <i>, <u>, <mark>, <sup>, <sub>, <code>, <br>)
    const blockWithNestedPRe = /(<div\b[^>]*\bdata-block=["']([^"']+)["'][^>]*\bdata-type=["']([^"']+)["'][^>]*>\s*)<p>([\s\S]*?)<\/p>/gi;
    source = source.replace(blockWithNestedPRe, (full, divOpen, blockId, rawType, inner, offset) => {
      if (!enabled('escape-nested-p') || !selected(blockId, offset) || !/<[a-zA-Z][^>]*>/.test(inner)) return full;
      // Ignore if it's already an SVG we caught above
      if (/^\s*<svg\b/i.test(inner)) return full;
      const { line, column } = offsetToLineCol(source, offset);
      const isBlockHtml = /<\s*(?:ul|ol|li|table|tr|td|th|dl|dt|dd|blockquote|pre|h[1-5]|hr)\b/i.test(inner);
      const targetType = isBlockHtml ? 'html' : 'rich-text';
      const canConvertType = ['paragraph', 'rich-text', 'html', 'note', 'tip', 'warning', 'summary', 'explanation', 'answer', 'definition', 'example', 'key-concept'].includes(rawType);
      issues.push({
        id: `html-nested-p-${blockId}`,
        code: 'NESTED_HTML_IN_P',
        name: 'Use plain text inside <p>',
        severity: 'error',
        category: 'formatting',
        line,
        column,
        start: offset,
        end: offset + full.length,
        path: `div[data-block="${blockId}"] > p`,
        location: `Block ${blockId} → Line ${line}`,
        unitName: '',
        topicName: '',
        questionNumber: '',
        blockId,
        current: inner.trim().slice(0, 80),
        expected: `Escaped markup inside <p> with data-type="${targetType}"`,
        explanation: 'The strict BooksEngineX HTML importer prohibits nested HTML tags inside <p>. Formatted content must be escaped inside <p> using rich-text or html block types.',
        suggestion: `Escape the inner formatting tags inside <p> and convert block type "${rawType}" to "${canConvertType ? targetType : rawType}".`,
        autoFixable: true,
        fixKind: 'escape-nested-p',
      });
      const updatedDiv = canConvertType
        ? divOpen.replace(new RegExp(`data-type=["']${rawType}["']`), `data-type="${targetType}"`)
        : divOpen;
      changes.push({
        kind: 'nested-p',
        path: `block:${blockId}`,
        from: rawType,
        to: canConvertType ? targetType : rawType,
        description: `Escaped nested HTML inside <p> on block ${blockId}${canConvertType && rawType !== targetType ? ` and set type to "${targetType}"` : ''}.`,
      });
      return `${updatedDiv}<p>${escapeHtml(inner)}</p>`;
    });

    // Check <div data-block="..."> missing mandatory <p>
    const divMissingPRe = /(<div\b[^>]*\bdata-block=["']([^"']+)["'][^>]*\bdata-type=["']([^"']+)["'][^>]*>)(?=\s*(?!<p[\s/>])<\S)/gi;
    source = source.replace(divMissingPRe, (full, divOpen, blockId, rawType, offset) => {
      if (!enabled('insert-missing-p') || !selected(blockId, offset)) return full;
      const { line, column } = offsetToLineCol(source, offset);
      issues.push({
        id: `html-missing-p-${blockId}`,
        code: 'MISSING_PARAGRAPH',
        name: 'Expected <p> with the exported attributes',
        severity: 'error',
        category: 'structure',
        line,
        column,
        start: offset,
        end: offset + full.length,
        path: `div[data-block="${blockId}"]`,
        location: `Block ${blockId} → Line ${line}`,
        unitName: '',
        topicName: '',
        questionNumber: '',
        blockId,
        current: `(no <p> after ${divOpen.trim()})`,
        expected: '<p>...</p> as the first child of <div data-block>',
        explanation: 'Every BooksEngineX block <div> requires a mandatory <p> element as its first child.',
        suggestion: 'Insert an empty <p></p> as the first child element of this block.',
        autoFixable: true,
        fixKind: 'insert-missing-p',
      });
      changes.push({ kind: 'missing-p', path: `block:${blockId}`, description: `Inserted mandatory <p></p> inside block ${blockId}.` });
      return `${divOpen}<p></p>\n`;
    });

    // Check expectedId reconciliation for scoped edits
    if (enabled('restore-expected-id') && expectedId && ['chapter', 'topic', 'question'].includes(scope)) {
      const attrName = scope === 'chapter' ? 'data-unit' : scope === 'topic' ? 'data-topic' : 'data-block';
      const idRe = new RegExp(`(${attrName}=["'])([^"']+)(["'])`);
      const idMatch = idRe.exec(source);
      if (idMatch && idMatch[2] !== expectedId) {
        const { line, column } = offsetToLineCol(source, idMatch.index);
        issues.push({
          id: 'html-id-mismatch',
          code: 'ID_MISMATCH',
          name: 'Keep the existing ID to preserve reader links and progress',
          severity: 'error',
          category: 'id',
          line,
          column,
          start: idMatch.index,
          end: idMatch.index + idMatch[0].length,
          path: `[${attrName}]`,
          location: `Selected ${scope} → Line ${line}`,
          unitName: '',
          topicName: '',
          questionNumber: '',
          blockId: idMatch[2],
          current: idMatch[2],
          expected: expectedId,
          explanation: `Changing the ${scope} ID from "${expectedId}" to "${idMatch[2]}" would break reader links, bookmarks, highlights and saved progress.`,
          suggestion: `Restore the existing ID "${expectedId}".`,
          autoFixable: true,
          fixKind: 'restore-expected-id',
        });
        source = source.replace(idRe, (match, open, id, close) => open + escapeHtml(expectedId) + close);
        changes.push({ kind: 'id-preserve', path: attrName, from: idMatch[2], to: expectedId,
          description: `Restored existing ${scope} ID "${expectedId}" (was "${idMatch[2]}").` });
      }
    }

    // Check and safely convert any remaining unexpected child elements inside <div data-block="...">
    if (enabled('repair-unsupported-markup')) {
      const markupCheck = inspectAndRepairHtmlBlockMarkup(source, onlyIssue?.blockId);
      issues.push(...markupCheck.issues);
      changes.push(...markupCheck.changes);
      source = markupCheck.source;
    }
  }

  return { source, issues, changes, hasStructuredMarkup };
}

/**
 * Split oversized plain text at natural paragraph or sentence boundaries.
 * Never truncates or loses characters.
 */
export function splitOversizedText(text, maxLength = BOOK_LIMITS.maxTextLength) {
  if (typeof text !== 'string' || text.length <= maxLength) return [text];
  const chunks = [];
  let remaining = text;
  while (remaining.length > maxLength) {
    let splitAt = remaining.lastIndexOf('\n\n', maxLength);
    if (splitAt < maxLength * 0.4) splitAt = remaining.lastIndexOf('\n', maxLength);
    if (splitAt < maxLength * 0.4) {
      const sentenceMatch = remaining.slice(0, maxLength).match(/[\s\S]*[.?!।](?=\s|$)/);
      if (sentenceMatch && sentenceMatch[0].length >= maxLength * 0.35) splitAt = sentenceMatch[0].length;
    }
    if (splitAt < maxLength * 0.25) splitAt = remaining.lastIndexOf(' ', maxLength);
    if (splitAt <= 0) splitAt = maxLength;
    chunks.push(remaining.slice(0, splitAt).trimEnd());
    remaining = remaining.slice(splitAt).trimStart();
  }
  if (remaining.length) chunks.push(remaining);
  return chunks;
}

/**
 * Check if a block has non-empty content inside a field that shouldn't exist on its type.
 */
function hasMeaningfulValue(value) {
  if (value === undefined || value === null || value === '') return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value).length > 0;
  return true;
}

/**
 * Validate a parsed book/content object and collect ALL independent diagnostics in a single pass.
 */
export function validateContentDiagnostics(input, options = {}) {
  const {
    mode = 'smart',
    publishing = false,
    existingBook = null,
    expectedId = null,
    scope = 'book',
    sourceText = '',
    format = 'json',
    extraIssues = [],
  } = options;

  const issues = [...extraIssues];
  let seq = 0;
  const nextIssueId = prefix => `${prefix}-${++seq}`;

  const addIssue = (data) => {
    let loc = { line: data.line ?? null, column: data.column ?? null, start: data.start ?? null, end: data.end ?? null };
    if (loc.line == null && sourceText) {
      if (format === 'json' && data.path) {
        const found = findJsonPathLocation(sourceText, data.path);
        if (found) loc = found;
      } else if (format === 'html') {
        const found = findHtmlElementLocation(sourceText, {
          id: data.blockId, tableCell: /\.rows\[(\d+)\]\[(\d+)\]$/.exec(data.path ?? ''),
        });
        if (found) loc = found;
      }
    }
    issues.push({
      id: data.id || nextIssueId(data.code || 'issue'),
      code: data.code || 'VALIDATION_ERROR',
      name: data.name || 'Validation issue',
      severity: data.severity || 'error',
      category: data.category || 'schema',
      line: loc.line,
      column: loc.column,
      start: loc.start,
      end: loc.end,
      path: data.path || '',
      location: data.location || data.path || 'Book',
      unitName: data.unitName || '',
      topicName: data.topicName || '',
      questionNumber: data.questionNumber || '',
      blockId: data.blockId || '',
      current: data.current !== undefined ? String(data.current).slice(0, 140) : '',
      expected: data.expected !== undefined ? String(data.expected).slice(0, 160) : '',
      explanation: data.explanation || '',
      suggestion: data.suggestion || '',
      autoFixable: Boolean(data.autoFixable),
      fixKind: data.fixKind || null,
      alternatives: data.alternatives || null,
      meta: data.meta || null,
    });
  };

  // Determine whether input is full book wrapper or content-only object
  const isContentOnly = input && typeof input === 'object' && !Array.isArray(input) && input.content === undefined && Array.isArray(input.units);
  const content = isContentOnly ? input : input?.content;
  const bookObj = isContentOnly ? null : input;

  const usage = {
    contentBytes: 0,
    maxContentBytes: BOOK_LIMITS.maxContentBytes,
    sourceBytes: typeof sourceText === 'string' ? new TextEncoder().encode(sourceText).byteLength : 0,
    maxSourceBytes: BOOK_LIMITS.maxHtmlBytes,
    units: 0,
    maxUnits: BOOK_LIMITS.maxUnits,
    maxTopicsInUnit: 0,
    maxTopics: BOOK_LIMITS.maxTopics,
    maxBlocksInTopic: 0,
    maxBlocks: BOOK_LIMITS.maxBlocks,
    maxAnswerBlocksInQuestion: 0,
    maxAnswerBlocks: BOOK_LIMITS.maxAnswerBlocks,
  };

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    addIssue({
      code: 'INVALID_ROOT',
      name: 'Invalid root object',
      category: 'schema',
      path: 'book',
      location: 'Root',
      current: Array.isArray(input) ? 'array' : typeof input,
      expected: 'Object with content.units or units array',
      explanation: 'BooksEngineX JSON must be an object containing either a complete book (with content.units) or a content object with a units array.',
      suggestion: 'Wrap your units inside { "schemaVersion": 1, "bookType": "textbook", "units": [...] }.',
    });
    return buildResult(issues, usage, mode, input);
  }

  // Book-level fields
  if (bookObj) {
    const allowedBookKeys = new Set(['title', 'slug', 'description', 'category', 'content', 'sample_text', 'metadata']);
    for (const key of Object.keys(bookObj)) {
      if (!allowedBookKeys.has(key)) {
        addIssue({
          code: 'EXTRA_PROPERTY',
          name: 'Unsupported book property',
          severity: hasMeaningfulValue(bookObj[key]) ? 'error' : 'warning',
          category: 'schema',
          path: key,
          location: `Book → ${key}`,
          current: key,
          expected: `One of: ${[...allowedBookKeys].join(', ')}`,
          explanation: `"${key}" is not a supported top-level book property.`,
          suggestion: hasMeaningfulValue(bookObj[key])
            ? `Move "${key}" into metadata or remove it manually after reviewing.`
            : `Remove empty unsupported property "${key}".`,
          autoFixable: !hasMeaningfulValue(bookObj[key]),
          fixKind: !hasMeaningfulValue(bookObj[key]) ? 'remove-empty-prop' : null,
        });
      }
    }
    if (bookObj.title !== undefined && (typeof bookObj.title !== 'string' || !bookObj.title.trim())) {
      addIssue({
        code: 'MISSING_TITLE',
        name: 'Missing book title',
        category: 'schema',
        path: 'title',
        location: 'Book → Title',
        current: String(bookObj.title ?? ''),
        expected: 'Non-empty string up to 180 characters',
        explanation: 'Every book requires a non-empty title.',
        suggestion: 'Add a clear book title.',
        autoFixable: false,
      });
    } else if (typeof bookObj.title === 'string' && bookObj.title.length > BOOK_LIMITS.maxBookTitleLength) {
      addIssue({
        code: 'TITLE_LIMIT',
        name: 'Book title exceeds limit',
        category: 'limit',
        path: 'title',
        location: 'Book → Title',
        current: `${bookObj.title.length} chars`,
        expected: `At most ${BOOK_LIMITS.maxBookTitleLength} characters`,
        explanation: `Book title is ${bookObj.title.length} characters; maximum is ${BOOK_LIMITS.maxBookTitleLength}.`,
        suggestion: 'Shorten the title to 180 characters or fewer.',
        autoFixable: false,
      });
    }
    if (bookObj.slug !== undefined) {
      if (typeof bookObj.slug !== 'string' || !slugPattern.test(bookObj.slug)) {
        addIssue({
          code: 'INVALID_SLUG',
          name: 'Invalid book slug',
          category: 'schema',
          path: 'slug',
          location: 'Book → Slug',
          current: String(bookObj.slug),
          expected: 'Lowercase letters, numbers, and single hyphens (e.g. my-book)',
          explanation: 'Slugs are used in URLs and must match /^[a-z0-9]+(?:-[a-z0-9]+)*$/.',
          suggestion: 'Normalize the slug to lowercase alphanumeric words joined by single hyphens.',
          autoFixable: true,
          fixKind: 'normalize-slug',
        });
      }
    }
    if (bookObj.metadata !== undefined) {
      if (!bookObj.metadata || typeof bookObj.metadata !== 'object' || Array.isArray(bookObj.metadata)) {
        addIssue({
          code: 'INVALID_METADATA',
          name: 'Invalid metadata object',
          category: 'schema',
          path: 'metadata',
          location: 'Book → Metadata',
          current: typeof bookObj.metadata,
          expected: 'Object',
          explanation: 'metadata must be a JSON object.',
          suggestion: 'Replace metadata with an object containing valid fields.',
          autoFixable: false,
        });
      } else {
        const allowedMeta = new Set([...Object.keys(bookMetadataFields), 'year', 'tags', 'keywords', 'publicationDate', 'coverAssetId']);
        for (const key of Object.keys(bookObj.metadata)) {
          if (!allowedMeta.has(key)) {
            addIssue({
              code: 'EXTRA_PROPERTY',
              name: 'Unsupported metadata property',
              severity: hasMeaningfulValue(bookObj.metadata[key]) ? 'error' : 'warning',
              category: 'schema',
              path: `metadata.${key}`,
              location: `Book → Metadata → ${key}`,
              current: key,
              expected: 'Supported metadata field',
              explanation: `"metadata.${key}" is not supported by the BooksEngineX schema.`,
              suggestion: `Remove or relocate "metadata.${key}".`,
              autoFixable: !hasMeaningfulValue(bookObj.metadata[key]),
              fixKind: !hasMeaningfulValue(bookObj.metadata[key]) ? 'remove-empty-prop' : null,
            });
          }
        }
      }
    }
  }

  if (!content || typeof content !== 'object' || Array.isArray(content)) {
    addIssue({
      code: 'INVALID_CONTENT',
      name: 'Missing content object',
      category: 'schema',
      path: 'content',
      location: 'Book → Content',
      current: typeof content,
      expected: '{ schemaVersion: 1, bookType: "...", units: [...] }',
      explanation: 'A book must have a content object containing schemaVersion, bookType and units.',
      suggestion: 'Provide a valid content object with a units array.',
      autoFixable: false,
    });
    return buildResult(issues, usage, mode, input);
  }

  const contentPrefix = isContentOnly ? '' : 'content.';
  const allowedContentKeys = new Set(['schemaVersion', 'bookType', 'units', 'settings']);
  for (const key of Object.keys(content)) {
    if (!allowedContentKeys.has(key)) {
      addIssue({
        code: 'EXTRA_PROPERTY',
        name: 'Unsupported content property',
        severity: hasMeaningfulValue(content[key]) ? 'error' : 'warning',
        category: 'schema',
        path: `${contentPrefix}${key}`,
        location: `Content → ${key}`,
        current: key,
        expected: 'schemaVersion, bookType, units, or settings',
        explanation: `"${key}" is not allowed inside the content object.`,
        suggestion: `Remove "${key}" or move metadata fields to book.metadata.`,
        autoFixable: !hasMeaningfulValue(content[key]),
        fixKind: !hasMeaningfulValue(content[key]) ? 'remove-empty-prop' : null,
      });
    }
  }

  if (content.schemaVersion !== 1) {
    const recoverable = content.schemaVersion === undefined || ['1', '1.0', 'v1'].includes(String(content.schemaVersion).toLowerCase());
    addIssue({
      code: 'INVALID_SCHEMA_VERSION',
      name: content.schemaVersion === undefined ? 'Missing schemaVersion' : 'Invalid schemaVersion',
      severity: recoverable ? 'warning' : 'error',
      category: 'schema',
      path: `${contentPrefix}schemaVersion`,
      location: 'Content → schemaVersion',
      current: content.schemaVersion === undefined ? '(missing)' : JSON.stringify(content.schemaVersion),
      expected: '1 (integer)',
      explanation: 'BooksEngineX canonical content requires integer schemaVersion: 1.',
      suggestion: recoverable ? 'Set schemaVersion to 1.' : 'Update content structure to match schemaVersion 1.',
      autoFixable: recoverable,
      fixKind: recoverable ? 'normalize-schema-version' : null,
    });
  }

  if (!bookTypes.includes(content.bookType)) {
    const recoverable = content.bookType === undefined || content.bookType === '';
    addIssue({
      code: 'INVALID_BOOK_TYPE',
      name: content.bookType === undefined ? 'Missing bookType' : 'Unsupported bookType',
      severity: recoverable ? 'warning' : 'error',
      category: 'schema',
      path: `${contentPrefix}bookType`,
      location: 'Content → bookType',
      current: String(content.bookType ?? '(missing)'),
      expected: bookTypes.join(', '),
      explanation: 'bookType must be one of the canonical BooksEngineX classifications.',
      suggestion: recoverable ? 'Set bookType to "textbook".' : 'Choose a supported bookType.',
      autoFixable: true,
      fixKind: 'normalize-book-type',
    });
  }

  // Track IDs globally
  const seenIds = new Map();
  const checkId = (value, path, location, ctx) => {
    if (value === undefined || value === null || value === '') {
      addIssue({
        code: 'MISSING_ID',
        name: 'Missing ID',
        severity: 'error',
        category: 'id',
        path,
        location,
        ...ctx,
        current: '(missing)',
        expected: 'Unique stable ID (letters, digits, _, -)',
        explanation: 'Every unit, topic, block and answer block requires a unique stable ID for links, bookmarks, highlights and progress.',
        suggestion: 'Generate a new stable ID automatically.',
        autoFixable: true,
        fixKind: 'generate-missing-id',
      });
      return;
    }
    if (typeof value !== 'string' || !VALID_ID_RE.test(value)) {
      addIssue({
        code: 'INVALID_ID',
        name: 'Invalid ID format',
        severity: 'error',
        category: 'id',
        path,
        location,
        ...ctx,
        current: String(value),
        expected: '1–80 characters matching [a-zA-Z0-9_-]',
        explanation: 'IDs may only contain letters, numbers, underscores and hyphens (max 80 chars).',
        suggestion: 'Sanitize this ID to valid characters while checking existing reader links.',
        autoFixable: true,
        fixKind: 'sanitize-id',
      });
      return;
    }
    if (seenIds.has(value)) {
      addIssue({
        code: 'DUPLICATE_ID',
        name: 'Duplicate ID',
        severity: 'error',
        category: 'id',
        path,
        location,
        ...ctx,
        current: value,
        expected: `Unique ID (conflicts with ${seenIds.get(value)})`,
        explanation: `ID "${value}" is already used at ${seenIds.get(value)}. Duplicate IDs break bookmarks, highlights and reader navigation.`,
        suggestion: 'Keep the first occurrence intact and assign a new unique ID to this duplicate.',
        autoFixable: true,
        fixKind: 'dedupe-id',
      });
    } else {
      seenIds.set(value, path);
    }
  };

  // Validate existing ID preservation on scoped edit
  if (expectedId && scope === 'chapter' && input.id && input.id !== expectedId) {
    addIssue({
      code: 'ID_MISMATCH',
      name: 'Keep the existing ID to preserve reader links and progress',
      category: 'id',
      path: 'id',
      location: 'Selected chapter → id',
      current: input.id,
      expected: expectedId,
      explanation: 'Changing the chapter ID breaks existing reader links and saved progress.',
      suggestion: `Restore existing ID "${expectedId}".`,
      autoFixable: true,
      fixKind: 'restore-expected-id',
    });
  }

  // Validate content.settings if present
  if (content.settings !== undefined) {
    const allowedSettings = new Set([
      'contentsLabel', 'theme', 'font', 'width', 'spacing', 'paper', 'orientation', 'pageNumbers',
      'pdfTemplate', 'pdfHeader', 'pdfFooter', 'relatedExams', 'relatedCollections', 'allowAds', 'publicPreview', 'syncDelayMs',
    ]);
    if (!content.settings || typeof content.settings !== 'object' || Array.isArray(content.settings)) {
      addIssue({
        code: 'INVALID_SETTINGS',
        name: 'Invalid settings object',
        category: 'schema',
        path: `${contentPrefix}settings`,
        location: 'Content → settings',
        current: typeof content.settings,
        expected: 'Object',
        explanation: 'content.settings must be an object.',
        suggestion: 'Remove or fix content.settings.',
        autoFixable: false,
      });
    } else {
      for (const key of Object.keys(content.settings)) {
        if (!allowedSettings.has(key)) {
          addIssue({
            code: 'EXTRA_PROPERTY',
            name: 'Unsupported setting',
            severity: 'warning',
            category: 'schema',
            path: `${contentPrefix}settings.${key}`,
            location: `Settings → ${key}`,
            current: key,
            expected: 'Supported presentation/PDF setting',
            explanation: `"${key}" is not a recognized BooksEngineX setting.`,
            suggestion: `Remove unsupported setting "${key}".`,
            autoFixable: !hasMeaningfulValue(content.settings[key]),
            fixKind: !hasMeaningfulValue(content.settings[key]) ? 'remove-empty-prop' : null,
          });
        }
      }
      const choices = { ...presentationChoices, orientation: ['portrait', 'landscape'] };
      for (const [key, opts] of Object.entries(choices)) {
        if (key in content.settings && !opts.includes(content.settings[key])) {
          addIssue({
            code: 'INVALID_SETTING_VALUE',
            name: `Unsupported settings.${key}`,
            category: 'schema',
            path: `${contentPrefix}settings.${key}`,
            location: `Settings → ${key}`,
            current: String(content.settings[key]),
            expected: opts.join(', '),
            explanation: `Value "${content.settings[key]}" is not valid for settings.${key}.`,
            suggestion: `Use one of: ${opts.join(', ')}.`,
            autoFixable: false,
          });
        }
      }
      for (const field of ['pdfHeader', 'pdfFooter']) {
        if (field in content.settings && typeof content.settings[field] === 'string' && !validPdfTemplateText(content.settings[field])) {
          addIssue({
            code: 'INVALID_PDF_VARIABLE',
            name: `Unknown PDF variable in ${field}`,
            category: 'schema',
            path: `${contentPrefix}settings.${field}`,
            location: `Settings → ${field}`,
            current: content.settings[field],
            expected: 'Valid PDF template variables only',
            explanation: `${field} contains an unknown {{variable}} placeholder.`,
            suggestion: 'Use only documented PDF template variables.',
            autoFixable: false,
          });
        }
      }
    }
  }

  // Block validator (recursive for answerBlocks & promptBlocks)
  const validateBlockNode = (block, bp, unitName, topicName, questionNumber, nested = false) => {
    const locationParts = [unitName, topicName, questionNumber ? `Question ${questionNumber}` : null].filter(Boolean);
    const baseLocation = locationParts.join(' → ') || 'Block';
    const blockId = typeof block?.id === 'string' ? block.id : '';
    const ctx = { unitName, topicName, questionNumber, blockId };

    if (!block || typeof block !== 'object' || Array.isArray(block)) {
      addIssue({
        code: 'INVALID_BLOCK',
        name: 'Invalid block entry',
        category: 'structure',
        path: bp,
        location: baseLocation,
        ...ctx,
        current: Array.isArray(block) ? 'array' : typeof block,
        expected: 'Block object { id, type, text, ... }',
        explanation: 'Every block must be a JSON object.',
        suggestion: 'Replace this entry with a valid block object.',
        autoFixable: false,
      });
      return;
    }

    checkId(block.id, `${bp}.id`, `${baseLocation} → ID`, ctx);

    const allowedBlockKeys = new Set([
      'id', 'type', 'text', 'promptBlocks', 'answer', 'answerBlocks', 'questionMeta',
      'options', 'correct', 'items', 'rows', 'url', 'assetId', 'caption', 'alignment', 'size',
    ]);
    for (const key of Object.keys(block)) {
      if (!allowedBlockKeys.has(key)) {
        const isChildContainer = JSON_CHILD_CONTAINER_KEYS.includes(key) && Array.isArray(block[key]) && block[key].length > 0;
        const isRawMarkup = JSON_RAW_MARKUP_KEYS.includes(key) && typeof block[key] === 'string' && block[key].trim().length > 0;
        const isUnsafeRaw = isRawMarkup && UNSAFE_HTML_RE.test(block[key]);
        if (isChildContainer && questionTypes.includes(block.type) && !nested) {
          addIssue({
            code: 'UNSUPPORTED_MARKUP_IN_BLOCK',
            name: `Unsupported markup in block ${blockId || '?'}.`,
            severity: 'error',
            category: 'structure',
            path: `${bp}.${key}`,
            location: `${baseLocation} → ${key}`,
            ...ctx,
            current: `${key} (${block[key].length} nested item(s))`,
            expected: 'answerBlocks (or promptBlocks) on question/mcq blocks',
            explanation: `Unsupported child container "${key}" on ${block.type} block "${blockId || '?'}".`,
            suggestion: `Move "${key}" entries into answerBlocks while preserving all content and IDs.`,
            autoFixable: true,
            fixKind: 'repair-json-block-markup',
          });
        } else if (isRawMarkup && !isUnsafeRaw) {
          addIssue({
            code: 'UNSUPPORTED_MARKUP_IN_BLOCK',
            name: `Unsupported markup in block ${blockId || '?'}.`,
            severity: 'error',
            category: 'structure',
            path: `${bp}.${key}`,
            location: `${baseLocation} → ${key}`,
            ...ctx,
            current: `${key}: ${block[key].slice(0, 60)}`,
            expected: 'text property on a rich-text or html block',
            explanation: `Unsupported markup property "${key}" on ${block.type} block "${blockId || '?'}".`,
            suggestion: `Move safe "${key}" content into "text" and convert block type to "rich-text" or "html" without losing content.`,
            autoFixable: true,
            fixKind: 'repair-json-block-markup',
          });
        } else {
          addIssue({
            code: isUnsafeRaw ? 'UNSAFE_HTML' : 'EXTRA_PROPERTY',
            name: isUnsafeRaw ? 'Unsafe HTML detected' : 'Unsupported block property',
            severity: hasMeaningfulValue(block[key]) ? 'error' : 'warning',
            category: isUnsafeRaw ? 'security' : 'schema',
            path: `${bp}.${key}`,
            location: `${baseLocation} → ${key}`,
            ...ctx,
            current: key,
            expected: 'Supported block property',
            explanation: isUnsafeRaw
              ? `Unsafe markup in "${key}" is blocked for security.`
              : `"${key}" is not allowed on a BooksEngineX block.`,
            suggestion: isUnsafeRaw
              ? `Manually remove unsafe markup from "${key}".`
              : hasMeaningfulValue(block[key])
                ? `Review and move "${key}" to a supported property (e.g. text, answer, answerBlocks, or questionMeta).`
                : `Remove empty unsupported property "${key}".`,
            autoFixable: !hasMeaningfulValue(block[key]) && !isUnsafeRaw,
            fixKind: !hasMeaningfulValue(block[key]) && !isUnsafeRaw ? 'remove-empty-prop' : null,
          });
        }
      }
    }

    const rawType = block.type;
    const validTypes = nested ? answerBlockTypes : blockTypes;
    const isValidType = typeof rawType === 'string' && validTypes.includes(rawType);
    const suggestedType = !isValidType ? suggestBlockType(rawType) : null;
    const effectiveType = isValidType ? rawType : (suggestedType && validTypes.includes(suggestedType) ? suggestedType : rawType);

    if (!isValidType) {
      const nestedQuestion = nested && questionTypes.includes(rawType);
      addIssue({
        code: nestedQuestion ? 'NESTED_QUESTION_NOT_ALLOWED' : 'UNSUPPORTED_BLOCK_TYPE',
        name: nestedQuestion ? 'Question block inside answer/prompt' : 'Unsupported block type',
        severity: 'error',
        category: 'schema',
        path: `${bp}.type`,
        location: `${baseLocation} → Block ${blockId || '?'}`,
        ...ctx,
        current: String(rawType ?? '(missing)'),
        expected: nested ? 'A non-question content block type' : 'A supported BooksEngineX block type',
        explanation: nestedQuestion
          ? `Block type "${rawType}" cannot be nested inside answerBlocks or promptBlocks.`
          : `"${rawType}" is not a supported block type in the BooksEngineX schema.`,
        suggestion: suggestedType && validTypes.includes(suggestedType)
          ? `Convert to the supported "${suggestedType}" block type while preserving all content.`
          : nestedQuestion
            ? 'Convert this nested block to "paragraph" or "rich-text".'
            : `Choose one of: ${validTypes.slice(0, 10).join(', ')}...`,
        autoFixable: Boolean(suggestedType && validTypes.includes(suggestedType)),
        fixKind: suggestedType && validTypes.includes(suggestedType) ? 'alias-block-type' : null,
        meta: suggestedType ? { suggestedType } : null,
      });
    }

    const isList = listTypes.includes(effectiveType);
    const textLimit = effectiveType === 'svg' ? BOOK_LIMITS.maxSvgLength : BOOK_LIMITS.maxTextLength;

    if (block.text === undefined || block.text === null) {
      addIssue({
        code: 'MISSING_TEXT_PROP',
        name: 'Missing text property',
        severity: (publishing && !isList && !['separator', 'table'].includes(effectiveType)) ? 'error' : 'warning',
        category: 'schema',
        path: `${bp}.text`,
        location: `${baseLocation} → Block ${blockId || '?'}`,
        ...ctx,
        current: '(missing)',
        expected: 'String (empty string "" allowed for separators/tables/lists)',
        explanation: 'Every BooksEngineX block requires a "text" string property.',
        suggestion: 'Add "text": "" safely.',
        autoFixable: true,
        fixKind: 'add-empty-text',
      });
    } else if (typeof block.text !== 'string') {
      addIssue({
        code: 'INVALID_TEXT_TYPE',
        name: 'Text must be a string',
        category: 'schema',
        path: `${bp}.text`,
        location: `${baseLocation} → Block ${blockId || '?'}`,
        ...ctx,
        current: typeof block.text,
        expected: 'String',
        explanation: 'Block text must be a plain string value.',
        suggestion: 'Convert text value to a string.',
        autoFixable: false,
      });
    } else {
      if (block.text.length > textLimit) {
        addIssue({
          code: 'BLOCK_TEXT_LIMIT',
          name: effectiveType === 'svg' ? 'SVG exceeds 30,000 character limit' : 'Block text exceeds 12,000 character limit',
          severity: 'error',
          category: 'limit',
          path: `${bp}.text`,
          location: `${baseLocation} → Block ${blockId || '?'}`,
          ...ctx,
          current: `${block.text.length.toLocaleString()} characters`,
          expected: `At most ${textLimit.toLocaleString()} characters`,
          explanation: `This ${effectiveType} block has ${block.text.length.toLocaleString()} characters (limit ${textLimit.toLocaleString()}).`,
          suggestion: effectiveType === 'svg' || effectiveType === 'equation' || effectiveType === 'inline-equation'
            ? 'Optimize SVG markup or simplify externally. Never split an SVG or equation at an arbitrary character boundary.'
            : 'Split this text into multiple consecutive blocks at natural paragraph or sentence boundaries without losing any words.',
          autoFixable: !['svg', 'equation', 'inline-equation'].includes(effectiveType),
          fixKind: !['svg', 'equation', 'inline-equation'].includes(effectiveType) ? 'split-oversized-text' : null,
        });
      }
      if (!block.text.isWellFormed() || UNSUPPORTED_CHARS_RE.test(block.text)) {
        addIssue({
          code: 'UNSUPPORTED_CHARACTERS',
          name: 'Control characters in text',
          category: 'syntax',
          path: `${bp}.text`,
          location: `${baseLocation} → Block ${blockId || '?'}`,
          ...ctx,
          current: '(contains control/unpaired characters)',
          expected: 'Clean UTF-8 text without control characters',
          explanation: 'The text contains invisible control characters or invalid Unicode surrogates rejected by the book editors.',
          suggestion: 'Strip unsupported control characters while preserving visible text.',
          autoFixable: true,
          fixKind: 'strip-control-chars',
        });
      }
      // Formatting & security checks
      if (effectiveType === 'svg') {
        if (UNSAFE_SVG_RE.test(block.text)) {
          addIssue({
            code: 'UNSAFE_SVG',
            name: 'Unsafe SVG content detected',
            severity: 'error',
            category: 'security',
            path: `${bp}.text`,
            location: `${baseLocation} → SVG ${blockId || '?'}`,
            ...ctx,
            current: 'Contains script/event handler/foreignObject',
            expected: 'Sanitized SVG geometry & text elements only',
            explanation: 'SVG diagrams must not contain scripts, event handlers, foreignObject or javascript: links.',
            suggestion: 'Remove unsafe tags/attributes from the SVG before importing.',
            autoFixable: false,
          });
        } else if (!/^\s*<svg\b/i.test(block.text) && block.text.trim()) {
          addIssue({
            code: 'INVALID_SVG_WRAP',
            name: 'SVG block does not start with <svg>',
            severity: 'warning',
            category: 'formatting',
            path: `${bp}.text`,
            location: `${baseLocation} → SVG ${blockId || '?'}`,
            ...ctx,
            current: block.text.trim().slice(0, 60),
            expected: '<svg viewBox="..." xmlns="http://www.w3.org/2000/svg">...</svg>',
            explanation: 'The reader diagram renderer requires a valid root <svg> element with viewBox or width/height.',
            suggestion: 'Ensure the SVG markup starts with <svg> and includes a valid viewBox.',
            autoFixable: false,
          });
        }
      } else if (effectiveType === 'rich-text' || effectiveType === 'html') {
        if (UNSAFE_HTML_RE.test(block.text)) {
          addIssue({
            code: 'UNSAFE_HTML',
            name: 'Unsafe HTML detected',
            severity: 'error',
            category: 'security',
            path: `${bp}.text`,
            location: `${baseLocation} → Block ${blockId || '?'}`,
            ...ctx,
            current: block.text.match(UNSAFE_HTML_RE)?.[0] || '(unsafe)',
            expected: 'Allowed safe HTML tags without scripts or event handlers',
            explanation: 'Scripts, styles, iframes, event handlers and javascript: URLs are blocked by DOMPurify.',
            suggestion: 'Remove the unsafe markup before importing.',
            autoFixable: false,
          });
        }
        if (hasMarkdownFormatting(block.text) && !/<[a-z]+>/i.test(block.text)) {
          addIssue({
            code: 'MARKDOWN_FORMATTING',
            name: 'Markdown formatting inside rich-text block',
            severity: 'warning',
            category: 'formatting',
            path: `${bp}.text`,
            location: `${baseLocation} → Block ${blockId || '?'}`,
            ...ctx,
            current: block.text.slice(0, 80),
            expected: 'HTML tags (<strong>, <em>, <mark>, <u>, <code>)',
            explanation: 'Rich-text blocks render HTML tags, not raw Markdown syntax like **bold**.',
            suggestion: 'Convert Markdown syntax to safe HTML tags (<strong>, <em>, <mark>, <u>, <code>).',
            autoFixable: true,
            fixKind: 'markdown-to-richtext',
          });
        }
      } else if (FORMATTABLE_PLAIN_TYPES.has(effectiveType)) {
        if (hasMarkdownFormatting(block.text)) {
          addIssue({
            code: 'MARKDOWN_FORMATTING',
            name: 'Markdown formatting in plain-text block',
            severity: 'warning',
            category: 'formatting',
            path: `${bp}.text`,
            location: `${baseLocation} → Block ${blockId || '?'}`,
            ...ctx,
            current: block.text.slice(0, 80),
            expected: 'rich-text block with HTML formatting tags',
            explanation: `Plain "${effectiveType}" blocks display literal **asterisks** instead of bold/italic formatting.`,
            suggestion: 'Convert to "rich-text" and transform Markdown (**bold**, *italic*, ==highlight==, `code`) to safe HTML tags.',
            autoFixable: true,
            fixKind: 'markdown-to-richtext',
          });
        } else if (hasInlineHtmlFormatting(block.text)) {
          addIssue({
            code: 'INLINE_HTML_IN_PLAIN',
            name: 'HTML tags inside plain-text block',
            severity: 'warning',
            category: 'formatting',
            path: `${bp}.text`,
            location: `${baseLocation} → Block ${blockId || '?'}`,
            ...ctx,
            current: block.text.slice(0, 80),
            expected: 'rich-text or html block type',
            explanation: `Plain "${effectiveType}" blocks escape HTML tags and show them as raw text (e.g. <strong>word</strong>) instead of formatting.`,
            suggestion: 'Convert block type to "rich-text" (or "html" for block elements) so formatting renders properly in SmartReaderX.',
            autoFixable: true,
            fixKind: 'upgrade-to-richtext',
          });
        } else {
          const detected = detectStructuredBlockFromText(block.text);
          if (detected) {
            addIssue({
              code: 'SMART_STRUCTURED_TEXT',
              name: `Detected ${detected.label} inside plain "${effectiveType}" block`,
              severity: 'warning',
              category: 'formatting',
              path: `${bp}.text`,
              location: `${baseLocation} → Block ${blockId || '?'}`,
              ...ctx,
              current: block.text.slice(0, 80),
              expected: `Canonical "${detected.type}" block`,
              explanation: `This "${effectiveType}" block contains ${detected.label} syntax that renders much better as a native "${detected.type}" block.`,
              suggestion: `Auto-convert to "${detected.type}" while preserving all items, rows and heading text.`,
              autoFixable: true,
              fixKind: 'smart-structure-text',
            });
          }
        }
      }
      if (publishing && !isList && !['separator', 'table'].includes(effectiveType) && !block.text.trim()) {
        addIssue({
          code: 'EMPTY_TEXT_PUBLISH',
          name: 'Empty block text at publish',
          category: 'schema',
          path: `${bp}.text`,
          location: `${baseLocation} → Block ${blockId || '?'}`,
          ...ctx,
          current: '""',
          expected: 'Non-empty text required when publishing',
          explanation: 'Published books require non-empty text for this block type.',
          suggestion: 'Add content or remove the empty block before publishing.',
          autoFixable: false,
        });
      }
    }

    // List validation
    if (isList) {
      if (!Array.isArray(block.items)) {
        addIssue({
          code: 'INVALID_LIST_ITEMS',
          name: 'Missing or invalid list items',
          category: 'structure',
          path: `${bp}.items`,
          location: `${baseLocation} → List ${blockId || '?'}`,
          ...ctx,
          current: typeof block.items,
          expected: 'Array of text strings (max 100 items)',
          explanation: `${effectiveType} requires an "items" array of strings.`,
          suggestion: typeof block.items === 'string'
            ? 'Split the text into a list of items.'
            : 'Add an "items": [] array.',
          autoFixable: typeof block.items === 'string' || block.items === undefined,
          fixKind: 'normalize-list-items',
        });
      } else {
        if (block.items.length > BOOK_LIMITS.maxListItems) {
          addIssue({
            code: 'LIST_ITEM_LIMIT',
            name: `List exceeds ${BOOK_LIMITS.maxListItems} items limit`,
            category: 'limit',
            path: `${bp}.items`,
            location: `${baseLocation} → List ${blockId || '?'}`,
            ...ctx,
            current: `${block.items.length} items`,
            expected: `At most ${BOOK_LIMITS.maxListItems} items per list`,
            explanation: `This list contains ${block.items.length} items (maximum allowed is ${BOOK_LIMITS.maxListItems}).`,
            suggestion: 'Split this list into multiple consecutive lists preserving all items and order.',
            autoFixable: true,
            fixKind: 'split-oversized-list',
          });
        }
        if (publishing && block.items.length === 0) {
          addIssue({
            code: 'EMPTY_LIST_PUBLISH',
            name: 'Empty list at publish',
            category: 'schema',
            path: `${bp}.items`,
            location: `${baseLocation} → List ${blockId || '?'}`,
            ...ctx,
            current: '[]',
            expected: 'At least 1 item when publishing',
            explanation: 'Published list blocks require at least one item.',
            suggestion: 'Add list items or remove the empty list.',
            autoFixable: false,
          });
        }
        block.items.forEach((item, i) => {
          if (item && typeof item === 'object' && typeof item.text === 'string') {
            addIssue({
              code: 'LIST_ITEM_OBJECT',
              name: 'List item is an object instead of string',
              category: 'structure',
              path: `${bp}.items[${i}]`,
              location: `${baseLocation} → List item ${i + 1}`,
              ...ctx,
              current: JSON.stringify(item).slice(0, 80),
              expected: 'Plain string',
              explanation: 'BooksEngineX list items must be strings, not { text: "..." } objects.',
              suggestion: 'Extract the text string from this item object.',
              autoFixable: true,
              fixKind: 'normalize-list-items',
            });
          } else if (typeof item === 'string' && item.length > BOOK_LIMITS.maxListItemLength) {
            addIssue({
              code: 'LIST_ITEM_LENGTH_LIMIT',
              name: 'List item exceeds 2,000 characters',
              category: 'limit',
              path: `${bp}.items[${i}]`,
              location: `${baseLocation} → List item ${i + 1}`,
              ...ctx,
              current: `${item.length.toLocaleString()} chars`,
              expected: `At most ${BOOK_LIMITS.maxListItemLength.toLocaleString()} characters`,
              explanation: 'Each list item can be at most 2,000 characters.',
              suggestion: 'Split this long item into smaller list items or a paragraph block manually.',
              autoFixable: false,
            });
          }
        });
      }
    } else if ('items' in block) {
      const recoverableItems = Array.isArray(block.items) && block.items.length > 0 &&
        ((questionTypes.includes(effectiveType) && !nested) || FORMATTABLE_PLAIN_TYPES.has(effectiveType));
      addIssue({
        code: recoverableItems ? 'UNSUPPORTED_MARKUP_IN_BLOCK' : 'EXTRA_PROPERTY',
        name: recoverableItems ? `Unsupported markup in block ${blockId || '?'}.` : '"items" requires a list block',
        severity: hasMeaningfulValue(block.items) ? 'error' : 'warning',
        category: recoverableItems ? 'structure' : 'schema',
        path: `${bp}.items`,
        location: `${baseLocation} → Block ${blockId || '?'}`,
        ...ctx,
        current: `items on type "${effectiveType}"`,
        expected: 'Block type ordered-list, unordered-list, or checklist',
        explanation: 'Only list blocks may carry an "items" property.',
        suggestion: recoverableItems
          ? (questionTypes.includes(effectiveType)
            ? 'Move "items" into an unordered-list inside answerBlocks.'
            : 'Convert this block to "unordered-list" preserving its text as the list heading.')
          : hasMeaningfulValue(block.items)
            ? 'Change block type to unordered-list or move items manually.'
            : 'Remove empty "items" property.',
        autoFixable: !hasMeaningfulValue(block.items) || recoverableItems,
        fixKind: recoverableItems ? 'repair-json-block-markup' : (!hasMeaningfulValue(block.items) ? 'remove-empty-prop' : null),
      });
    }

    // Table validation
    if (effectiveType === 'table') {
      if (!Array.isArray(block.rows)) {
        addIssue({
          code: 'INVALID_TABLE_ROWS',
          name: 'Missing or invalid table rows',
          category: 'structure',
          path: `${bp}.rows`,
          location: `${baseLocation} → Table ${blockId || '?'}`,
          ...ctx,
          current: typeof block.rows,
          expected: 'Array of equal-length string arrays (rows)',
          explanation: 'Table blocks require a 2D "rows" array where row 0 is the column header.',
          suggestion: 'Add a "rows" array of string arrays.',
          autoFixable: false,
        });
      } else {
        if (block.rows.length > BOOK_LIMITS.maxTableRows) {
          addIssue({
            code: 'TABLE_ROW_LIMIT',
            name: `Table exceeds ${BOOK_LIMITS.maxTableRows} rows limit`,
            category: 'limit',
            path: `${bp}.rows`,
            location: `${baseLocation} → Table ${blockId || '?'}`,
            ...ctx,
            current: `${block.rows.length} rows`,
            expected: `At most ${BOOK_LIMITS.maxTableRows} rows per table`,
            explanation: `This table has ${block.rows.length} rows (limit ${BOOK_LIMITS.maxTableRows}).`,
            suggestion: 'Split this table into multiple consecutive tables, repeating the header row in each part.',
            autoFixable: true,
            fixKind: 'split-oversized-table',
          });
        }
        const maxWidth = block.rows.reduce((m, r) => Array.isArray(r) ? Math.max(m, r.length) : m, 0);
        if (maxWidth > BOOK_LIMITS.maxTableCols) {
          addIssue({
            code: 'TABLE_COL_LIMIT',
            name: `Table exceeds ${BOOK_LIMITS.maxTableCols} columns limit`,
            category: 'limit',
            path: `${bp}.rows`,
            location: `${baseLocation} → Table ${blockId || '?'}`,
            ...ctx,
            current: `${maxWidth} columns`,
            expected: `At most ${BOOK_LIMITS.maxTableCols} columns`,
            explanation: `Table rows can have at most ${BOOK_LIMITS.maxTableCols} columns.`,
            suggestion: 'Restructure wide table into fewer columns or split into two comparison tables manually.',
            autoFixable: false,
          });
        }
        const headerWidth = Array.isArray(block.rows[0]) ? block.rows[0].length : 0;
        block.rows.forEach((row, r) => {
          if (!Array.isArray(row)) {
            addIssue({
              code: 'INVALID_TABLE_ROW',
              name: 'Table row is not an array',
              category: 'structure',
              path: `${bp}.rows[${r}]`,
              location: `${baseLocation} → Table row ${r + 1}`,
              ...ctx,
              current: typeof row,
              expected: 'Array of cell strings',
              explanation: 'Every table row must be an array of strings.',
              suggestion: 'Convert row into an array of strings.',
              autoFixable: false,
            });
            return;
          }
          if (row.length !== headerWidth) {
            addIssue({
              code: 'TABLE_ROW_WIDTH',
              name: 'Uneven table row width',
              category: 'structure',
              path: `${bp}.rows[${r}]`,
              location: `${baseLocation} → Table row ${r + 1}`,
              ...ctx,
              current: `${row.length} columns`,
              expected: `${headerWidth} columns (matching header)`,
              explanation: `Row ${r + 1} has ${row.length} cells while the header has ${headerWidth}.`,
              suggestion: 'Pad shorter rows with empty "" cells to match the widest row without deleting any existing cells.',
              autoFixable: true,
              fixKind: 'pad-table-rows',
            });
          }
          row.forEach((cell, c) => {
            if (format === 'html' && r === 0 && typeof cell === 'string' && !cell.trim()) {
              addIssue({
                code: 'EMPTY_TABLE_HEADER', name: 'Empty table header cell', severity: publishing ? 'error' : 'warning',
                category: 'structure', path: `${bp}.rows[0][${c}]`,
                location: `${baseLocation} → Header cell ${c + 1}`, ...ctx, current: '(empty)', expected: '—',
                explanation: 'Publishing requires a value in every header cell.',
                suggestion: 'Use an em dash as the placeholder.', autoFixable: true, fixKind: 'fill-empty-table-header',
              });
            }
            if (typeof cell === 'string' && cell.length > BOOK_LIMITS.maxTableCellLength) {
              addIssue({
                code: 'TABLE_CELL_LENGTH_LIMIT',
                name: 'Table cell exceeds 2,000 characters',
                category: 'limit',
                path: `${bp}.rows[${r}][${c}]`,
                location: `${baseLocation} → Row ${r + 1}, Col ${c + 1}`,
                ...ctx,
                current: `${cell.length.toLocaleString()} chars`,
                expected: `At most ${BOOK_LIMITS.maxTableCellLength.toLocaleString()} chars`,
                explanation: 'Each table cell must be 2,000 characters or fewer.',
                suggestion: 'Move long explanations out of the table cell into a paragraph block below.',
                autoFixable: false,
              });
            }
          });
        });
      }
    } else if ('rows' in block) {
      const recoverableRows = Array.isArray(block.rows) && block.rows.length > 0 &&
        ((questionTypes.includes(effectiveType) && !nested) || FORMATTABLE_PLAIN_TYPES.has(effectiveType));
      addIssue({
        code: recoverableRows ? 'UNSUPPORTED_MARKUP_IN_BLOCK' : 'EXTRA_PROPERTY',
        name: recoverableRows ? `Unsupported markup in block ${blockId || '?'}.` : '"rows" requires a table block',
        severity: hasMeaningfulValue(block.rows) ? 'error' : 'warning',
        category: recoverableRows ? 'structure' : 'schema',
        path: `${bp}.rows`,
        location: `${baseLocation} → Block ${blockId || '?'}`,
        ...ctx,
        current: `rows on type "${effectiveType}"`,
        expected: 'Block type "table"',
        explanation: 'Only table blocks may carry a "rows" property.',
        suggestion: recoverableRows
          ? (questionTypes.includes(effectiveType)
            ? 'Move "rows" into a table block inside answerBlocks.'
            : 'Convert this block to "table" preserving its text as the table caption.')
          : hasMeaningfulValue(block.rows)
            ? 'Change block type to "table".'
            : 'Remove empty "rows" property.',
        autoFixable: !hasMeaningfulValue(block.rows) || recoverableRows,
        fixKind: recoverableRows ? 'repair-json-block-markup' : (!hasMeaningfulValue(block.rows) ? 'remove-empty-prop' : null),
      });
    }

    // Links & image
    if (linkTypes.includes(effectiveType)) {
      const url = block.url;
      if (url === undefined || url === null) {
        addIssue({
          code: 'MISSING_URL',
          name: 'Missing URL',
          severity: publishing ? 'error' : 'warning',
          category: 'schema',
          path: `${bp}.url`,
          location: `${baseLocation} → Block ${blockId || '?'}`,
          ...ctx,
          current: '(missing)',
          expected: effectiveType === 'internal-link' ? 'Site path starting with /' : 'HTTPS URL',
          explanation: `${effectiveType} requires a "url" property.`,
          suggestion: 'Add a valid URL or site path.',
          autoFixable: !publishing,
          fixKind: !publishing ? 'add-empty-url' : null,
        });
      } else if (url && !supportedBookUrl(url, effectiveType === 'internal-link')) {
        addIssue({
          code: 'INVALID_URL',
          name: 'Unsupported URL format',
          category: 'security',
          path: `${bp}.url`,
          location: `${baseLocation} → Block ${blockId || '?'}`,
          ...ctx,
          current: String(url),
          expected: effectiveType === 'internal-link' ? 'Relative path starting with / (not //)' : 'HTTPS URL without credentials',
          explanation: 'Only safe HTTPS URLs (for external links/images) or same-site relative paths (for internal links) are permitted.',
          suggestion: 'Use an https:// URL or a /path internal link.',
          autoFixable: false,
        });
      }
    } else if ('url' in block) {
      addIssue({
        code: 'EXTRA_PROPERTY',
        name: '"url" requires a link or image block',
        severity: hasMeaningfulValue(block.url) ? 'error' : 'warning',
        category: 'schema',
        path: `${bp}.url`,
        location: `${baseLocation} → Block ${blockId || '?'}`,
        ...ctx,
        current: `url on type "${effectiveType}"`,
        expected: 'Block type image, internal-link, or external-link',
        explanation: 'Only link/image blocks support the "url" property.',
        suggestion: hasMeaningfulValue(block.url) ? 'Review block type.' : 'Remove empty "url" property.',
        autoFixable: !hasMeaningfulValue(block.url),
        fixKind: !hasMeaningfulValue(block.url) ? 'remove-empty-prop' : null,
      });
    }

    // Managed image fields
    if (effectiveType === 'managed-image') {
      if (typeof block.assetId !== 'string' || !/^[a-f0-9]{64}$/.test(block.assetId)) {
        addIssue({
          code: 'INVALID_ASSET_ID',
          name: 'Invalid managed image assetId',
          category: 'schema',
          path: `${bp}.assetId`,
          location: `${baseLocation} → Managed Image`,
          ...ctx,
          current: String(block.assetId ?? '(missing)'),
          expected: '64-character lowercase hexadecimal SHA-256 asset ID',
          explanation: 'Managed images must reference an uploaded asset in the Media Library.',
          suggestion: 'Upload the image via Media Library and paste its assetId.',
          autoFixable: false,
        });
      }
    } else {
      for (const field of ['assetId', 'caption', 'alignment', 'size']) {
        if (field in block) {
          addIssue({
            code: 'EXTRA_PROPERTY',
            name: `"${field}" requires a managed-image block`,
            severity: hasMeaningfulValue(block[field]) ? 'error' : 'warning',
            category: 'schema',
            path: `${bp}.${field}`,
            location: `${baseLocation} → Block ${blockId || '?'}`,
            ...ctx,
            current: `${field} on type "${effectiveType}"`,
            expected: 'managed-image block type',
            explanation: `Field "${field}" is only valid on managed-image blocks.`,
            suggestion: hasMeaningfulValue(block[field])
              ? 'Append caption text to the block or move it into a separate paragraph.'
              : `Remove empty "${field}" property.`,
            autoFixable: !hasMeaningfulValue(block[field]),
            fixKind: !hasMeaningfulValue(block[field]) ? 'remove-empty-prop' : null,
          });
        }
      }
    }

    // Question & MCQ fields
    if (questionTypes.includes(effectiveType) && !nested) {
      const qNum = block.questionMeta?.number || questionNumber;
      for (const partField of ['promptBlocks', 'answerBlocks']) {
        if (partField in block) {
          if (!Array.isArray(block[partField])) {
            addIssue({
              code: 'INVALID_NESTED_BLOCKS',
              name: `${partField} must be an array`,
              category: 'structure',
              path: `${bp}.${partField}`,
              location: `${baseLocation} → ${partField}`,
              ...ctx,
              current: typeof block[partField],
              expected: `Array of up to ${BOOK_LIMITS.maxAnswerBlocks} content blocks`,
              explanation: `${partField} must be an array of non-question content blocks.`,
              suggestion: `Wrap the content inside an array for ${partField}.`,
              autoFixable: false,
            });
          } else {
            if (partField === 'answerBlocks') {
              usage.maxAnswerBlocksInQuestion = Math.max(usage.maxAnswerBlocksInQuestion, block[partField].length);
            }
            if (block[partField].length > BOOK_LIMITS.maxAnswerBlocks) {
              addIssue({
                code: 'ANSWER_BLOCK_LIMIT',
                name: `${partField} exceeds ${BOOK_LIMITS.maxAnswerBlocks} blocks limit`,
                category: 'limit',
                path: `${bp}.${partField}`,
                location: `${baseLocation} → ${partField}`,
                ...ctx,
                current: `${block[partField].length} blocks`,
                expected: `At most ${BOOK_LIMITS.maxAnswerBlocks} blocks`,
                explanation: `Questions support at most ${BOOK_LIMITS.maxAnswerBlocks} nested ${partField}.`,
                suggestion: 'Merge adjacent plain-text paragraphs within the limit without losing any words.',
                autoFixable: true,
                fixKind: 'compact-answer-blocks',
              });
            }
            block[partField].forEach((part, pIdx) => {
              validateBlockNode(part, `${bp}.${partField}[${pIdx}]`, unitName, topicName, qNum, true);
            });
          }
        }
      }
      if (typeof block.answer === 'string' && block.answer.length > BOOK_LIMITS.maxTextLength) {
        addIssue({
          code: 'ANSWER_TEXT_LIMIT',
          name: 'Answer text exceeds 12,000 characters',
          category: 'limit',
          path: `${bp}.answer`,
          location: `${baseLocation} → answer`,
          ...ctx,
          current: `${block.answer.length.toLocaleString()} chars`,
          expected: `At most ${BOOK_LIMITS.maxTextLength.toLocaleString()} chars`,
          explanation: 'Plain answer text exceeds the 12,000 character limit.',
          suggestion: 'Split long answer text into answerBlocks paragraphs.',
          autoFixable: true,
          fixKind: 'split-oversized-answer',
        });
      }
      if (typeof block.answer === 'string' && hasMarkdownFormatting(block.answer)) {
        addIssue({
          code: 'MARKDOWN_FORMATTING',
          name: 'Markdown formatting inside plain answer',
          severity: 'warning',
          category: 'formatting',
          path: `${bp}.answer`,
          location: `${baseLocation} → answer`,
          ...ctx,
          current: block.answer.slice(0, 80),
          expected: 'rich-text answerBlock for formatted text',
          explanation: 'Plain "answer" fields do not render Markdown syntax like **bold**.',
          suggestion: 'Move formatted answer into a rich-text block inside answerBlocks while preserving all content.',
          autoFixable: true,
          fixKind: 'answer-markdown-to-richtext',
        });
      }
      if (publishing && effectiveType === 'question' && !block.answer?.trim() &&
          !(Array.isArray(block.answerBlocks) && block.answerBlocks.some(p => p && p.type !== 'separator'))) {
        addIssue({
          code: 'MISSING_ANSWER',
          name: 'Missing answer for published question',
          category: 'schema',
          path: `${bp}.answer`,
          location: `${baseLocation} → answer`,
          ...ctx,
          current: '(empty)',
          expected: 'Non-empty answer or at least one content answerBlock',
          explanation: 'Published open questions require either plain answer text or a rich answer block.',
          suggestion: 'Add the correct answer manually (the validator never invents answers).',
          autoFixable: false,
        });
      }
      if (block.questionMeta !== undefined) {
        const meta = block.questionMeta;
        if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
          addIssue({
            code: 'INVALID_QUESTION_META',
            name: 'Invalid questionMeta',
            category: 'schema',
            path: `${bp}.questionMeta`,
            location: `${baseLocation} → questionMeta`,
            ...ctx,
            current: typeof meta,
            expected: 'Object',
            explanation: 'questionMeta must be an object.',
            suggestion: 'Fix or remove questionMeta.',
            autoFixable: false,
          });
        } else {
          if ('kind' in meta && (!Object.hasOwn(questionKinds, meta.kind) || (['mcq', 'boolean'].includes(meta.kind) !== (effectiveType === 'mcq')))) {
            addIssue({
              code: 'QUESTION_KIND_MISMATCH',
              name: 'questionMeta.kind does not match block type',
              category: 'schema',
              path: `${bp}.questionMeta.kind`,
              location: `${baseLocation} → questionMeta.kind`,
              ...ctx,
              current: `${meta.kind} on ${effectiveType}`,
              expected: effectiveType === 'mcq' ? 'mcq or boolean' : 'short, long, essay, definition, numerical, worked, blanks, or other',
              explanation: 'mcq/boolean kinds belong on mcq blocks; other kinds belong on question blocks.',
              suggestion: 'Update questionMeta.kind to match the question type.',
              autoFixable: false,
            });
          }
        }
      }
    } else if (!questionTypes.includes(effectiveType)) {
      for (const qField of ['answer', 'answerBlocks', 'promptBlocks', 'questionMeta']) {
        if (qField in block) {
          addIssue({
            code: 'EXTRA_PROPERTY',
            name: `"${qField}" requires a question or mcq block`,
            severity: hasMeaningfulValue(block[qField]) ? 'error' : 'warning',
            category: 'schema',
            path: `${bp}.${qField}`,
            location: `${baseLocation} → Block ${blockId || '?'}`,
            ...ctx,
            current: `${qField} on type "${effectiveType}"`,
            expected: 'question or mcq block',
            explanation: `Field "${qField}" is only valid on question/mcq blocks.`,
            suggestion: hasMeaningfulValue(block[qField]) ? 'Change block type to "question".' : `Remove empty "${qField}".`,
            autoFixable: !hasMeaningfulValue(block[qField]),
            fixKind: !hasMeaningfulValue(block[qField]) ? 'remove-empty-prop' : null,
          });
        }
      }
    }

    // MCQ options & correct index
    if (effectiveType === 'mcq' && !nested) {
      if (!Array.isArray(block.options) || block.options.length < BOOK_LIMITS.minMcqOptions || block.options.length > BOOK_LIMITS.maxMcqOptions) {
        addIssue({
          code: 'INVALID_MCQ_OPTIONS',
          name: 'Invalid MCQ options count',
          category: 'schema',
          path: `${bp}.options`,
          location: `${baseLocation} → options`,
          ...ctx,
          current: Array.isArray(block.options) ? `${block.options.length} choices` : typeof block.options,
          expected: `${BOOK_LIMITS.minMcqOptions} to ${BOOK_LIMITS.maxMcqOptions} choices`,
          explanation: 'MCQs require between 2 and 8 answer choices.',
          suggestion: 'Provide 2 to 8 option strings (the validator never invents options).',
          autoFixable: false,
        });
      }
      const optionCount = Array.isArray(block.options) ? block.options.length : 0;
      const isStrIndex = typeof block.correct === 'string' && (/^\d+$/.test(block.correct.trim()) || /^[A-Ha-h]$/.test(block.correct.trim()));
      if (!Number.isInteger(block.correct) || block.correct < 0 || (optionCount > 0 && block.correct >= optionCount)) {
        addIssue({
          code: 'INVALID_MCQ_CORRECT',
          name: 'Invalid MCQ correct index',
          category: 'schema',
          path: `${bp}.correct`,
          location: `${baseLocation} → correct`,
          ...ctx,
          current: JSON.stringify(block.correct),
          expected: `Zero-based integer index 0 to ${Math.max(0, optionCount - 1)}`,
          explanation: 'The correct choice must be a zero-based integer index pointing to one of the options.',
          suggestion: isStrIndex ? 'Convert string index/letter to a zero-based integer.' : 'Select the correct option index manually.',
          autoFixable: isStrIndex,
          fixKind: isStrIndex ? 'normalize-mcq-correct' : null,
        });
      }
    } else if (effectiveType !== 'mcq') {
      for (const f of ['options', 'correct']) {
        if (f in block) {
          addIssue({
            code: 'EXTRA_PROPERTY',
            name: `"${f}" requires an mcq block`,
            severity: hasMeaningfulValue(block[f]) ? 'error' : 'warning',
            category: 'schema',
            path: `${bp}.${f}`,
            location: `${baseLocation} → Block ${blockId || '?'}`,
            ...ctx,
            current: `${f} on type "${effectiveType}"`,
            expected: 'mcq block type',
            explanation: `Field "${f}" is only valid on mcq blocks.`,
            suggestion: hasMeaningfulValue(block[f]) ? 'Change block type to "mcq".' : `Remove empty "${f}".`,
            autoFixable: !hasMeaningfulValue(block[f]),
            fixKind: !hasMeaningfulValue(block[f]) ? 'remove-empty-prop' : null,
          });
        }
      }
    }
  };

  // Validate units -> topics -> blocks
  if (!Array.isArray(content.units)) {
    addIssue({
      code: 'INVALID_UNITS',
      name: 'Missing or invalid units array',
      category: 'structure',
      path: `${contentPrefix}units`,
      location: 'Content → units',
      current: typeof content.units,
      expected: 'Array of unit objects (max 100)',
      explanation: 'Content must contain a "units" array.',
      suggestion: 'Provide an array of units.',
      autoFixable: false,
    });
  } else {
    usage.units = content.units.length;
    if (content.units.length > BOOK_LIMITS.maxUnits) {
      addIssue({
        code: 'UNIT_LIMIT',
        name: `Units exceed ${BOOK_LIMITS.maxUnits} limit`,
        category: 'limit',
        path: `${contentPrefix}units`,
        location: 'Book → Units',
        current: `${content.units.length} units`,
        expected: `At most ${BOOK_LIMITS.maxUnits} units`,
        explanation: 'A book can contain at most 100 units/chapters.',
        suggestion: 'Split this book into two separate volumes.',
        autoFixable: false,
      });
    }
    if (publishing && content.units.length === 0) {
      addIssue({
        code: 'EMPTY_UNITS_PUBLISH',
        name: 'No units to publish',
        category: 'schema',
        path: `${contentPrefix}units`,
        location: 'Book → Units',
        current: '[]',
        expected: 'At least 1 unit when publishing',
        explanation: 'Published books must contain at least one unit.',
        suggestion: 'Add at least one chapter/unit before publishing.',
        autoFixable: false,
      });
    }

    content.units.forEach((unit, u) => {
      const up = `${contentPrefix}units[${u}]`;
      const unitName = unit?.title || `Unit ${u + 1}`;
      if (!unit || typeof unit !== 'object' || Array.isArray(unit)) {
        addIssue({
          code: 'INVALID_UNIT',
          name: 'Invalid unit entry',
          category: 'structure',
          path: up,
          location: unitName,
          unitName,
          current: typeof unit,
          expected: 'Unit object { id, title, topics }',
          explanation: 'Each unit must be an object.',
          suggestion: 'Replace with a valid unit object.',
          autoFixable: false,
        });
        return;
      }
      checkId(unit.id, `${up}.id`, `${unitName} → ID`, { unitName });
      if (typeof unit.title !== 'string' || !unit.title.trim()) {
        addIssue({
          code: 'MISSING_UNIT_TITLE',
          name: 'Missing unit title',
          category: 'schema',
          path: `${up}.title`,
          location: unitName,
          unitName,
          current: String(unit.title ?? ''),
          expected: 'Non-empty string up to 180 characters',
          explanation: 'Every unit requires a non-empty title.',
          suggestion: 'Add a descriptive chapter/unit title.',
          autoFixable: false,
        });
      } else if (unit.title.length > BOOK_LIMITS.maxUnitTitleLength) {
        addIssue({
          code: 'UNIT_TITLE_LIMIT',
          name: 'Unit title exceeds 180 characters',
          category: 'limit',
          path: `${up}.title`,
          location: unitName,
          unitName,
          current: `${unit.title.length} chars`,
          expected: `At most ${BOOK_LIMITS.maxUnitTitleLength} chars`,
          explanation: 'Unit titles must be 180 characters or fewer.',
          suggestion: 'Shorten the unit title manually.',
          autoFixable: false,
        });
      }
      if (!Array.isArray(unit.topics)) {
        addIssue({
          code: 'INVALID_TOPICS',
          name: 'Missing or invalid topics array',
          category: 'structure',
          path: `${up}.topics`,
          location: unitName,
          unitName,
          current: typeof unit.topics,
          expected: 'Array of topic objects (max 100)',
          explanation: 'Each unit requires a "topics" array.',
          suggestion: 'Add a "topics": [] array.',
          autoFixable: unit.topics === undefined,
          fixKind: unit.topics === undefined ? 'add-empty-topics' : null,
        });
        return;
      }
      usage.maxTopicsInUnit = Math.max(usage.maxTopicsInUnit, unit.topics.length);
      if (unit.topics.length > BOOK_LIMITS.maxTopics) {
        addIssue({
          code: 'TOPIC_LIMIT',
          name: `Unit exceeds ${BOOK_LIMITS.maxTopics} topics limit`,
          category: 'limit',
          path: `${up}.topics`,
          location: unitName,
          unitName,
          current: `${unit.topics.length} topics`,
          expected: `At most ${BOOK_LIMITS.maxTopics} topics per unit`,
          explanation: `"${unitName}" has ${unit.topics.length} topics (limit ${BOOK_LIMITS.maxTopics}).`,
          suggestion: 'Move excess topics into a new chapter/unit.',
          autoFixable: false,
        });
      }
      unit.topics.forEach((topic, t) => {
        const tp = `${up}.topics[${t}]`;
        const topicName = topic?.title || `Topic ${t + 1}`;
        if (!topic || typeof topic !== 'object' || Array.isArray(topic)) {
          addIssue({
            code: 'INVALID_TOPIC',
            name: 'Invalid topic entry',
            category: 'structure',
            path: tp,
            location: `${unitName} → ${topicName}`,
            unitName,
            topicName,
            current: typeof topic,
            expected: 'Topic object { id, title, blocks }',
            explanation: 'Each topic must be an object.',
            suggestion: 'Replace with a valid topic object.',
            autoFixable: false,
          });
          return;
        }
        checkId(topic.id, `${tp}.id`, `${unitName} → ${topicName} → ID`, { unitName, topicName });
        if (typeof topic.title !== 'string' || !topic.title.trim()) {
          addIssue({
            code: 'MISSING_TOPIC_TITLE',
            name: 'Missing topic title',
            category: 'schema',
            path: `${tp}.title`,
            location: `${unitName} → ${topicName}`,
            unitName,
            topicName,
            current: String(topic.title ?? ''),
            expected: 'Non-empty string up to 180 characters',
            explanation: 'Every topic requires a non-empty title.',
            suggestion: 'Add a descriptive topic title.',
            autoFixable: false,
          });
        } else if (topic.title.length > BOOK_LIMITS.maxTopicTitleLength) {
          addIssue({
            code: 'TOPIC_TITLE_LIMIT',
            name: 'Topic title exceeds 180 characters',
            category: 'limit',
            path: `${tp}.title`,
            location: `${unitName} → ${topicName}`,
            unitName,
            topicName,
            current: `${topic.title.length} chars`,
            expected: `At most ${BOOK_LIMITS.maxTopicTitleLength} chars`,
            explanation: 'Topic titles must be 180 characters or fewer.',
            suggestion: 'Shorten the topic title manually.',
            autoFixable: false,
          });
        }
        if (!Array.isArray(topic.blocks)) {
          addIssue({
            code: 'INVALID_BLOCKS',
            name: 'Missing or invalid blocks array',
            category: 'structure',
            path: `${tp}.blocks`,
            location: `${unitName} → ${topicName}`,
            unitName,
            topicName,
            current: typeof topic.blocks,
            expected: 'Array of block objects (max 150)',
            explanation: 'Each topic requires a "blocks" array.',
            suggestion: 'Add a "blocks": [] array.',
            autoFixable: topic.blocks === undefined,
            fixKind: topic.blocks === undefined ? 'add-empty-blocks' : null,
          });
          return;
        }
        usage.maxBlocksInTopic = Math.max(usage.maxBlocksInTopic, topic.blocks.length);
        if (topic.blocks.length > BOOK_LIMITS.maxBlocks) {
          const parts = Math.ceil(topic.blocks.length / BOOK_LIMITS.maxBlocks);
          addIssue({
            code: 'TOPIC_BLOCK_LIMIT',
            name: `Blocks must contain at most ${BOOK_LIMITS.maxBlocks} items`,
            category: 'limit',
            path: `${tp}.blocks`,
            location: `${unitName} → ${topicName}`,
            unitName,
            topicName,
            current: `${topic.blocks.length} blocks`,
            expected: `At most ${BOOK_LIMITS.maxBlocks} blocks per topic`,
            explanation: `"${topicName}" has ${topic.blocks.length} blocks, exceeding the limit of ${BOOK_LIMITS.maxBlocks} blocks per topic.`,
            suggestion: `Split "${topicName}" safely into ${parts} ordered topics (${topicName} (Part 1)…(Part ${parts})) while preserving all block IDs, question order and complete answers.`,
            autoFixable: unit.topics.length + (parts - 1) <= BOOK_LIMITS.maxTopics,
            fixKind: 'split-oversized-topic',
            meta: { unitIndex: u, topicIndex: t, parts },
          });
        }
        let qCount = 0;
        topic.blocks.forEach((block, b) => {
          if (block && questionTypes.includes(block.type)) qCount++;
          const qNum = block && questionTypes.includes(block.type) ? String(block.questionMeta?.number || qCount) : '';
          validateBlockNode(block, `${tp}.blocks[${b}]`, unitName, topicName, qNum, false);
        });
      });
    });
  }

  // Encoded content byte size check
  try {
    usage.contentBytes = new TextEncoder().encode(JSON.stringify(content)).byteLength;
    if (usage.contentBytes > BOOK_LIMITS.maxContentBytes) {
      addIssue({
        code: 'CONTENT_SIZE_LIMIT',
        name: 'Book content exceeds 1000 KiB limit',
        severity: 'error',
        category: 'limit',
        path: contentPrefix ? 'content' : 'units',
        location: 'Whole book',
        current: `${(usage.contentBytes / 1024).toFixed(1)} KiB`,
        expected: 'At most 1000.0 KiB',
        explanation: `Encoded book content is ${(usage.contentBytes / 1024).toFixed(1)} KiB, exceeding the 1000 KiB storage limit. Content is never truncated automatically.`,
        suggestion: 'Split this book into Part 1 / Part 2 volumes, or move large inline SVGs/images into the Media Library as managed-image blocks.',
        autoFixable: false,
      });
    }
  } catch { /* ignore stringify failures */ }

  // Duplicate detection warning when appending to existing book
  if (existingBook?.content?.units && content?.units && options.operation === 'append') {
    const existingIds = new Set();
    for (const u of existingBook.content.units) {
      existingIds.add(u.id);
      for (const t of u.topics || []) {
        existingIds.add(t.id);
        for (const b of t.blocks || []) {
          existingIds.add(b.id);
          for (const p of [...(b.promptBlocks || []), ...(b.answerBlocks || [])]) existingIds.add(p.id);
        }
      }
    }
    const overlapping = [];
    for (const u of content.units) {
      if (existingIds.has(u.id)) overlapping.push(u.id);
      for (const t of u.topics || []) {
        if (existingIds.has(t.id)) overlapping.push(t.id);
        for (const b of t.blocks || []) {
          if (existingIds.has(b.id)) overlapping.push(b.id);
        }
      }
    }
    if (overlapping.length > 0) {
      addIssue({
        code: 'APPEND_DUPLICATE_IDS',
        name: 'Possible duplicate import detected',
        severity: 'warning',
        category: 'id',
        path: `${contentPrefix}units`,
        location: 'Import operation (Append)',
        current: `${overlapping.length} ID${overlapping.length === 1 ? '' : 's'} already exist in this book`,
        expected: 'Unique IDs when appending, or switch operation to Replace',
        explanation: 'Appending content that shares IDs with the existing book may be an accidental duplicate import.',
        suggestion: 'Switch Operation to "Replace destination" if updating existing content, or use Fix All Safe Issues to assign fresh IDs to appended copies.',
        autoFixable: true,
        fixKind: 'rekey-appended-ids',
      });
    }
  }

  return buildResult(issues, usage, mode, input, publishing);
}

function buildResult(issues, usage, mode, input, publishing = false) {
  let strictError = null;
  if (input && typeof input === 'object' && !Array.isArray(input) && input.content) {
    try {
      validateBook(input, { publishing });
    } catch (err) {
      strictError = err.message;
    }
  } else if (input && typeof input === 'object' && !Array.isArray(input) && Array.isArray(input.units)) {
    try {
      validateBook({ title: 'Book', slug: 'book', content: input }, { publishing });
    } catch (err) {
      strictError = err.message;
    }
  }

  const errors = issues.filter(i => i.severity === 'error').length;
  const warnings = issues.filter(i => i.severity === 'warning').length;
  const formatting = issues.filter(i => i.category === 'formatting').length;
  const autoFixable = issues.filter(i => i.autoFixable).length;
  const manualReview = issues.filter(i => i.severity === 'error' && !i.autoFixable).length;
  const strictValid = !strictError && errors === 0;
  const status = strictValid && warnings === 0
    ? 'valid'
    : errors === 0 && warnings > 0
      ? 'warnings'
      : autoFixable > 0 && manualReview === 0
        ? 'fixable'
        : 'invalid';

  return {
    valid: strictValid,
    strictValid,
    mode,
    status,
    summary: { errors, warnings, formatting, autoFixable, manualReview },
    usage,
    issues,
    strictError,
  };
}

/**
 * Apply all safe deterministic fixes to a parsed book/content object.
 * Preserves 100% of educational content, existing valid IDs, ordering, and answers.
 */
export function applyAllSafeFixes(input, options = {}) {
  const { expectedId = null, scope = 'book', fixFormatting = true, existingBook = null, operation = 'replace', onlyIssue = null, fillEmptyTableHeaders = false } = options;
  const value = structuredClone(input);
  const changes = [];
  const shouldApply = (kind) => !onlyIssue || onlyIssue.fixKind === kind;

  const isContentOnly = value && typeof value === 'object' && !Array.isArray(value) && value.content === undefined && Array.isArray(value.units);
  const content = isContentOnly ? value : value?.content;

  // Book-level fixes
  if (!isContentOnly && value && typeof value === 'object') {
    if (shouldApply('normalize-slug') && typeof value.slug === 'string' && !slugPattern.test(value.slug)) {
      const next = value.slug.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 90).replace(/^-|-$/g, '') || 'book-' + newId().slice(0, 8);
      if (next !== value.slug) {
        changes.push({ kind: 'slug', path: 'slug', from: value.slug, to: next, description: `Normalized slug "${value.slug}" → "${next}".` });
        value.slug = next;
      }
    }
    if (shouldApply('remove-empty-prop')) {
      const allowedBookKeys = new Set(['title', 'slug', 'description', 'category', 'content', 'sample_text', 'metadata']);
      for (const key of Object.keys(value)) {
        if (!allowedBookKeys.has(key) && !hasMeaningfulValue(value[key])) {
          delete value[key];
          changes.push({ kind: 'remove-empty', path: key, description: `Removed empty unsupported property "${key}".` });
        }
      }
    }
  }

  if (!content || typeof content !== 'object' || Array.isArray(content)) {
    return { value, changes };
  }

  if (shouldApply('normalize-schema-version')) {
    if (content.schemaVersion === undefined || ['1', '1.0', 'v1'].includes(String(content.schemaVersion).toLowerCase())) {
      if (content.schemaVersion !== 1) {
        changes.push({ kind: 'schema-version', path: 'schemaVersion', from: String(content.schemaVersion ?? 'missing'), to: '1', description: 'Set schemaVersion to integer 1.' });
        content.schemaVersion = 1;
      }
    }
  }

  if (shouldApply('normalize-book-type') && !bookTypes.includes(content.bookType)) {
    const prev = content.bookType;
    content.bookType = 'textbook';
    changes.push({ kind: 'book-type', path: 'bookType', from: String(prev ?? 'missing'), to: 'textbook', description: `Set bookType to "textbook" (was "${prev ?? 'missing'}").` });
  }

  if (expectedId && scope === 'chapter' && shouldApply('restore-expected-id') && value.id && value.id !== expectedId) {
    changes.push({ kind: 'id-preserve', path: 'id', from: value.id, to: expectedId, description: `Restored existing ID "${expectedId}".` });
    value.id = expectedId;
  }

  // Track existing IDs to avoid collisions when generating new ones or deduping
  const existingIds = new Set();
  if (operation === 'append' && existingBook?.content?.units) {
    for (const u of existingBook.content.units) {
      if (u.id) existingIds.add(u.id);
      for (const t of u.topics || []) {
        if (t.id) existingIds.add(t.id);
        for (const b of t.blocks || []) {
          if (b.id) existingIds.add(b.id);
          for (const p of [...(b.promptBlocks || []), ...(b.answerBlocks || [])]) if (p.id) existingIds.add(p.id);
        }
      }
    }
  }

  const seenIds = new Set(operation === 'append' && shouldApply('rekey-appended-ids') ? existingIds : []);
  const fixId = (obj, path, label) => {
    const raw = obj.id;
    if (shouldApply('generate-missing-id') && (raw === undefined || raw === null || raw === '')) {
      const id = newId();
      seenIds.add(id);
      obj.id = id;
      changes.push({ kind: 'id-generated', path, from: '(missing)', to: id, description: `Generated new ID for ${label}.` });
      return;
    }
    if (shouldApply('sanitize-id') && (typeof raw !== 'string' || !VALID_ID_RE.test(raw))) {
      let clean = String(raw).replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
      if (!clean || seenIds.has(clean)) clean = newId();
      seenIds.add(clean);
      obj.id = clean;
      changes.push({ kind: 'id-sanitized', path, from: String(raw), to: clean, description: `Sanitized invalid ID "${raw}" → "${clean}".` });
      return;
    }
    if ((shouldApply('dedupe-id') || shouldApply('rekey-appended-ids')) && seenIds.has(raw)) {
      const fresh = newId();
      seenIds.add(fresh);
      obj.id = fresh;
      changes.push({ kind: 'id-deduped', path, from: raw, to: fresh, description: `Assigned unique ID "${fresh}" to duplicate "${raw}" at ${label}.` });
      return;
    }
    if (raw) seenIds.add(raw);
  };

  const fixBlock = (block, bp, nested = false) => {
    if (!block || typeof block !== 'object' || Array.isArray(block)) return [block];
    fixId(block, `${bp}.id`, `block ${bp}`);

    // Fix block type alias
    const validTypes = nested ? answerBlockTypes : blockTypes;
    if (shouldApply('alias-block-type') && !validTypes.includes(block.type)) {
      const suggested = suggestBlockType(block.type);
      if (suggested && validTypes.includes(suggested)) {
        changes.push({ kind: 'block-type', path: `${bp}.type`, from: String(block.type), to: suggested,
          description: `Converted unsupported block type "${block.type}" → "${suggested}" at ${bp}.` });
        block.type = suggested;
      }
    }

    // Recover common AI text aliases when text is missing/empty
    for (const alias of ['title', 'content', 'body', 'value']) {
      if (alias in block && typeof block[alias] === 'string' && block[alias].trim() && (!block.text || !String(block.text).trim())) {
        block.text = block[alias];
        delete block[alias];
        changes.push({ kind: 'add-text', path: `${bp}.text`, from: alias, to: 'text', description: `Moved "${alias}" into "text" at ${bp}.` });
      }
    }

    // Add missing text property or coerce scalar text
    if (shouldApply('add-empty-text') && (block.text === undefined || block.text === null)) {
      block.text = '';
      changes.push({ kind: 'add-text', path: `${bp}.text`, from: '(missing)', to: '""', description: `Added empty "text" property at ${bp}.` });
    } else if (typeof block.text === 'number' || typeof block.text === 'boolean') {
      block.text = String(block.text);
      changes.push({ kind: 'add-text', path: `${bp}.text`, description: `Converted scalar "text" to string at ${bp}.` });
    }

    // Strip outer $$/$/\[/\]/\(/\) delimiters from equation/inline-equation blocks
    if ((block.type === 'equation' || block.type === 'inline-equation') && typeof block.text === 'string') {
      const trimmedEq = block.text.trim();
      let stripped = trimmedEq;
      if (trimmedEq.startsWith('$$') && trimmedEq.endsWith('$$') && trimmedEq.length > 4) stripped = trimmedEq.slice(2, -2).trim();
      else if (trimmedEq.startsWith('\\[') && trimmedEq.endsWith('\\]') && trimmedEq.length > 4) stripped = trimmedEq.slice(2, -2).trim();
      else if (trimmedEq.startsWith('\\(') && trimmedEq.endsWith('\\)') && trimmedEq.length > 4) stripped = trimmedEq.slice(2, -2).trim();
      else if (trimmedEq.startsWith('$') && trimmedEq.endsWith('$') && trimmedEq.length > 2 && !trimmedEq.slice(1, -1).includes('$')) stripped = trimmedEq.slice(1, -1).trim();
      if (stripped !== trimmedEq) {
        block.text = stripped;
        changes.push({ kind: 'formatting', path: `${bp}.text`, description: `Removed outer math delimiters from ${block.type} block at ${bp}.` });
      }
    }

    // Unescape HTML-encoded SVG inside JSON svg blocks
    if (block.type === 'svg' && typeof block.text === 'string' && /^&lt;svg\b/i.test(block.text.trim())) {
      block.text = unescapeHtmlEntities(block.text.trim());
      changes.push({ kind: 'svg-unescape', path: `${bp}.text`, description: `Unescaped HTML entities in SVG block at ${bp}.` });
    }

    // Strip control chars
    if (shouldApply('strip-control-chars') && typeof block.text === 'string' && UNSUPPORTED_CHARS_RE.test(block.text)) {
      const cleaned = block.text.replace(new RegExp(UNSUPPORTED_CHARS_RE.source, 'gu'), '');
      if (cleaned !== block.text) {
        block.text = cleaned;
        changes.push({ kind: 'strip-control', path: `${bp}.text`, description: `Removed unsupported control characters at ${bp}.` });
      }
    }

    // Add empty url for links if draft
    if (shouldApply('add-empty-url') && linkTypes.includes(block.type) && (block.url === undefined || block.url === null)) {
      block.url = '';
      changes.push({ kind: 'add-url', path: `${bp}.url`, description: `Added empty "url" property at ${bp}.` });
    }

    // Repair unexpected JSON child containers / raw markup properties safely
    if (shouldApply('repair-json-block-markup')) {
      for (const key of JSON_CHILD_CONTAINER_KEYS) {
        if (key in block && Array.isArray(block[key]) && block[key].length > 0 && questionTypes.includes(block.type) && !nested) {
          const moved = block[key];
          block.answerBlocks = [...(Array.isArray(block.answerBlocks) ? block.answerBlocks : []), ...moved];
          delete block[key];
          changes.push({
            kind: 'unsupported-markup',
            path: `${bp}.${key}`,
            from: key,
            to: 'answerBlocks',
            description: `Moved ${moved.length} nested item(s) from "${key}" into answerBlocks on block "${block.id}".`,
          });
        }
      }
      for (const key of JSON_RAW_MARKUP_KEYS) {
        if (key in block && typeof block[key] === 'string' && block[key].trim().length > 0 && !UNSAFE_HTML_RE.test(block[key])) {
          const rawVal = block[key].trim();
          const isBlockHtml = /<\s*(?:ul|ol|li|table|tr|td|th|dl|dt|dd|blockquote|pre|h[1-5]|hr|p|div)\b/i.test(rawVal);
          const nextType = isBlockHtml ? 'html' : 'rich-text';
          const prevType = block.type;
          if (!['rich-text', 'html'].includes(block.type)) block.type = nextType;
          block.text = block.text ? `${block.text}${isBlockHtml ? '\n' : ' '}${rawVal}` : rawVal;
          delete block[key];
          changes.push({
            kind: 'unsupported-markup',
            path: `${bp}.${key}`,
            from: `${prevType}.${key}`,
            to: `${block.type}.text`,
            description: `Moved safe markup from "${key}" into "${block.type}.text" on block "${block.id}".`,
          });
        }
      }
      // Recover misplaced non-empty items/rows on mismatched block types
      if (!listTypes.includes(block.type) && Array.isArray(block.items) && block.items.length > 0) {
        if (questionTypes.includes(block.type) && !nested) {
          block.answerBlocks = [...(Array.isArray(block.answerBlocks) ? block.answerBlocks : []),
            { id: newId(), type: 'unordered-list', text: '', items: block.items }];
          delete block.items;
          changes.push({ kind: 'unsupported-markup', path: `${bp}.items`, to: 'answerBlocks', description: `Moved misplaced "items" into an unordered-list inside answerBlocks on "${block.id}".` });
        } else if (FORMATTABLE_PLAIN_TYPES.has(block.type)) {
          const prevType = block.type;
          block.type = 'unordered-list';
          changes.push({ kind: 'unsupported-markup', path: `${bp}.items`, from: prevType, to: 'unordered-list', description: `Converted "${prevType}" block "${block.id}" to "unordered-list" to preserve its items.` });
        }
      }
      if (block.type !== 'table' && Array.isArray(block.rows) && block.rows.length > 0) {
        if (questionTypes.includes(block.type) && !nested) {
          block.answerBlocks = [...(Array.isArray(block.answerBlocks) ? block.answerBlocks : []),
            { id: newId(), type: 'table', text: '', rows: block.rows }];
          delete block.rows;
          changes.push({ kind: 'unsupported-markup', path: `${bp}.rows`, to: 'answerBlocks', description: `Moved misplaced "rows" into a table inside answerBlocks on "${block.id}".` });
        } else if (FORMATTABLE_PLAIN_TYPES.has(block.type)) {
          const prevType = block.type;
          block.type = 'table';
          changes.push({ kind: 'unsupported-markup', path: `${bp}.rows`, from: prevType, to: 'table', description: `Converted "${prevType}" block "${block.id}" to "table" to preserve its rows.` });
        }
      }
    }

    // Remove empty extra properties that don't belong on this block type
    if (shouldApply('remove-empty-prop')) {
      const allowed = new Set([
        'id', 'type', 'text',
        ...(linkTypes.includes(block.type) ? ['url'] : []),
        ...(block.type === 'managed-image' ? ['assetId', 'caption', 'alignment', 'size'] : []),
        ...(listTypes.includes(block.type) ? ['items'] : []),
        ...(block.type === 'table' ? ['rows'] : []),
        ...(questionTypes.includes(block.type) && !nested ? ['answer', 'answerBlocks', 'promptBlocks', 'questionMeta'] : []),
        ...(block.type === 'mcq' && !nested ? ['options', 'correct'] : []),
      ]);
      for (const key of Object.keys(block)) {
        if (!allowed.has(key) && !hasMeaningfulValue(block[key])) {
          delete block[key];
          changes.push({ kind: 'remove-empty', path: `${bp}.${key}`, description: `Removed empty unsupported property "${key}" from ${block.type} block.` });
        }
      }
    }

    // Normalize list items
    if (shouldApply('normalize-list-items') && listTypes.includes(block.type)) {
      if (block.items === undefined) {
        block.items = [];
        changes.push({ kind: 'list-items', path: `${bp}.items`, description: `Initialized empty items array on ${block.type}.` });
      } else if (typeof block.items === 'string') {
        block.items = block.items.split(/\r?\n/).map(line => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean);
        changes.push({ kind: 'list-items', path: `${bp}.items`, description: `Converted string into ${block.items.length} list items.` });
      } else if (Array.isArray(block.items)) {
        let converted = 0;
        block.items = block.items.map(item => {
          if (item && typeof item === 'object' && typeof item.text === 'string') { converted++; return item.text; }
          return item;
        });
        if (converted > 0) {
          changes.push({ kind: 'list-items', path: `${bp}.items`, description: `Extracted text from ${converted} object list item(s).` });
        }
      }
    }

    // Normalize table rows from array of objects or uneven rows by padding short rows with ""
    if (block.type === 'table' && Array.isArray(block.rows) && block.rows.length > 0 && block.rows[0] && typeof block.rows[0] === 'object' && !Array.isArray(block.rows[0])) {
      const headers = [...new Set(block.rows.flatMap(r => (r && typeof r === 'object' ? Object.keys(r) : [])))];
      if (headers.length > 0) {
        block.rows = [headers, ...block.rows.map(r => headers.map(h => String(r?.[h] ?? '')))];
        changes.push({ kind: 'table-objects', path: `${bp}.rows`, description: `Converted object-based table rows into canonical 2D string array at ${bp}.` });
      }
    }
    if (shouldApply('pad-table-rows') && block.type === 'table' && Array.isArray(block.rows) && block.rows.length > 0) {
      const maxWidth = block.rows.reduce((m, r) => Array.isArray(r) ? Math.max(m, r.length) : m, 0);
      let padded = 0;
      block.rows = block.rows.map(row => {
        if (!Array.isArray(row)) return row;
        const normalizedRow = row.map(cell => (typeof cell === 'string' ? cell : String(cell ?? '')));
        if (normalizedRow.length < maxWidth) {
          padded++;
          return [...normalizedRow, ...Array(maxWidth - normalizedRow.length).fill('')];
        }
        return normalizedRow;
      });
      if (padded > 0) {
        changes.push({ kind: 'table-pad', path: `${bp}.rows`, description: `Padded ${padded} short table row(s) to ${maxWidth} columns with empty cells.` });
      }
    }

    if (fillEmptyTableHeaders && shouldApply('fill-empty-table-header') && block.type === 'table' && Array.isArray(block.rows?.[0])) {
      block.rows[0] = block.rows[0].map((cell, index) => {
        const path = `${bp}.rows[0][${index}]`;
        if (typeof cell !== 'string' || cell.trim() || (onlyIssue && onlyIssue.path !== path)) return cell;
        changes.push({ kind: 'empty-table-header', path, description: 'Filled an empty table header cell with an em dash.' });
        return '—';
      });
    }

    // Normalize MCQ correct index from string/letter/option text
    if (shouldApply('normalize-mcq-correct') && block.type === 'mcq' && !nested && typeof block.correct === 'string') {
      const raw = block.correct.trim();
      let idx = -1;
      if (/^\d+$/.test(raw)) idx = Number(raw);
      else if (/^[A-Ha-h]$/.test(raw)) idx = raw.toUpperCase().charCodeAt(0) - 65;
      else if (Array.isArray(block.options)) {
        idx = block.options.findIndex(opt => typeof opt === 'string' && opt.trim().toLowerCase() === raw.toLowerCase());
      }
      if (idx >= 0 && Array.isArray(block.options) && idx < block.options.length) {
        changes.push({ kind: 'mcq-correct', path: `${bp}.correct`, from: JSON.stringify(block.correct), to: String(idx),
          description: `Normalized MCQ correct choice "${block.correct}" → ${idx}.` });
        block.correct = idx;
      }
    }

    // Normalize questionMeta numeric strings
    if (questionTypes.includes(block.type) && !nested && block.questionMeta && typeof block.questionMeta === 'object') {
      if (typeof block.questionMeta.year === 'string' && /^\d{4}$/.test(block.questionMeta.year.trim())) {
        block.questionMeta.year = Number(block.questionMeta.year.trim());
        changes.push({ kind: 'meta-coerce', path: `${bp}.questionMeta.year`, description: `Converted questionMeta.year to integer at ${bp}.` });
      }
      if (typeof block.questionMeta.marks === 'string' && /^\d+(?:\.\d+)?$/.test(block.questionMeta.marks.trim())) {
        block.questionMeta.marks = Number(block.questionMeta.marks.trim());
        changes.push({ kind: 'meta-coerce', path: `${bp}.questionMeta.marks`, description: `Converted questionMeta.marks to number at ${bp}.` });
      }
    }

    // Markdown & inline HTML formatting normalization
    if (fixFormatting && typeof block.text === 'string') {
      if (shouldApply('markdown-to-richtext') && hasMarkdownFormatting(block.text) &&
          (FORMATTABLE_PLAIN_TYPES.has(block.type) || (['rich-text', 'html'].includes(block.type) && !/<[a-z]+>/i.test(block.text)))) {
        const nextText = normalizeMarkdownToRichHtml(block.text);
        const prevType = block.type;
        if (prevType !== 'rich-text' && prevType !== 'html') block.type = 'rich-text';
        block.text = nextText;
        changes.push({
          kind: 'formatting',
          path: bp,
          from: prevType,
          to: block.type,
          description: `Normalized Markdown formatting to safe HTML inside ${block.type} block${prevType !== block.type ? ` (was "${prevType}")` : ''}.`,
        });
      } else if (shouldApply('upgrade-to-richtext') && FORMATTABLE_PLAIN_TYPES.has(block.type) && hasInlineHtmlFormatting(block.text)) {
        const isBlockHtml = /<\s*(?:ul|ol|li|table|tr|td|th|dl|dt|dd|blockquote|pre|h[1-5]|hr)\b/i.test(block.text);
        const prevType = block.type;
        block.type = isBlockHtml ? 'html' : 'rich-text';
        changes.push({
          kind: 'formatting',
          path: bp,
          from: prevType,
          to: block.type,
          description: `Converted "${prevType}" to "${block.type}" so embedded HTML formatting renders in SmartReaderX.`,
        });
      } else if (shouldApply('smart-structure-text') && FORMATTABLE_PLAIN_TYPES.has(block.type)) {
        const detected = detectStructuredBlockFromText(block.text);
        if (detected) {
          const prevType = block.type;
          block.type = detected.type;
          block.text = detected.text;
          if (detected.items) block.items = detected.items;
          if (detected.rows) block.rows = detected.rows;
          changes.push({
            kind: 'formatting',
            path: bp,
            from: prevType,
            to: detected.type,
            description: `Smart-converted "${prevType}" into "${detected.type}" (${detected.label}).`,
          });
        }
      }
    }

    // Nested question answerBlocks & promptBlocks
    if (questionTypes.includes(block.type) && !nested) {
      if (fixFormatting && shouldApply('answer-markdown-to-richtext') && typeof block.answer === 'string' && hasMarkdownFormatting(block.answer)) {
        const rich = { id: newId(), type: 'rich-text', text: normalizeMarkdownToRichHtml(block.answer) };
        block.answerBlocks = [...(Array.isArray(block.answerBlocks) ? block.answerBlocks : []), rich];
        block.answer = '';
        changes.push({ kind: 'answer-format', path: `${bp}.answer`, description: 'Moved Markdown-formatted answer into a rich-text answerBlock preserving all text.' });
      }

      if (shouldApply('split-oversized-answer') && typeof block.answer === 'string' && block.answer.length > BOOK_LIMITS.maxTextLength) {
        const parts = splitOversizedText(block.answer, BOOK_LIMITS.maxTextLength);
        const newBlocks = parts.map(text => ({ id: newId(), type: 'paragraph', text }));
        block.answerBlocks = [...(Array.isArray(block.answerBlocks) ? block.answerBlocks : []), ...newBlocks];
        block.answer = '';
        changes.push({ kind: 'split-answer', path: `${bp}.answer`, description: `Split oversized answer into ${parts.length} answerBlocks without losing text.` });
      }

      for (const field of ['promptBlocks', 'answerBlocks']) {
        if (Array.isArray(block[field])) {
          block[field] = block[field].flatMap((part, idx) => fixBlock(part, `${bp}.${field}[${idx}]`, true));
          if (shouldApply('compact-answer-blocks') && block[field].length > BOOK_LIMITS.maxAnswerBlocks) {
            const compacted = [];
            for (const part of block[field]) {
              const prev = compacted[compacted.length - 1];
              if (compacted.length >= BOOK_LIMITS.maxAnswerBlocks &&
                  prev && prev.type === part.type && ['paragraph', 'rich-text'].includes(prev.type) &&
                  (prev.text.length + part.text.length + 2) <= BOOK_LIMITS.maxTextLength) {
                prev.text = prev.text + (prev.type === 'rich-text' ? '<br/><br/>' : '\n\n') + part.text;
              } else {
                compacted.push(part);
              }
            }
            if (compacted.length < block[field].length) {
              changes.push({ kind: 'compact-answer-blocks', path: `${bp}.${field}`,
                description: `Merged adjacent text blocks in ${field} (${block[field].length} → ${compacted.length}) without losing content.` });
              block[field] = compacted;
            }
          }
        }
      }
    }

    // Return array (may split into multiple blocks for oversized text/list/table)
    if (!nested && shouldApply('split-oversized-text') && typeof block.text === 'string' &&
        block.text.length > BOOK_LIMITS.maxTextLength &&
        !['svg', 'equation', 'inline-equation'].includes(block.type)) {
      const chunks = splitOversizedText(block.text, BOOK_LIMITS.maxTextLength);
      if (chunks.length > 1) {
        changes.push({ kind: 'split-text', path: `${bp}.text`,
          description: `Split oversized ${block.type} (${block.text.length.toLocaleString()} chars) into ${chunks.length} blocks preserving all text.` });
        return chunks.map((chunk, i) => i === 0 ? { ...block, text: chunk } : { id: newId(), type: block.type, text: chunk });
      }
    }

    if (!nested && shouldApply('split-oversized-list') && listTypes.includes(block.type) &&
        Array.isArray(block.items) && block.items.length > BOOK_LIMITS.maxListItems) {
      const groups = [];
      for (let i = 0; i < block.items.length; i += BOOK_LIMITS.maxListItems) {
        groups.push(block.items.slice(i, i + BOOK_LIMITS.maxListItems));
      }
      changes.push({ kind: 'split-list', path: `${bp}.items`,
        description: `Split oversized list (${block.items.length} items) into ${groups.length} lists preserving all items.` });
      return groups.map((items, i) => i === 0 ? { ...block, items } : { id: newId(), type: block.type, text: block.text ? `${block.text} (Part ${i + 1})` : '', items });
    }

    if (!nested && shouldApply('split-oversized-table') && block.type === 'table' &&
        Array.isArray(block.rows) && block.rows.length > BOOK_LIMITS.maxTableRows) {
      const header = block.rows[0];
      const body = block.rows.slice(1);
      const chunkSize = BOOK_LIMITS.maxTableRows - 1;
      const groups = [];
      for (let i = 0; i < body.length; i += chunkSize) {
        groups.push([header, ...body.slice(i, i + chunkSize)]);
      }
      changes.push({ kind: 'split-table', path: `${bp}.rows`,
        description: `Split oversized table (${block.rows.length} rows) into ${groups.length} tables repeating the header row.` });
      return groups.map((rows, i) => i === 0 ? { ...block, rows } : { id: newId(), type: 'table', text: block.text ? `${block.text} (Part ${i + 1})` : '', rows });
    }

    return [block];
  };

  if (Array.isArray(content.units)) {
    content.units.forEach((unit, u) => {
      if (!unit || typeof unit !== 'object') return;
      fixId(unit, `units[${u}].id`, `Unit ${u + 1}`);
      if (shouldApply('add-empty-topics') && unit.topics === undefined) {
        unit.topics = [];
        changes.push({ kind: 'add-topics', path: `units[${u}].topics`, description: `Added empty topics array to Unit ${u + 1}.` });
      }
      if (!Array.isArray(unit.topics)) return;
      const nextTopics = [];
      unit.topics.forEach((topic, t) => {
        if (!topic || typeof topic !== 'object') { nextTopics.push(topic); return; }
        fixId(topic, `units[${u}].topics[${t}].id`, `Topic ${topic.title || t + 1}`);
        if (shouldApply('add-empty-blocks') && topic.blocks === undefined) {
          topic.blocks = [];
          changes.push({ kind: 'add-blocks', path: `units[${u}].topics[${t}].blocks`, description: `Added empty blocks array to Topic "${topic.title}".` });
        }
        if (Array.isArray(topic.blocks)) {
          topic.blocks = topic.blocks.flatMap((block, b) => fixBlock(block, `units[${u}].topics[${t}].blocks[${b}]`, false));
          if (shouldApply('split-oversized-topic') && topic.blocks.length > BOOK_LIMITS.maxBlocks) {
            const parts = [];
            for (let i = 0; i < topic.blocks.length; i += BOOK_LIMITS.maxBlocks) {
              parts.push(topic.blocks.slice(i, i + BOOK_LIMITS.maxBlocks));
            }
            if (unit.topics.length + parts.length - 1 <= BOOK_LIMITS.maxTopics) {
              changes.push({
                kind: 'split-topic',
                path: `units[${u}].topics[${t}].blocks`,
                description: `Split "${topic.title}" (${topic.blocks.length} blocks) into ${parts.length} ordered topics preserving all IDs and answers.`,
              });
              parts.forEach((blocks, partIdx) => {
                const suffix = ` (Part ${partIdx + 1})`;
                const baseTitle = String(topic.title || 'Topic').slice(0, BOOK_LIMITS.maxTopicTitleLength - suffix.length);
                nextTopics.push(partIdx === 0
                  ? { ...topic, title: `${baseTitle}${suffix}`, blocks }
                  : { id: newId(), title: `${baseTitle}${suffix}`, blocks });
              });
              return;
            }
          }
        }
        nextTopics.push(topic);
      });
      unit.topics = nextTopics;
    });
  }

  return { value, changes };
}

/**
 * Summarize structural changes & ID changes between original and corrected objects.
 */
export function summarizeChanges(changes = []) {
  const idChanges = changes.filter(c => c.kind.startsWith('id'));
  const typeChanges = changes.filter(c => c.kind === 'block-type');
  const formattingChanges = changes.filter(c => ['formatting', 'answer-format', 'nested-p', 'svg-escape'].includes(c.kind));
  const structuralChanges = changes.filter(c => c.kind.startsWith('split') || ['compact-answer-blocks', 'missing-p', 'table-pad', 'list-items'].includes(c.kind));
  return { total: changes.length, idChanges, typeChanges, formattingChanges, structuralChanges };
}

/**
 * Detect bullet lists, numbered lists, Markdown pipe tables, or SVG inside plain text.
 * Returns null if plain prose, or { type, label, text, items?, rows? }.
 */
export function detectStructuredBlockFromText(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // 1. Standalone SVG
  if (/^<svg\b[\s\S]*<\/svg>$/i.test(trimmed)) {
    return { type: 'svg', label: 'SVG diagram', text: trimmed };
  }

  const lines = trimmed.split(/\r?\n/).map(l => l.trimEnd());
  if (lines.length < 2) return null;

  // 2. Markdown pipe table (header | separator | 1+ rows)
  const nonEmpty = lines.filter(l => l.trim());
  if (nonEmpty.length >= 3 && nonEmpty[0].includes('|') && /^\s*\|?\s*[:\-| ]+\|\s*[:\-| ]*$/.test(nonEmpty[1])) {
    const parseRow = line => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
    const header = parseRow(nonEmpty[0]);
    const body = nonEmpty.slice(2).filter(l => l.includes('|')).map(parseRow);
    if (header.length >= 2 && body.length >= 1) {
      const width = Math.max(header.length, ...body.map(r => r.length));
      const rows = [header, ...body].map(r => [...r, ...Array(Math.max(0, width - r.length)).fill('')]);
      return { type: 'table', label: 'Markdown table', text: '', rows };
    }
  }

  // 3. Bullet or numbered list (with optional single intro heading line)
  const bulletRe = /^\s*(?:[-*•–])\s+(.+)$/;
  const numberRe = /^\s*(?:\d+[.)])\s+(.+)$/;
  let heading = '';
  let bodyLines = nonEmpty;
  if (!bulletRe.test(nonEmpty[0]) && !numberRe.test(nonEmpty[0])) {
    heading = nonEmpty[0].trim();
    bodyLines = nonEmpty.slice(1);
  }
  if (bodyLines.length >= 2) {
    if (bodyLines.every(l => bulletRe.test(l))) {
      const items = bodyLines.map(l => l.match(bulletRe)[1].trim());
      return { type: 'unordered-list', label: 'bullet points', text: heading, items };
    }
    if (bodyLines.every(l => numberRe.test(l))) {
      const items = bodyLines.map(l => l.match(numberRe)[1].trim());
      return { type: 'ordered-list', label: 'numbered points', text: heading, items };
    }
  }

  return null;
}

export { ALLOWED_RICH_TAGS, ALLOWED_HTML_TAGS, escapeHtml, unescapeHtmlEntities };
