const highlightable = new Set(['heading','subheading','paragraph','definition','example','note','tip','warning',
  'summary','quote','instruction','key-concept','explanation','answer','reference']);
export const canHighlight = block => highlightable.has(block.type) && typeof block.text === 'string';
export const maxHighlights = 12;
export const maxHighlightLength = 500;

export function matchingHighlights(text, values) {
  let previousEnd = 0;
  return (Array.isArray(values) ? values : []).filter(range => {
    const { start, end, quote } = range ?? {};
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < previousEnd || end <= start ||
        end > text.length || end - start > maxHighlightLength || typeof quote !== 'string' ||
        quote !== text.slice(start, end) || !quote.isWellFormed() || !quote.trim()) return false;
    previousEnd = end;
    return true;
  });
}
