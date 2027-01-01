import { validateBook } from './content.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { duplicateBookNode, instantiateTemplate } from './templates.mjs';

function wrap(block) {
  return { title: 'Physics', slug: 'physics', content: {
    schemaVersion: 1, bookType: 'textbook', units: [{ id: 'u', title: 'Unit', topics: [
      { id: 't', title: 'Topic', blocks: [{ id: 'b', text: 'Description', ...block }] },
    ] }],
  } };
}
const publish = block => validateBook(wrap(block), { publishing: true });

test('full book metadata normalizes lists and rejects invalid dates and cover references', () => {
  const book = wrap({ type: 'paragraph' });
  const metadata = { subtitle: ' Mechanics ', publicationDate: '2024-02-29', year: 2024, tags: [' Physics ', 'physics'],
    keywords: ['Velocity'], coverAssetId: 'a'.repeat(64) };
  const validated = validateBook({ ...book, metadata });
  assert.deepEqual(validated.metadata, { ...metadata, subtitle: 'Mechanics', tags: ['physics'] });
  assert.throws(() => validateBook({ ...book, metadata: { publicationDate: '2026-02-29' } }), /valid date/);
  assert.throws(() => validateBook({ ...book, metadata: { coverAssetId: 'https://invalid.example/cover.svg' } }), /uploaded image/);
  assert.throws(() => validateBook({ ...book, metadata: { year: '2024' } }), /four-digit year/);
});

test('advanced block validation preserves structured payloads and rejects incompatible shape', () => {
  for (const block of [
    { type: 'table', rows: [['Header', 'Other'], ['a', '']] },
    { type: 'ordered-list', items: ['a'] },
    { type: 'inline-equation', text: 'x^{2}' },
    { type: 'rich-text', text: '<strong>Idea</strong>' },
    { type: 'image', url: 'https://example.com/image.png' },
    { type: 'internal-link', url: '/books/physics/read' },
  ]) assert.deepEqual(publish(block).content, wrap(block).content);
  for (const block of [
    { type: 'table', rows: [['a'], ['a', 'b']] },
    { type: 'ordered-list', items: [] },
    { type: 'paragraph', rows: [['a']] },
    { type: 'image', url: 'javascript:alert(1)' },
    { type: 'internal-link', url: '//example.com' },
    { type: 'internal-link', url: '/\\example.com' },
    { type: 'external-link', url: 'https://user:pw@example.com/' },
  ]) assert.throws(() => publish(block), TypeError);
});

test('published questions accept rich answer blocks with unique stable identities', () => {
  const parsed = publish({ type: 'question', answerBlocks: [
    { id: 'formula', type: 'inline-equation', text: 'x=4' },
    { id: 'explanation', type: 'rich-text', text: '<strong>Divide by two.</strong>' },
  ] });
  assert.deepEqual(parsed.counts, { units: 1, topics: 1, blocks: 3, questions: 1 });
  const copied = instantiateTemplate(parsed.content);
  assert.notEqual(copied.units[0].topics[0].blocks[0].answerBlocks[0].id, 'formula');
  const sourceUnit = parsed.content.units[0];
  const copy = duplicateBookNode(sourceUnit);
  assert.notEqual(copy.id, sourceUnit.id);
  assert.notEqual(copy.topics[0].id, sourceUnit.topics[0].id);
  assert.notEqual(copy.topics[0].blocks[0].id, sourceUnit.topics[0].blocks[0].id);
  assert.equal(copy.topics[0].blocks[0].answerBlocks[0].text, 'x=4');
  assert.equal(parsed.content.units[0].topics[0].blocks[0].answerBlocks[0].id, 'formula');
  assert.throws(() => publish({ type: 'question', answerBlocks: [{ id:'b', type:'paragraph', text:'Duplicate' }] }), /identifier/);
  assert.throws(() => publish({ type: 'question', answerBlocks: [{ id:'child', type:'question', text:'Nested question' }] }), /unsupported/);
  assert.throws(() => publish({ type: 'question', answerBlocks: [{ id:'separator', type:'separator', text:'' }] }), /answer/);
});

test('accepts exactly 1700 KiB and rejects one extra encoded byte', () => {
  const book = wrap({ type: 'paragraph' });
  const blocks = book.content.units[0].topics[0].blocks = Array.from({ length: 145 }, (_, i) => ({
    id: `block-${i}`, type: 'paragraph', text: 'a'.repeat(11950),
  }));
  const target = 1700 * 1024;
  const initialBytes = Buffer.byteLength(JSON.stringify(book.content));
  const remaining = target - initialBytes;
  blocks.push({ id: 'extra', type: 'paragraph', text: 'x' });
  const fill = target - Buffer.byteLength(JSON.stringify(book.content));
  assert.ok(remaining > 0 && fill >= 0 && fill < 12000);
  blocks.at(-1).text += 'a'.repeat(fill);
  assert.equal(Buffer.byteLength(JSON.stringify(book.content)), target);
  assert.doesNotThrow(() => validateBook(book, { publishing: true }));
  blocks.at(-1).text += 'a';
  assert.throws(() => validateBook(book), /1700 KiB/);
});
