import { newBookContent, validateBook } from '../../booksenginex/content.mjs';
import { contentToHtml, htmlToContent } from './html';

export const draftFields = ({ title, slug, description, category, content, sample_text, metadata }) =>
  ({ title, slug, description, category, content, sample_text, metadata });

export function bookToSource(book, format) {
  const { content, ...metadata } = draftFields(book);
  return format === 'html' ? contentToHtml(content, metadata) : JSON.stringify({ ...metadata, content }, null, 2);
}

export function bookFromSource(source, format, fallback) {
  if (format === 'html') {
    let metadata;
    const content = htmlToContent(source, value => { metadata = value; });
    return { ...draftFields(fallback), ...metadata, content };
  }
  const value = JSON.parse(source);
  return value?.schemaVersion !== undefined ? { ...draftFields(fallback), content: value } : value;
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

export function nodeFromSource(source, scope, format) {
  if (format === 'json') return JSON.parse(source);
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
  if (bytes > 510 * 1024) throw Error('This draft exceeds the 512 KiB save limit.');
  return book;
}

export function answerToSource({ answer, answerBlocks }, format) {
  const value = { ...(answer !== undefined ? { answer } : {}), ...(answerBlocks !== undefined ? { answerBlocks } : {}) };
  if (format === 'json') return JSON.stringify(value, null, 2);
  const lines = nodeToSource({ id: 'answer', type: 'question', text: '', ...value }, 'question', 'html').split('\n');
  return ['<div data-answer-scope="">', ...lines.slice(2, -1), '</div>'].join('\n');
}

export function answerFromSource(source, format) {
  let value;
  if (format === 'html') {
    const match = source.trim().match(/^<div data-answer-scope="">([\s\S]*)<\/div>$/);
    if (!match) throw Error('Use the exported answer structure.');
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
