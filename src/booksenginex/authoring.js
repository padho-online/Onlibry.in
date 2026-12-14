import { newBookContent, newId, questionTypes, validateBook } from '../../booksenginex/content.mjs';
import { contentToHtml, htmlToContent, plainHtmlArticle } from './html';

export const draftFields = ({ title, slug, description, category, content, sample_text, metadata }) =>
  ({ title, slug, description, category, content, sample_text, metadata });

export function bookToSource(book, format) {
  const { content, ...metadata } = draftFields(book);
  return format === 'html' ? contentToHtml(content, metadata) : JSON.stringify({ ...metadata, content }, null, 2);
}

export function sourceFormat(source) {
  const start = source.trimStart().replace(/^```(?:json|x?html)?[^\S\r\n]*\r?\n/i, '').trimStart();
  if (start.startsWith('<')) return 'html';
  if (/^[\[{]/.test(start)) return 'json';
  return null;
}

function unwrapCodeFence(source, format) {
  const trimmed = source.trim();
  const fence = trimmed.match(/^```([a-z]*)[^\S\r\n]*\r?\n([\s\S]*?)\r?\n```$/i);
  const language = fence?.[1].toLowerCase();
  return fence && (!language || language === format || (language === 'xhtml' && format === 'html')) ? fence[2].trim() : trimmed;
}

function withSlug(book) {
  const slug = typeof book.title === 'string' ? book.title.normalize('NFKD').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').slice(0, 90).replace(/^-|-$/g, '') : '';
  return { ...book, slug: book.slug || slug || 'book-' + newId().slice(0, 8) };
}

function normalizeContent(content) {
  if (!content || typeof content !== 'object' || Array.isArray(content)) return content;
  const { schemaVersion, bookType, ...rest } = content;
  const version = schemaVersion === undefined || ['1', '1.0', 'v1'].includes(schemaVersion) ? 1 : schemaVersion;
  if (version !== 1) throw Error('Unsupported Books JSON schema version. Use schemaVersion 1 with a units array.');
  return { ...rest, schemaVersion: version, bookType: bookType ?? 'textbook' };
}

function blocksFromHtml(source) {
  const { title, html } = plainHtmlArticle(source);
  const template = document.createElement('template');
  template.innerHTML = html;
  const blocks = [...template.content.childNodes]
    .filter(node => node.nodeType === 1 || node.textContent.trim())
    .map(node => {
      if (node.nodeType !== 1) return { id: newId(), type: 'paragraph', text: node.textContent.trim() };
      const tag = node.tagName.toLowerCase();
      if (tag === 'ul' || tag === 'ol') {
        const items = [...node.querySelectorAll(':scope > li')].map(li => li.textContent.trim()).filter(Boolean);
        if (items.length) return { id: newId(), type: tag === 'ol' ? 'ordered-list' : 'unordered-list', text: '', items };
      }
      if (tag === 'table') {
        const rows = [...node.querySelectorAll('tr')]
          .map(tr => [...tr.querySelectorAll('th, td')].map(cell => cell.textContent.trim()))
          .filter(row => row.length > 0);
        if (rows.length) {
          const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
          return { id: newId(), type: 'table', text: '', rows: rows.map(r => [...r, ...Array(width - r.length).fill('')]) };
        }
      }
      if (tag === 'svg') return { id: newId(), type: 'svg', text: node.outerHTML };
      if (tag === 'hr') return { id: newId(), type: 'separator', text: '' };
      if (tag === 'blockquote') return { id: newId(), type: 'quote', text: node.textContent.trim() };
      if (tag === 'pre') return { id: newId(), type: 'code', text: node.textContent.trim() };
      if (tag === 'h4' || tag === 'h5') return { id: newId(), type: 'subheading', text: node.textContent.trim() };
      if (tag === 'p') {
        const hasInlineTags = /<[a-z]+>/i.test(node.innerHTML);
        return hasInlineTags
          ? { id: newId(), type: 'rich-text', text: node.innerHTML.trim() }
          : { id: newId(), type: 'paragraph', text: node.textContent.trim() };
      }
      return { id: newId(), type: 'html', text: node.outerHTML };
    });
  return { title, blocks };
}

export function bookFromSource(source, format, fallback) {
  source = unwrapCodeFence(source, format);
  if (format === 'html') {
    const root = source.replace(/^(?:<\?xml[^>]*\?>\s*|<!--[\s\S]*?-->\s*)+/, '');
    if (/^<article\s+[^>]*\bdata-(?:schema-version|book-type|book|settings)\s*=/.test(root) ||
        /^<article[^>]*>[\s\S]*?<section\s+[^>]*\bdata-unit\s*=/.test(root)) {
      let metadata;
      const content = htmlToContent(source, value => { metadata = value; });
      return withSlug({ ...draftFields(fallback), ...metadata, content });
    }
    const { title, blocks } = blocksFromHtml(source);
    const chapter = title || 'Imported chapter';
    const unit = { id: newId(), title: chapter, topics: [{ id: newId(), title: 'Overview', blocks }] };
    return withSlug({ ...draftFields(fallback), title: fallback.title || title || 'Imported book',
      content: { ...newBookContent(), ...fallback.content, units: [unit] } });
  }
  const value = JSON.parse(source);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Paste a complete book object or Books JSON with a units array.');
  if (value.content !== undefined) return withSlug({ ...draftFields(fallback), ...value,
    title: value.title || fallback.title || value.content?.units?.[0]?.title || 'Imported book',
    content: normalizeContent(value.content) });
  const { schemaVersion, bookType, settings, units, ...metadata } = value;
  if (units === undefined) throw Error('Books JSON needs a units array, or a book object with content.units.');
  return withSlug({ ...draftFields(fallback), ...metadata,
    title: metadata.title || fallback.title || units?.[0]?.title || 'Imported book', content: normalizeContent({
    schemaVersion, bookType, units, ...(settings !== undefined ? { settings } : {}),
  }) });
}

export function selectedNode(content, { unitId, topicId, blockId }) {
  const unit = content.units.find(item => item.id === unitId);
  const topic = unit?.topics.find(item => item.id === topicId);
  const block = topic?.blocks.find(item => item.id === blockId);
  return { unit, topic, block };
}

export function updateNode(content, { unitId, topicId, blockId }, value) {
  return { ...content, units: content.units.map(unit => unit.id !== unitId ? unit : !topicId ? value : {
    ...unit, topics: unit.topics.map(topic => topic.id !== topicId ? topic : !blockId ? value : {
      ...topic, blocks: topic.blocks.map(block => block.id === blockId ? value : block),
    }),
  }) };
}

const wrappers = {
  chapter: [value => [value], content => content.units[0], 1],
  topic: [value => [{ id: 'wrapper-unit', title: 'Chapter', topics: [value] }], content => content.units[0]?.topics[0], 2],
  question: [value => [{ id: 'wrapper-unit', title: 'Chapter', topics: [{ id: 'wrapper-topic', title: 'Topic', blocks: [value] }] }],
    content => content.units[0]?.topics[0]?.blocks[0], 3],
  blocks: [blocks => [{ id: 'wrapper-unit', title: 'Chapter', topics: [{ id: 'wrapper-topic', title: 'Topic', blocks }] }],
    content => content.units[0]?.topics[0]?.blocks, 3],
};

export function nodeToSource(value, scope, format) {
  if (format === 'json') return JSON.stringify(value, null, 2);
  const [wrap, , depth] = wrappers[scope];
  const lines = contentToHtml({ ...newBookContent(), units: wrap(value) }).split('\n');
  const indentation = '  '.repeat(depth);
  return lines.slice(depth * 2 - 1, -depth).map(line => line.slice(indentation.length)).join('\n');
}

export function nodeFromSource(source, scope, format, selected) {
  source = unwrapCodeFence(source, format);
  if (format === 'json') return JSON.parse(source);
  if (!/^<(?:div|section)\s+[^>]*\bdata-(?:unit|topic|block)\s*=/.test(source)) {
    const { title, blocks } = blocksFromHtml(source);
    if (scope === 'blocks') return blocks;
    if (scope === 'question') {
      if (selected) return questionTypes.includes(selected.type) ? { ...selected, promptBlocks: blocks }
        : { id: selected.id, type: 'html', text: plainHtmlArticle(source).html };
      throw Error('Use a question example for a new question, or select content blocks to import ordinary HTML.');
    }
    const topic = { id: scope === 'topic' ? selected?.id || newId() : newId(),
      title: title || (scope === 'topic' ? selected?.title : '') || 'Overview', blocks };
    return scope === 'topic' ? topic : { ...selected, id: selected?.id || newId(),
      title: title || selected?.title || 'Imported chapter', topics: [topic] };
  }
  const [wrap, unwrap, depth] = wrappers[scope];
  // Use the canonical HTML parser for fragments, and retain all of its markup restrictions.
  const marker = { id: 'wrapper-block', type: 'paragraph', text: '' };
  const sample = scope === 'chapter' ? { id: 'wrapper-chapter', title: 'Chapter', topics: [] } :
    scope === 'topic' ? { id: 'wrapper-topic', title: 'Topic', blocks: [] } : scope === 'blocks' ? [marker] : marker;
  const lines = contentToHtml({ ...newBookContent(), units: wrap(sample) }).split('\n');
  const parsed = htmlToContent([...lines.slice(0, depth * 2 - 1), source, ...lines.slice(-depth)].join('\n'));
  if (parsed.units.length !== 1 ||
      (depth >= 2 && parsed.units[0].topics.length !== 1) ||
      (scope === 'question' && parsed.units[0].topics[0].blocks.length !== 1)) {
    throw Error('Enter exactly one ' + scope + ' in the exported HTML format.');
  }
  return unwrap(parsed);
}

export function checkedDraft(candidate, slug) {
  if (slug && candidate.slug !== slug) throw Error('The slug is fixed after the draft is created.');
  const { counts, ...book } = validateBook(candidate);
  const bytes = new TextEncoder().encode(JSON.stringify({ book })).byteLength;
  if (bytes > 1150 * 1024) throw Error('This draft exceeds the 1150 KiB save limit.');
  return book;
}

export function answerToSource({ answer, answerBlocks }, format) {
  const value = { ...(answer !== undefined ? { answer } : {}), ...(answerBlocks !== undefined ? { answerBlocks } : {}) };
  if (format === 'json') return JSON.stringify(value, null, 2);
  const lines = nodeToSource({ id: 'answer', type: 'question', text: '', ...value }, 'question', 'html').split('\n');
  return ['<div data-answer-scope="">', ...lines.slice(2, -1), '</div>'].join('\n');
}

export function answerFromSource(source, format) {
  source = unwrapCodeFence(source, format);
  let value;
  if (format === 'html') {
    const match = source.trim().match(/^<div data-answer-scope="">([\s\S]*)<\/div>$/);
    if (!match) return { answerBlocks: blocksFromHtml(source).blocks };
    const block = nodeFromSource('<div data-block="answer" data-type="question"><p></p>' + match[1] + '</div>', 'question', 'html');
    const { answer, answerBlocks } = block;
    value = { ...(answer !== undefined ? { answer } : {}), ...(answerBlocks !== undefined ? { answerBlocks } : {}) };
  } else value = JSON.parse(source);
  if (!value || Array.isArray(value) || typeof value !== 'object' || Object.keys(value).some(key => !['answer', 'answerBlocks'].includes(key))) {
    throw Error('Enter an object containing answer or answerBlocks.');
  }
  return value;
}

export function downloadSource(source, name, format) {
  const url = URL.createObjectURL(new Blob([source], { type: format === 'html' ? 'text/html' : 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name + '.' + format;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
