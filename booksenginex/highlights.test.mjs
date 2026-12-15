import assert from 'node:assert/strict';
import { isQuestionBookmarked, matchingHighlights, passageText, splitPointTitle, validAnchoredNotes } from './highlights.mjs';
import { createReaderIndex } from './reader-index.mjs';

assert.equal(passageText({ type: 'paragraph', text: 'A stable passage.' }), 'A stable passage.');
assert.equal(passageText({ type: 'html', text: '<p><strong>Bold</strong> &amp; nested.</p>' }), 'Bold & nested.');
assert.equal(passageText({ type: 'ordered-list', text: 'Steps', items: ['One', 'Two'] }), 'StepsOneTwo');
assert.equal(matchingHighlights('abcdef', [{ start: 1, end: 3, quote: 'bc', color: 'purple' }]).length, 1);
assert.equal(matchingHighlights('abcdef', [{ start: 1, end: 3, quote: 'bc', color: 'orange' }]).length, 0);
assert.equal(isQuestionBookmarked({ difficult: { q1: true }, questionBookmarks: {} }, 'q1'), true);
assert.equal(isQuestionBookmarked({ difficult: { q1: true }, questionBookmarks: { q1: false } }, 'q1'), false);
assert.equal(isQuestionBookmarked({ questionBookmarks: { q1: true } }, 'q1'), true);
assert.equal(splitPointTitle('Origination — activities begin.').title, 'Origination');
assert.equal(splitPointTitle('4. Valuation: the output is measured.').titleStart, 3);
assert.equal(splitPointTitle('This is a sentence: it continues. '), null);
assert.equal(splitPointTitle('A routine paragraph without a separator.'), null);
assert.equal(validAnchoredNotes('abcdef', [{ start: 1, end: 3, quote: 'bc', note: 'Review this' }]), true);
assert.equal(validAnchoredNotes('abcdef', [{ start: 1, end: 3, quote: 'xx', note: 'Review this' }]), false);
const manifest = createReaderIndex({ schemaVersion: 1, bookType: 'textbook', units: [{ id: 'u', title: 'Unit', topics: [{ id: 't', title: 'Topic', blocks: [
  { id: 'q', type: 'question', text: 'Question', answerBlocks: [{ id: 'answer', type: 'rich-text', text: '<strong>Answer text.</strong>' }] },
] }] }] }).manifest;
assert.deepEqual(manifest.units[0].topics[0].highlightBlocks, ['q', 'answer']);

console.log('BooksEngineX highlight and study anchor tests passed');
