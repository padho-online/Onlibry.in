import { splitPointTitle } from '../../booksenginex/highlights.mjs';
import { responsiveTableClass } from './responsive-table.js';

const romanValues = new Map([
  ['i', 1], ['ii', 2], ['iii', 3], ['iv', 4], ['v', 5], ['vi', 6], ['vii', 7], ['viii', 8], ['ix', 9], ['x', 10],
  ['xi', 11], ['xii', 12], ['xiii', 13], ['xiv', 14], ['xv', 15], ['xvi', 16], ['xvii', 17], ['xviii', 18], ['xix', 19], ['xx', 20],
]);

export function parseNumberedParagraph(value) {
  const match = /^([\t ]*)(?:\((\d+|[A-Za-z]+)\)|(\d+|[A-Za-z]+)([.)]))[\t ]+/u.exec(value);
  if (!match) return null;
  const label = match[2] ?? match[3];
  const punctuation = match[4];
  const style = match[2] ? 'wrapped' : punctuation === ')' ? 'paren' : 'period';
  if (/^\d+$/u.test(label)) {
    return { prefix: match[0], value: Number(label), kind: 'decimal', type: undefined, style };
  }
  if (/^[A-Za-z]$/u.test(label)) {
    const lower = label.toLowerCase();
    if (romanValues.has(lower)) return { prefix: match[0], value: romanValues.get(lower), kind: 'roman', type: label === lower ? 'i' : 'I', style };
    return { prefix: match[0], value: lower.charCodeAt(0) - 96, kind: 'alpha', type: label === lower ? 'a' : 'A', style };
  }
  const lower = label.toLowerCase();
  if (!romanValues.has(lower)) return null;
  return { prefix: match[0], value: romanValues.get(lower), kind: 'roman', type: label === lower ? 'i' : 'I', style };
}

export function numberedParagraphRun(blocks, start) {
  const first = blocks[start];
  if (first?.type !== 'paragraph') return null;
  const firstMarker = parseNumberedParagraph(first.text ?? '');
  if (!firstMarker) return null;
  const items = [{ block: first, marker: firstMarker }];
  for (let index = start + 1; index < blocks.length; index++) {
    const block = blocks[index];
    if (block?.type !== 'paragraph') break;
    const marker = parseNumberedParagraph(block.text ?? '');
    const previous = items.at(-1).marker;
    if (!marker || marker.kind !== firstMarker.kind || marker.type !== firstMarker.type || marker.style !== firstMarker.style ||
        marker.value !== previous.value + 1) break;
    items.push({ block, marker });
  }
  return items.length > 1 ? { items, ...firstMarker } : null;
}

function numberedHtmlList(parent) {
  const children = [...parent.childNodes];
  for (let index = 0; index < children.length;) {
    const run = [];
    let nextIndex = index;
    let prior;
    while (nextIndex < children.length) {
      const paragraph = children[nextIndex];
      if (prior && (paragraph.nodeType === Node.COMMENT_NODE ||
          (paragraph.nodeType === Node.TEXT_NODE && !paragraph.textContent.trim()))) {
        nextIndex++;
        continue;
      }
      if (paragraph.tagName !== 'P' || paragraph.hasAttribute('data-type')) break;
      const text = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT).nextNode();
      const marker = text && !text.parentElement.closest('code,pre') ? parseNumberedParagraph(text.data) : null;
      if (!marker || (prior && (marker.kind !== prior.kind || marker.type !== prior.type || marker.style !== prior.style || marker.value !== prior.value + 1))) break;
      run.push({ paragraph, text, marker, index: nextIndex });
      prior = marker;
      nextIndex++;
    }
    if (run.length < 2) { index++; continue; }
    const list = document.createElement('ol');
    list.className = 'books-rendered-numbered-list';
    list.dataset.markerStyle = run[0].marker.style;
    if (run[0].marker.type) list.type = run[0].marker.type;
    list.start = run[0].marker.value;
    // Place the list while its anchor still belongs to the fragment.
    run[0].paragraph.before(list);
    for (const { paragraph, text, marker, index: paragraphIndex } of run) {
      while (index < paragraphIndex) list.append(children[index++]);
      index++;
      text.deleteData(0, marker.prefix.length);
      const item = document.createElement('li');
      for (const { name, value } of paragraph.attributes) item.setAttribute(name, value);
      const sourceMarker = document.createElement('span');
      sourceMarker.className = 'books-source-marker';
      sourceMarker.dataset.sourceMarker = String(marker.prefix.length);
      sourceMarker.setAttribute('aria-hidden', 'true');
      item.append(sourceMarker);
      while (paragraph.firstChild) item.append(paragraph.firstChild);
      list.append(item);
      paragraph.remove();
    }
  }
}

function boldListPointTitles(root) {
  for (const item of root.querySelectorAll('li')) {
    const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
    const leading = [];
    let value = '';
    let container;
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const parent = text.parentElement;
      if (parent.closest('li') !== item || item.contains(parent.closest('pre,code,table'))) break;
      const paragraph = parent.closest('p,blockquote');
      if (leading.length && paragraph !== container) break;
      if (!leading.length && !text.data.trim()) continue;
      container = paragraph;
      leading.push({ text, offset: value.length });
      value += text.data;
    }
    const point = splitPointTitle(value);
    if (!point) continue;
    for (const { text, offset } of leading) {
      const start = Math.max(0, point.titleStart - offset);
      const end = Math.min(text.length, point.titleEnd - offset);
      if (start >= end || text.parentElement.closest('strong,b')) continue;
      const titleNode = start ? text.splitText(start) : text;
      if (end - start < titleNode.length) titleNode.splitText(end - start);
      const strong = document.createElement('strong');
      titleNode.replaceWith(strong);
      strong.append(titleNode);
    }
  }
}

const inferredHeading = /^(?:answer|definition|example|examples|note|notes|important note|key point|key points|formula|solution|worked example|application|applications|objective|objectives|purpose|purposes|features|types|causes|effects|characteristics|advantages|disadvantages|importance|limitations|accounting treatment|interpretation)\s*:?[ \t]*$/iu;
const calloutLabels = new Map([
  ['definition', 'books-rendered-definition'], ['example', 'books-rendered-example'], ['examples', 'books-rendered-example'],
  ['worked example', 'books-rendered-example'], ['note', 'books-rendered-note'], ['notes', 'books-rendered-note'],
  ['important note', 'books-rendered-note'], ['key point', 'books-rendered-key-point'], ['key points', 'books-rendered-key-point'],
]);

export function normalizeBookMarkup(source) {
  const template = document.createElement('template');
  template.innerHTML = source;
  for (const paragraph of template.content.querySelectorAll('p')) {
    if (paragraph.hasAttribute('data-type')) continue;
    const label = paragraph.textContent.trim().replace(/:$/, '').trim().toLowerCase();
    if (inferredHeading.test(paragraph.textContent.trim())) {
      paragraph.dataset.type = 'subheading';
      const callout = calloutLabels.get(label);
      const next = paragraph.nextElementSibling;
      const following = next?.classList.contains(responsiveTableClass) ? next.firstElementChild : next;
      if (callout && following && ['P','UL','OL','TABLE','BLOCKQUOTE'].includes(following.tagName)) following.classList.add(callout);
    }
  }
  for (const node of template.content.querySelectorAll('[data-type="subheading"]')) {
    node.classList.add('books-rendered-subheading');
  }
  // Only these parents can contain a run. Visit nested runs before moving their ancestors.
  const parents = new Set([...template.content.querySelectorAll('p')].map(paragraph => paragraph.parentNode));
  for (const parent of [...parents].reverse()) numberedHtmlList(parent);
  boldListPointTitles(template.content);
  for (const heading of template.content.querySelectorAll('h1, h2')) {
    const replacement = document.createElement('h3');
    for (const { name, value } of heading.attributes) replacement.setAttribute(name, value);
    replacement.append(...heading.childNodes);
    heading.replaceWith(replacement);
  }
  return template.innerHTML;
}
