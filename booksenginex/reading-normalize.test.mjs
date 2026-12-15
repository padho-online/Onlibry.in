import assert from 'node:assert/strict';
import { numberedParagraphRun, parseNumberedParagraph } from '../src/booksenginex/reading-normalize.js';

const blocks = (...texts) => texts.map((text, index) => ({ id: `p-${index}`, type: 'paragraph', text }));

assert.deepEqual(parseNumberedParagraph('  (3) Preserve this item'), {
  prefix: '  (3) ', value: 3, kind: 'decimal', type: undefined, style: 'wrapped',
});
assert.equal(parseNumberedParagraph('1. Not a sequential list')?.value, 1);
assert.equal(parseNumberedParagraph('(1. Mismatched marker'), null);
assert.deepEqual(numberedParagraphRun(blocks('5. First', '6. Second'), 0)?.items.map(item => item.block.id), ['p-0', 'p-1']);
assert.equal(numberedParagraphRun(blocks('5. First', '7. Skips a value'), 0), null);
assert.equal(numberedParagraphRun(blocks('a) First', 'b) Second'), 0)?.type, 'a');
assert.equal(numberedParagraphRun(blocks('iv. First', 'v. Second'), 0)?.value, 4);
assert.equal(numberedParagraphRun(blocks('i. First', 'j. Second'), 0), null);
assert.equal(numberedParagraphRun([{ id: 'heading', type: 'heading', text: '1. Not a paragraph' }], 0), null);

console.log('BooksEngineX reader normalization tests passed');
