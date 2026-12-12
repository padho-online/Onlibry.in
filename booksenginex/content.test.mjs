import { validateBook } from './content.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

function wrap(block) {
  return { title: 'Physics', slug: 'physics', content: {
    schemaVersion: 1, bookType: 'textbook', units: [{ id: 'u', title: 'Unit', topics: [
      { id: 't', title: 'Topic', blocks: [{ id: 'b', text: 'Description', ...block }] },
    ] }],
  } };
}
const publish = block => validateBook(wrap(block), { publishing: true });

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
