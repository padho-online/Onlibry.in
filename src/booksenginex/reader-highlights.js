import { maxHighlightLength } from '../../booksenginex/highlights.mjs';

export function readerSelection(article) {
  const selected = window.getSelection();
  if (!selected || selected.rangeCount !== 1 || selected.isCollapsed || !article) return null;
  const range = selected.getRangeAt(0);
  const startContainer = range.startContainer;
  const origin = (startContainer.nodeType === Node.ELEMENT_NODE ? startContainer : startContainer.parentElement)?.closest('[data-passage]');
  if (!origin || !article.contains(origin) || !origin.contains(range.endContainer)) return null;
  const quote = selected.toString();
  if (!quote.trim() || quote.length > maxHighlightLength) return null;
  const prefix = document.createRange();
  prefix.selectNodeContents(origin);
  prefix.setEnd(startContainer, range.startOffset);
  const start = prefix.toString().length;
  return { id: origin.dataset.passage, topic: origin.closest('[data-reader-topic]')?.dataset.readerTopic,
    start, end: start + quote.length, quote };
}
