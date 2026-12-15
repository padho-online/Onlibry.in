const highlightable = new Set(['heading','subheading','paragraph','definition','example','note','tip','warning','rich-text','html','ordered-list','unordered-list','checklist','question','mcq',
  'summary','quote','instruction','key-concept','explanation','answer','reference']);
export const canHighlight = block => highlightable.has(block.type) && typeof block.text === 'string';
export function passageBlocks(block) {
  return [block, ...(block?.promptBlocks ?? []).flatMap(passageBlocks), ...(block?.answerBlocks ?? []).flatMap(passageBlocks)];
}
export const maxHighlights = 12;
export const maxHighlightLength = 500;
export const highlightColors = Object.freeze(['yellow','green','blue','pink','purple']);

export function splitPointTitle(value) {
  const marker = /^(?:\s*(?:\d+(?:\.\d+)*[.)]|[A-Za-z][.)]|\([A-Za-z0-9]+\))\s+)/u.exec(value)?.[0] ?? '';
  const rest = value.slice(marker.length);
  const match = /^(.{2,72}?)(\s+(?:—|–|→|\|)\s+|\s+-\s+|:\s+)(\S.*)$/u.exec(rest);
  const title = match?.[1]?.trim();
  if (!match || !title || /[.!?;:]$/u.test(title) || title.split(/\s+/u).length > 6 ||
      !/^\p{Lu}/u.test(title) || /^(?:this|these|those|it|there|i|we|they|you)\b/iu.test(title) || !/[\p{L}]/u.test(title)) return null;
  const titleStart = marker.length + match[1].indexOf(title);
  return { marker, title, separator: match[2], body: match[3], titleStart,
    titleEnd: titleStart + title.length, separatorEnd: marker.length + match[1].length + match[2].length };
}

export function passageText(block) {
  if (!canHighlight(block)) return '';
  if (['ordered-list','unordered-list','checklist'].includes(block.type)) return (block.text ?? '') + (block.items ?? []).join('');
  if (!['html','rich-text'].includes(block.type)) return block.text;
  return block.text.replace(/<!--[\s\S]*?-->/gu, '').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/giu, '')
    .replace(/<[^>]*>/gu, '').replace(/&nbsp;|&#160;|&#xA0;/giu, '\u00a0')
    .replace(/&amp;/giu, '&').replace(/&lt;/giu, '<').replace(/&gt;/giu, '>')
    .replace(/&quot;/giu, '"').replace(/&#39;|&apos;/giu, "'")
    .replace(/&#(\d+);/gu, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/giu, (_, code) => String.fromCodePoint(parseInt(code, 16)));
}

export function matchingHighlights(text, values) {
  let previousEnd = 0;
  return (Array.isArray(values) ? values : []).filter(range => {
    const { start, end, quote } = range ?? {};
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < previousEnd || end <= start ||
        end > text.length || end - start > maxHighlightLength || typeof quote !== 'string' ||
        (range.color != null && !highlightColors.includes(range.color)) ||
        quote !== text.slice(start, end) || !quote.isWellFormed() || !quote.trim()) return false;
    previousEnd = end;
    return true;
  });
}

export function isQuestionBookmarked(progress, id) {
  return Object.hasOwn(progress?.questionBookmarks ?? {}, id)
    ? progress.questionBookmarks[id] === true
    : progress?.difficult?.[id] === true;
}

export function validAnchoredNotes(text, notes) {
  if (typeof text !== 'string' || !Array.isArray(notes) || notes.length > 24) return false;
  const seen = new Set();
  return notes.every(note => {
    if (!note || !Number.isInteger(note.start) || !Number.isInteger(note.end) || note.start < 0 ||
        note.end <= note.start || note.end > text.length || note.end - note.start > maxHighlightLength ||
        typeof note.quote !== 'string' || text.slice(note.start, note.end) !== note.quote ||
        typeof note.note !== 'string' || !note.note.trim() || note.note.length > 4000 || !note.quote.isWellFormed()) return false;
    const key = `${note.start}:${note.end}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
