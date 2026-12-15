import { matchingHighlights, maxHighlightLength } from '../../booksenginex/highlights.mjs';

export function highlightMarkup(html, id, ranges) {
  const template = document.createElement('template');
  template.innerHTML = html;
  const nodes = [];
  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      return node.parentElement?.closest('pre,code,.katex,.books-source-marker')
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  });
  let node;
  let position = 0;
  while ((node = walker.nextNode())) {
    nodes.push({ node, start: position, end: position + node.textContent.length });
    position += node.textContent.length;
  }
  const passage = nodes.map(item => item.node.textContent).join('');
  const valid = matchingHighlights(passage, ranges);
  for (const range of [...valid].reverse()) {
    for (const entry of [...nodes].reverse()) {
      const start = Math.max(range.start, entry.start);
      const end = Math.min(range.end, entry.end);
      if (start >= end) continue;
      let selected = entry.node;
      if (start > entry.start) selected = selected.splitText(start - entry.start);
      if (end < entry.end) selected.splitText(end - start);
      const mark = document.createElement('mark');
      mark.dataset.highlightColor = range.color || 'yellow';
      selected.parentNode.replaceChild(mark, selected);
      mark.append(selected);
    }
  }
  return `<span data-passage="${id}">${template.innerHTML}</span>`;
}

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
  const removedMarkers = [...origin.querySelectorAll('[data-source-marker]')].reduce((total, marker) =>
    marker.compareDocumentPosition(startContainer) & Node.DOCUMENT_POSITION_FOLLOWING
      ? total + Number(marker.dataset.sourceMarker || 0) : total, 0);
  const start = prefix.toString().length + Number(origin.dataset.passageOffset || 0) + removedMarkers;
  return { id: origin.dataset.passage, topic: origin.closest('[data-reader-topic]')?.dataset.readerTopic,
    start, end: start + quote.length, quote };
}
