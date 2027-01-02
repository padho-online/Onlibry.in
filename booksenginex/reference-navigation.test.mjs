import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateBook } from './content.mjs';
import { parseQuestionLink } from './reference-navigation.mjs';
import { createReaderIndex, searchBookIndex } from './reader-index.mjs';

const target = { id: 'real-q', type: 'question', text: 'Q1. Explain quality measurement.', answerBlocks: [{ id: 'ans', type: 'paragraph', text: 'Quality measurement uses established indicators.' }] };
const link = { id: 'faq-link', type: 'internal-link', text: 'Q7. Explain quality measurement. (2023, Q7(a))', url: '/books/tqm/read/u2/tools/real-q' };
const make = (blocks, destination = target) => ({
  title: 'TQM', slug: 'tqm', content: { schemaVersion: 1, bookType: 'textbook', units: [
    { id: 'u1', title: 'Unit I', topics: [{ id: 'faq', title: 'Frequently Asked Questions', blocks }] },
    { id: 'u2', title: 'Unit II', topics: [{ id: 'tools', title: 'Measurement Tools', blocks: [destination] }] },
  ] },
});
const publish = book => validateBook(book, { publishing: true });
test('native links resolve across units with the original question and answer intact', () => {
  const book = make([link]);
  assert.deepEqual(publish(book).content, book.content);
  assert.deepEqual(parseQuestionLink(link.url), { slug: 'tqm', unitId: 'u2', topicId: 'tools', questionId: 'real-q' });
  const search = createReaderIndex(book.content).search;
  assert.ok(searchBookIndex(search, 'quality measurement').some(match => match.blockId === 'real-q' && match.question));
  assert.equal(book.content.units[1].topics[0].blocks[0].answerBlocks[0].id, 'ans');
});

test('wrong unit, topic, question, non-question and reference-only destinations are rejected', () => {
  for (const url of ['/books/tqm/read/u1/tools/real-q', '/books/tqm/read/u2/faq/real-q', '/books/tqm/read/u2/tools/not-there']) {
    assert.throws(() => publish(make([{ ...link, url }])), /existing answered question/);
  }
  assert.throws(() => publish(make([link], { id: 'real-q', type: 'paragraph', text: 'Not a question' })), /existing answered question/);
  assert.throws(() => publish(make([link], { ...target, answerBlocks: [{ id: 'ans', type: 'paragraph', text: 'See the above answer.' }] })), /existing answered question|only an answer reference/);
  assert.equal(parseQuestionLink('/books/tqm/read/u2/tools/real-q?page=32'), null);
  assert.equal(parseQuestionLink('https://example.org/books/tqm/read/u2/tools/real-q'), null);
});

test('reference-only question pointers must be fixed before publishing', () => {
  for (const text of ['For answer refer Unit-II, Page No. 32, Q.No. 1.', 'Refer to Unit III, Question No. 5.', 'For answer see Page No. 45.', 'Refer to the previous question.', 'Same as Question No. 7.', 'See the above answer.', 'Answer is available in another unit.']) {
    const book = make([{ id: 'ref-q', type: 'question', text: 'Q1. Example?', answerBlocks: [{ id: 'ref-a', type: 'html', text: '<p>' + text + '</p>' }] }]);
    assert.doesNotThrow(() => validateBook(book));
    assert.throws(() => publish(book), /only an answer reference/);
  }
});

test('reference-only ordered lists and legacy FAQ markup cannot publish', () => {
  const item = 'Q1. Explain quality measurement. (2023) — For answer refer Unit-II, Page No. 32, Q.No. 1.';
  for (const block of [
    { id: 'list', type: 'ordered-list', text: 'Essay questions with answer references', items: [item] },
    { id: 'html', type: 'html', text: '<ul><li>' + item + '</li></ul>' },
    { id: 'plain', type: 'paragraph', text: item },
    { id: 'tab', type: 'table', text: 'FAQ', rows: [['Question', 'Answer'], ['Explain quality', 'For answer see Page No. 45.']] },
  ]) assert.throws(() => publish(make([block])), /unresolved answer reference/);
});

test('standalone answers, academic citations and intentionally similar exercise pointers are retained', () => {
  for (const text of [
    'Quality is measured using defined criteria. Refer to Unit II, Question No. 1.',
    'Refer to Unit II. The definition of quality measurement is the assessment of relevant indicators.',
    'According to the textbook, quality is the conformance to requirements.',
    '[Refer Similar, Q13]',
  ]) assert.doesNotThrow(() => publish(make([{ id: 'complete', type: 'question', text: 'Explain quality.', answerBlocks: [{ id: 'a', type: 'paragraph', text }] }])));
});

test('native reference questions preserve IDs, metadata, search and reject chained or cyclic links', () => {
  const alias = { id: 'revision-q', type: 'question', text: link.text, questionMeta: { number: '7', kind: 'essay' }, answerBlocks: [{...link, id: 'alias-link'}] };
  const book = make([alias]);
  assert.deepEqual(publish(book).content, book.content);
  assert.ok(searchBookIndex(createReaderIndex(book.content).search, 'quality measurement').some(match => match.blockId === alias.id && match.question));
  const cycle = { ...target, answerBlocks: [{...link, id: 'cycle-link', url: '/books/tqm/read/u1/faq/revision-q'}] };
  assert.throws(() => publish(make([alias], cycle)), /existing answered question/);
  assert.throws(() => publish(make([{...alias, answerBlocks: [{...link, url: '/books/another/read/u2/tools/real-q'}]}])), /reference questions must link/);
});

test('combined FAQ arrow pointers and shortened answer-reference wording cannot publish', () => {
  assert.throws(() => publish(make([{id:'combined',type:'question',text:'Frequently Asked Questions',answerBlocks:[{id:'list',type:'html',text:'<h4>Essay Questions</h4><ol><li>Explain quality measurement. → <strong>See Q2</strong></li></ol>'}]}])), /unresolved answer reference/);
  assert.throws(() => publish(make([{id:'ref',type:'question',text:'Explain quality.',answerBlocks:[{id:'ptr',type:'paragraph',text:'Answer: For ans refer ESAQ-3 & 4.'}]}])), /only an answer reference/);
  assert.throws(() => publish(make([{...link,url:'/books/tqm/read/u2/tools/real-q?page=32'}])), /stable book\/unit\/topic\/question route/);
});
