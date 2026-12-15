import { splitPointTitle } from '../../booksenginex/highlights.mjs';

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
  const children = [...parent.children];
  for (let index = 0; index < children.length;) {
    const first = children[index];
    if (first.tagName !== 'P' || first.hasAttribute('data-type')) { index++; continue; }
    const run = [];
    let nextIndex = index;
    let prior;
    while (nextIndex < children.length) {
      const paragraph = children[nextIndex];
      if (paragraph.tagName !== 'P' || paragraph.hasAttribute('data-type')) break;
      const firstText = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT).nextNode();
      const marker = firstText ? parseNumberedParagraph(firstText.textContent) : null;
      if (!marker || (prior && (marker.kind !== prior.kind || marker.type !== prior.type || marker.style !== prior.style || marker.value !== prior.value + 1))) break;
      run.push({ paragraph, marker });
      prior = marker;
      nextIndex++;
    }
    if (run.length < 2) { index++; continue; }
    const list = document.createElement('ol');
    list.className = 'books-rendered-numbered-list';
    list.dataset.markerStyle = run[0].marker.style;
    if (run[0].marker.type) list.type = run[0].marker.type;
    list.start = run[0].marker.value;
    for (const { paragraph, marker } of run) {
      const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
      const textNode = walker.nextNode();
      if (textNode) textNode.textContent = textNode.textContent.slice(marker.prefix.length);
      const item = document.createElement('li');
      if (paragraph.id) item.id = paragraph.id;
      const sourceMarker = document.createElement('span');
      sourceMarker.className = 'books-source-marker';
      sourceMarker.dataset.sourceMarker = String(marker.prefix.length);
      sourceMarker.setAttribute('aria-hidden', 'true');
      item.append(sourceMarker);
      while (paragraph.firstChild) item.append(paragraph.firstChild);
      list.append(item);
      paragraph.remove();
    }
    parent.insertBefore(list, children[index]);
    index = nextIndex;
  }
}

function boldListPointTitles(root) {
  for (const item of root.querySelectorAll('li')) {
    if (item.firstElementChild?.tagName === 'STRONG') continue;
    const text = document.createTreeWalker(item, NodeFilter.SHOW_TEXT).nextNode();
    if (!text) continue;
    const point = splitPointTitle(text.textContent);
    if (!point) continue;
    const titleNode = text.splitText(point.titleStart);
    titleNode.splitText(point.title.length);
    const strong = document.createElement('strong');
    titleNode.parentNode.replaceChild(strong, titleNode);
    strong.append(titleNode);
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
  for (const node of template.content.querySelectorAll('[data-type="subheading"]')) {
    node.classList.add('books-rendered-subheading');
  }
  for (const paragraph of template.content.querySelectorAll('p')) {
    if (paragraph.hasAttribute('data-type')) continue;
    const label = paragraph.textContent.trim().replace(/:$/, '').trim().toLowerCase();
    if (inferredHeading.test(paragraph.textContent.trim())) {
      paragraph.dataset.type = 'subheading';
      const callout = calloutLabels.get(label);
      const following = paragraph.nextElementSibling;
      if (callout && following && ['P','UL','OL','TABLE','BLOCKQUOTE'].includes(following.tagName)) following.classList.add(callout);
    }
  }
  for (const parent of [template.content, ...template.content.querySelectorAll('*')]) numberedHtmlList(parent);
  boldListPointTitles(template.content);
  for (const heading of template.content.querySelectorAll('h1, h2')) {
    const replacement = document.createElement('h3');
    replacement.innerHTML = heading.innerHTML;
    if (heading.id) replacement.id = heading.id;
    heading.replaceWith(replacement);
  }
  return template.innerHTML;
}
