import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateBook } from './content.mjs';
import {
  applyAllSafeFixes,
  BOOK_LIMITS,
  findJsonPathLocation,
  inspectAndNormalizeHtmlSource,
  normalizeMarkdownToRichHtml,
  repairJsonText,
  splitOversizedText,
  suggestBlockType,
  summarizeChanges,
  validateContentDiagnostics,
} from './smart-validator.mjs';

function baseBook(units) {
  return {
    title: 'Smart Validator Fixture',
    slug: 'smart-validator-fixture',
    content: { schemaVersion: 1, bookType: 'textbook', units },
  };
}

test('1. detects invalid section attributes in exported HTML', () => {
  const html = `<article data-schema-version="1" data-book-type="textbook">
  <section class="chapter"><h2>Unit 1</h2></section>
</article>`;
  const result = inspectAndNormalizeHtmlSource(html);
  assert.ok(result.issues.some(i => i.code === 'SECTION_ATTRIBUTES'));
});

test('2. escapes nested HTML formatting inside <p> and promotes to rich-text/html', () => {
  const html = `<article data-schema-version="1" data-book-type="textbook">
  <section data-unit="u1">
    <h2>Unit 1</h2>
    <section data-topic="t1">
      <h3>Topic 1</h3>
      <div data-block="b1" data-type="paragraph"><p>An <strong>important</strong> term.</p></div>
    </section>
  </section>
</article>`;
  const result = inspectAndNormalizeHtmlSource(html);
  assert.ok(result.issues.some(i => i.code === 'NESTED_HTML_IN_P'));
  assert.ok(result.source.includes('data-type="rich-text"'));
  assert.ok(result.source.includes('&lt;strong&gt;important&lt;/strong&gt;'));
});

test('3. detects and restores existing ID mismatch on scoped HTML edits', () => {
  const html = `<section data-topic="wrong-id"><h3>Topic</h3></section>`;
  const result = inspectAndNormalizeHtmlSource(html, { expectedId: 'orig-topic-id', scope: 'topic' });
  assert.ok(result.issues.some(i => i.code === 'ID_MISMATCH'));
  assert.ok(result.source.includes('data-topic="orig-topic-id"'));
});

test('4. suggests and auto-fixes unsupported block type aliases', () => {
  assert.equal(suggestBlockType('bullet-list'), 'unordered-list');
  assert.equal(suggestBlockType('numbered-list'), 'ordered-list');
  assert.equal(suggestBlockType('math'), 'equation');
  assert.equal(suggestBlockType('callout'), 'note');
  const book = baseBook([{
    id: 'u1', title: 'Unit I', topics: [{
      id: 't1', title: 'Short Questions', blocks: [
        { id: 'q1', type: 'question', text: 'List features.', answer: '', answerBlocks: [
          { id: 'a1', type: 'bullet-list', text: 'Key points', items: ['One', 'Two'] },
        ] },
      ],
    }],
  }]);
  const diag = validateContentDiagnostics(book);
  const typeIssue = diag.issues.find(i => i.code === 'UNSUPPORTED_BLOCK_TYPE');
  assert.ok(typeIssue);
  assert.equal(typeIssue.autoFixable, true);
  assert.equal(typeIssue.path, 'content.units[0].topics[0].blocks[0].answerBlocks[0].type');
  const fixed = applyAllSafeFixes(book);
  assert.equal(fixed.value.content.units[0].topics[0].blocks[0].answerBlocks[0].type, 'unordered-list');
  assert.doesNotThrow(() => validateBook(fixed.value));
});

test('5. repairs recoverable malformed JSON (fences, comments, trailing & missing commas)', () => {
  const raw = '```json\n{\n  "title": "Test"\n  "slug": "test",\n  // comment\n  "items": [1, 2, ],\n}\n```';
  const repaired = repairJsonText(raw);
  assert.equal(repaired.valid, true);
  const parsed = JSON.parse(repaired.text);
  assert.equal(parsed.title, 'Test');
  assert.equal(parsed.slug, 'test');
  assert.deepEqual(parsed.items, [1, 2]);
});

test('6. detects and restores missing mandatory <p> inside <div data-block>', () => {
  const html = `<article data-schema-version="1" data-book-type="textbook">
  <section data-unit="u1"><h2>U</h2><section data-topic="t1"><h3>T</h3>
    <div data-block="b1" data-type="unordered-list"><ul><li>Item</li></ul></div>
  </section></section>
</article>`;
  const result = inspectAndNormalizeHtmlSource(html);
  assert.ok(result.issues.some(i => i.code === 'MISSING_PARAGRAPH'));
  assert.ok(result.source.includes('<div data-block="b1" data-type="unordered-list"><p></p>'));
});

test('7. splits topics exceeding 150 blocks while preserving all IDs and order', () => {
  const blocks = Array.from({ length: 165 }, (_, i) => ({ id: `blk-${i}`, type: 'paragraph', text: `Content ${i}` }));
  const book = baseBook([{ id: 'u1', title: 'Unit 1', topics: [{ id: 't1', title: 'Big Topic', blocks }] }]);
  const diag = validateContentDiagnostics(book);
  assert.ok(diag.issues.some(i => i.code === 'TOPIC_BLOCK_LIMIT' && i.autoFixable));
  const fixed = applyAllSafeFixes(book);
  assert.equal(fixed.value.content.units[0].topics.length, 2);
  assert.equal(fixed.value.content.units[0].topics[0].blocks.length, 150);
  assert.equal(fixed.value.content.units[0].topics[1].blocks.length, 15);
  assert.equal(fixed.value.content.units[0].topics[0].blocks[0].id, 'blk-0');
  assert.equal(fixed.value.content.units[0].topics[1].blocks[14].id, 'blk-164');
  assert.doesNotThrow(() => validateBook(fixed.value));
});

test('8. normalizes Markdown bold, italic, highlight, underline and code into safe HTML', () => {
  const md = 'This is **bold**, *italic*, ==highlighted==, __underlined__, and `x=1` with <script>bad()</script>.';
  const html = normalizeMarkdownToRichHtml(md);
  assert.ok(html.includes('<strong>bold</strong>'));
  assert.ok(html.includes('<em>italic</em>'));
  assert.ok(html.includes('<mark>highlighted</mark>'));
  assert.ok(html.includes('<u>underlined</u>'));
  assert.ok(html.includes('<code>x=1</code>'));
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  const book = baseBook([{ id: 'u1', title: 'U', topics: [{ id: 't1', title: 'T', blocks: [{ id: 'b1', type: 'paragraph', text: '**Def:** Energy.' }] }] }]);
  const fixed = applyAllSafeFixes(book);
  assert.equal(fixed.value.content.units[0].topics[0].blocks[0].type, 'rich-text');
  assert.equal(fixed.value.content.units[0].topics[0].blocks[0].text, '<strong>Def:</strong> Energy.');
});

test('9-11. preserves numbered lists, bullet lists, and pads uneven comparison tables', () => {
  const book = baseBook([{
    id: 'u1', title: 'U', topics: [{
      id: 't1', title: 'T', blocks: [
        { id: 'ol1', type: 'ordered-list', text: 'Steps', items: [{ text: 'First' }, 'Second'] },
        { id: 'ul1', type: 'unordered-list', text: 'Points', items: ['Alpha', 'Beta'] },
        { id: 'tb1', type: 'table', text: 'Comparison', rows: [['Term', 'A', 'B'], ['Speed', 'Fast']] },
      ],
    }],
  }]);
  const fixed = applyAllSafeFixes(book);
  assert.deepEqual(fixed.value.content.units[0].topics[0].blocks[0].items, ['First', 'Second']);
  assert.deepEqual(fixed.value.content.units[0].topics[0].blocks[1].items, ['Alpha', 'Beta']);
  assert.deepEqual(fixed.value.content.units[0].topics[0].blocks[2].rows[1], ['Speed', 'Fast', '']);
  assert.doesNotThrow(() => validateBook(fixed.value));
});

test('12-13. escapes raw <svg> inside HTML <p> and preserves valid SVG and KaTeX blocks', () => {
  const html = `<article data-schema-version="1" data-book-type="textbook">
  <section data-unit="u1"><h2>U</h2><section data-topic="t1"><h3>T</h3>
    <div data-block="s1" data-type="svg"><p><svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg></p></div>
  </section></section>
</article>`;
  const result = inspectAndNormalizeHtmlSource(html);
  assert.ok(result.issues.some(i => i.code === 'INVALID_SVG_WRAP'));
  assert.ok(result.source.includes('&lt;svg viewBox=&quot;0 0 10 10&quot;&gt;'));

  const book = baseBook([{
    id: 'u1', title: 'U', topics: [{
      id: 't1', title: 'T', blocks: [
        { id: 's1', type: 'svg', text: '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>' },
        { id: 'eq1', type: 'equation', text: 'E = mc^2' },
        { id: 'eq2', type: 'inline-equation', text: 'a^2 + b^2 = c^2' },
      ],
    }],
  }]);
  const diag = validateContentDiagnostics(book);
  assert.equal(diag.strictValid, true);
  assert.equal(diag.summary.errors, 0);
});

test('14. preserves first valid ID, dedupes duplicates, and generates missing IDs only', () => {
  const book = baseBook([{
    id: 'u1', title: 'U', topics: [{
      id: 't1', title: 'T', blocks: [
        { id: 'dup', type: 'paragraph', text: 'First keeps ID' },
        { id: 'dup', type: 'paragraph', text: 'Second gets new ID' },
        { type: 'paragraph', text: 'Missing ID' },
      ],
    }],
  }]);
  const diag = validateContentDiagnostics(book);
  assert.ok(diag.issues.some(i => i.code === 'DUPLICATE_ID'));
  assert.ok(diag.issues.some(i => i.code === 'MISSING_ID'));
  const fixed = applyAllSafeFixes(book);
  const blocks = fixed.value.content.units[0].topics[0].blocks;
  assert.equal(blocks[0].id, 'dup');
  assert.notEqual(blocks[1].id, 'dup');
  assert.ok(blocks[2].id);
  assert.doesNotThrow(() => validateBook(fixed.value));
});

test('15. splits oversized paragraphs without losing text and never splits SVG', () => {
  const longText = Array.from({ length: 400 }, (_, i) => `Sentence number ${i} explains the concept thoroughly.`).join(' ');
  assert.ok(longText.length > BOOK_LIMITS.maxTextLength);
  const chunks = splitOversizedText(longText, BOOK_LIMITS.maxTextLength);
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.every(c => c.length <= BOOK_LIMITS.maxTextLength));
  assert.equal(chunks.join(' '), longText);

  const bigSvg = `<svg viewBox="0 0 100 100">${'<rect width="1" height="1"/>'.repeat(1500)}</svg>`;
  const svgBook = baseBook([{ id: 'u1', title: 'U', topics: [{ id: 't1', title: 'T', blocks: [{ id: 's1', type: 'svg', text: bigSvg }] }] }]);
  const diag = validateContentDiagnostics(svgBook);
  const svgIssue = diag.issues.find(i => i.code === 'BLOCK_TEXT_LIMIT');
  assert.ok(svgIssue);
  assert.equal(svgIssue.autoFixable, false);
});

test('16. compacts oversized answerBlocks (>20) preserving all text', () => {
  const answerBlocks = Array.from({ length: 25 }, (_, i) => ({ id: `ab-${i}`, type: 'paragraph', text: `Step ${i}` }));
  const book = baseBook([{ id: 'u1', title: 'U', topics: [{ id: 't1', title: 'T', blocks: [{ id: 'q1', type: 'question', text: 'Explain?', answer: '', answerBlocks }] }] }]);
  const diag = validateContentDiagnostics(book);
  assert.ok(diag.issues.some(i => i.code === 'ANSWER_BLOCK_LIMIT'));
  const fixed = applyAllSafeFixes(book);
  const resultBlocks = fixed.value.content.units[0].topics[0].blocks[0].answerBlocks;
  assert.equal(resultBlocks.length, 20);
  assert.ok(resultBlocks.map(b => b.text).join('\n').includes('Step 24'));
  assert.doesNotThrow(() => validateBook(fixed.value));
});

test('17. reports book content exceeding 1000 KiB without truncating content', () => {
  const blocks = Array.from({ length: 100 }, (_, i) => ({ id: `b-${i}`, type: 'paragraph', text: 'A'.repeat(10500) }));
  const book = baseBook([{ id: 'u1', title: 'U', topics: [{ id: 't1', title: 'T', blocks }] }]);
  const diag = validateContentDiagnostics(book);
  const sizeIssue = diag.issues.find(i => i.code === 'CONTENT_SIZE_LIMIT');
  assert.ok(sizeIssue);
  assert.equal(sizeIssue.autoFixable, false);
});

test('18. collects multiple independent errors in a single pass', () => {
  const book = {
    title: 'Multi Error Book',
    slug: 'Bad Slug!',
    content: {
      bookType: 'invalid-type',
      units: [{
        id: 'u1', title: 'Unit 1', topics: [{
          id: 't1', title: 'Topic 1', blocks: [
            { id: 'b1', type: 'bullet-list', items: ['One'] },
            { id: 'b1', type: 'paragraph', text: '**Bold** text' },
            { id: 'm1', type: 'mcq', text: 'Pick one', options: ['A', 'B'], correct: 'B' },
          ],
        }],
      }],
    },
  };
  const sourceText = JSON.stringify(book, null, 2);
  const diag = validateContentDiagnostics(book, { sourceText, format: 'json' });
  assert.ok(diag.issues.length >= 6);
  assert.ok(diag.summary.autoFixable >= 5);
  const loc = findJsonPathLocation(sourceText, 'content.units[0].topics[0].blocks[0].type');
  assert.ok(loc && loc.line > 1);
  const fixed = applyAllSafeFixes(book);
  assert.doesNotThrow(() => validateBook(fixed.value));
  const summary = summarizeChanges(fixed.changes);
  assert.ok(summary.total >= 5);
});

test('19. warns on duplicate IDs when appending and rekeys safely', () => {
  const existing = baseBook([{ id: 'u1', title: 'Existing', topics: [{ id: 't1', title: 'T', blocks: [{ id: 'b1', type: 'paragraph', text: 'Old' }] }] }]);
  const incoming = baseBook([{ id: 'u1', title: 'New', topics: [{ id: 't1', title: 'T', blocks: [{ id: 'b1', type: 'paragraph', text: 'New' }] }] }]);
  const diag = validateContentDiagnostics(incoming, { existingBook: existing, operation: 'append' });
  assert.ok(diag.issues.some(i => i.code === 'APPEND_DUPLICATE_IDS'));
  const fixed = applyAllSafeFixes(incoming, { existingBook: existing, operation: 'append' });
  assert.notEqual(fixed.value.content.units[0].id, 'u1');
});

test('20. flags malicious HTML and SVG as non-auto-fixable security errors', () => {
  const badHtml = `<article data-schema-version="1" data-book-type="textbook"><section data-unit="u1"><h2>U</h2><section data-topic="t1"><h3>T</h3><div data-block="b1" data-type="html"><p><script>alert(1)</script></p></div></section></section></article>`;
  const htmlResult = inspectAndNormalizeHtmlSource(badHtml);
  const secIssue = htmlResult.issues.find(i => i.code === 'UNSAFE_HTML');
  assert.ok(secIssue);
  assert.equal(secIssue.autoFixable, false);

  const badSvg = baseBook([{ id: 'u1', title: 'U', topics: [{ id: 't1', title: 'T', blocks: [{ id: 's1', type: 'svg', text: '<svg onload="alert(1)"><script>x</script></svg>' }] }] }]);
  const svgDiag = validateContentDiagnostics(badSvg);
  const svgSec = svgDiag.issues.find(i => i.code === 'UNSAFE_SVG');
  assert.ok(svgSec);
  assert.equal(svgSec.autoFixable, false);
});

test('21. HTML: detects and extracts unexpected <ul>, <table> and <svg> inside non-matching blocks', () => {
  const html = `<article data-schema-version="1" data-book-type="textbook">
  <section data-unit="u1"><h2>Unit 1</h2><section data-topic="t1"><h3>Topic 1</h3>
    <div data-block="p1" data-type="paragraph">
      <p>Intro text</p>
      <ul><li>Alpha</li><li>Beta</li></ul>
      <table><tr><th>Key</th><th>Val</th></tr><tr><td>A</td><td>1</td></tr></table>
    </div>
    <div data-block="n1" data-type="note">
      <p>See diagram</p>
      <svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>
    </div>
  </section></section>
</article>`;
  const result = inspectAndNormalizeHtmlSource(html);
  const markupIssues = result.issues.filter(i => i.code === 'UNSUPPORTED_MARKUP_IN_BLOCK');
  assert.equal(markupIssues.length, 3);
  assert.ok(markupIssues.every(i => i.autoFixable && i.line > 1));
  assert.ok(result.source.includes('data-block="p1"'));
  assert.ok(result.source.includes('data-block="n1"'));
  assert.ok(result.source.includes('data-type="unordered-list"'));
  assert.ok(result.source.includes('<li>Alpha</li>'));
  assert.ok(result.source.includes('<li>Beta</li>'));
  assert.ok(result.source.includes('data-type="table"'));
  assert.ok(result.source.includes('<td>Key</td><td>Val</td>'));
  assert.ok(result.source.includes('data-type="svg"'));
  assert.ok(result.source.includes('&lt;svg viewBox=&quot;0 0 10 10&quot;&gt;'));
  // Second pass should have zero unsupported-markup issues
  const recheck = inspectAndNormalizeHtmlSource(result.source);
  assert.equal(recheck.issues.filter(i => i.code === 'UNSUPPORTED_MARKUP_IN_BLOCK').length, 0);
});

test('22. HTML: moves unexpected child elements inside a question block into data-answer-blocks', () => {
  const html = `<article data-schema-version="1" data-book-type="textbook">
  <section data-unit="u1"><h2>Unit 1</h2><section data-topic="t1"><h3>Topic 1</h3>
    <div data-block="q1" data-type="question">
      <p>List two principles.</p>
      <p data-answer="">Summary answer.</p>
      <ul><li>Clarity</li><li>Consistency</li></ul>
    </div>
  </section></section>
</article>`;
  const result = inspectAndNormalizeHtmlSource(html);
  const issue = result.issues.find(i => i.code === 'UNSUPPORTED_MARKUP_IN_BLOCK' && i.blockId === 'q1');
  assert.ok(issue);
  assert.equal(issue.autoFixable, true);
  assert.ok(result.source.includes('<div data-answer-blocks="">'));
  assert.ok(result.source.includes('data-type="unordered-list"'));
  assert.ok(result.source.includes('<li>Clarity</li>'));
  assert.ok(result.source.includes('data-block="q1"'));
  const recheck = inspectAndNormalizeHtmlSource(result.source);
  assert.equal(recheck.issues.filter(i => i.code === 'UNSUPPORTED_MARKUP_IN_BLOCK').length, 0);
});

test('23. HTML: never auto-deletes unsafe child markup or misplaced question-only elements', () => {
  const html = `<article data-schema-version="1" data-book-type="textbook">
  <section data-unit="u1"><h2>Unit 1</h2><section data-topic="t1"><h3>Topic 1</h3>
    <div data-block="b1" data-type="paragraph">
      <p>Text</p>
      <p data-answer="">Should not be silently deleted</p>
    </div>
  </section></section>
</article>`;
  const result = inspectAndNormalizeHtmlSource(html);
  const issue = result.issues.find(i => i.code === 'UNSUPPORTED_MARKUP_IN_BLOCK' && i.blockId === 'b1');
  assert.ok(issue);
  assert.equal(issue.autoFixable, false);
  assert.ok(result.source.includes('Should not be silently deleted'));
});

test('24. JSON: detects and repairs unexpected children, markup, misplaced items and rows', () => {
  const book = baseBook([{
    id: 'u1', title: 'Unit I', topics: [{
      id: 't1', title: 'Topic 1', blocks: [
        { id: 'p1', type: 'paragraph', text: 'Key features', items: ['Fast', 'Safe'] },
        { id: 'p2', type: 'paragraph', text: 'Note:', markup: '<strong>Important</strong>' },
        { id: 'q1', type: 'question', text: 'Explain?', answer: 'See below.',
          rows: [['Col A', 'Col B'], ['1', '2']],
          children: [{ id: 'c1', type: 'paragraph', text: 'Extra explanation.' }],
        },
      ],
    }],
  }]);
  const diag = validateContentDiagnostics(book);
  const issues = diag.issues.filter(i => i.code === 'UNSUPPORTED_MARKUP_IN_BLOCK');
  assert.equal(issues.length, 4);
  assert.ok(issues.every(i => i.autoFixable));
  const fixed = applyAllSafeFixes(book);
  const blocks = fixed.value.content.units[0].topics[0].blocks;
  assert.equal(blocks[0].type, 'unordered-list');
  assert.deepEqual(blocks[0].items, ['Fast', 'Safe']);
  assert.equal(blocks[1].type, 'rich-text');
  assert.ok(blocks[1].text.includes('<strong>Important</strong>'));
  assert.equal(blocks[2].id, 'q1');
  assert.equal(blocks[2].answerBlocks.length, 2);
  assert.equal(blocks[2].answerBlocks[0].id, 'c1');
  assert.equal(blocks[2].answerBlocks[1].type, 'table');
  assert.doesNotThrow(() => validateBook(fixed.value));
});

test('25. smart-detects and converts bullet points, numbered lists and Markdown tables in plain text', () => {
  const book = baseBook([{
    id: 'u1', title: 'Unit I', topics: [{
      id: 't1', title: 'Topic 1', blocks: [
        { id: 'b1', type: 'paragraph', text: 'Key features:\n- Fast\n- Reliable\n- Secure' },
        { id: 'b2', type: 'paragraph', text: '1. First step\n2. Second step' },
        { id: 'b3', type: 'paragraph', text: '| Name | Role |\n| --- | --- |\n| Admin | Edit |' },
      ],
    }],
  }]);
  const diag = validateContentDiagnostics(book);
  assert.equal(diag.issues.filter(i => i.code === 'SMART_STRUCTURED_TEXT').length, 3);
  const fixed = applyAllSafeFixes(book);
  const blocks = fixed.value.content.units[0].topics[0].blocks;
  assert.equal(blocks[0].type, 'unordered-list');
  assert.equal(blocks[0].text, 'Key features:');
  assert.deepEqual(blocks[0].items, ['Fast', 'Reliable', 'Secure']);
  assert.equal(blocks[1].type, 'ordered-list');
  assert.deepEqual(blocks[1].items, ['First step', 'Second step']);
  assert.equal(blocks[2].type, 'table');
  assert.deepEqual(blocks[2].rows, [['Name', 'Role'], ['Admin', 'Edit']]);
  assert.doesNotThrow(() => validateBook(fixed.value));
});

test('26. repairs LaTeX backslashes, literal newlines, JS/Python syntax, prose wrappers, and truncated JSON', () => {
  const broken = `Here is your book JSON:
{
  title: 'Physics Notes',
  slug: 'physics-notes',
  published: True,
  content: {
    schemaVersion: 1,
    bookType: 'textbook',
    units: [
      {
        id: 'u1',
        title: 'Kinematics',
        topics: [
          {
            id: 't1',
            title: 'Formulas',
            blocks: [
              { id: 'b1', type: 'equation', text: '\\frac{1}{2}at^2 + \\theta + \\sqrt{x} + \\begin{aligned}a & b\\end{aligned}' }
              { id: 'b2', type: 'paragraph', text: "Line 1
Line 2" }
            ],
          }
        ]
      }
    ]
  `;
  const repaired = repairJsonText(broken);
  assert.equal(repaired.valid, true, repaired.error?.explanation);
  const parsed = JSON.parse(repaired.text);
  assert.equal(parsed.title, 'Physics Notes');
  assert.equal(parsed.published, true);
  assert.equal(parsed.content.units[0].topics[0].blocks[0].text, '\\frac{1}{2}at^2 + \\theta + \\sqrt{x} + \\begin{aligned}a & b\\end{aligned}');
  assert.ok(parsed.content.units[0].topics[0].blocks[0].text.includes('\\theta'));
  assert.equal(parsed.content.units[0].topics[0].blocks[1].text, 'Line 1\nLine 2');
});

test('27. repairs HTML named entities, thead/th tables, extra attributes, unclosed br, and direct svg', () => {
  const dirtyHtml = `<!DOCTYPE html>
  <article class="book-wrap">
    <section data-unit="u1" class="chapter">
      <h2 id="h-u1">Chapter 1 &mdash; Optics &amp; Waves</h2>
      <section data-topic="t1" style="margin:0">
        <h3>Snell&rsquo;s Law</h3>
        <div data-type="paragraph" class="para"><p class="lead">Angle = 30&deg;&nbsp;&times;&nbsp;2<br>Next line</p></div>
        <div data-block="tbl-1" data-type="table" class="tbl">
          <p></p>
          <table border="1">
            <thead><tr><th>Term</th><th>Symbol</th></tr></thead>
            <tbody><tr><td>Wavelength</td><td>&lambda;</td></tr></tbody>
          </table>
        </div>
        <div data-block="svg-1" data-type="svg"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="20"/></svg></div>
      </section>
    </section>
  </article>`;
  const inspected = inspectAndNormalizeHtmlSource(dirtyHtml);
  assert.ok(inspected.hasStructuredMarkup);
  assert.ok(!inspected.source.includes('&mdash;'));
  assert.ok(!inspected.source.includes('&nbsp;'));
  assert.ok(!inspected.source.includes('class='));
  assert.ok(!inspected.source.includes('<thead>'));
  assert.ok(inspected.source.includes('&lt;br/&gt;'));
  assert.ok(inspected.source.includes('data-type="rich-text"'));
  assert.ok(inspected.source.includes('&lt;svg viewBox=&quot;0 0 100 100&quot;&gt;'));
  assert.ok(inspected.source.includes('data-block="'));
});

test('28. strips equation delimiters, unescapes SVG in JSON, normalizes MCQ text answer & object tables', () => {
  const book = baseBook([{
    id: 'u1', title: 'Unit I', topics: [{
      id: 't1', title: 'Topic 1', blocks: [
        { id: 'eq1', type: 'equation', text: '$$E = mc^2$$' },
        { id: 'eq2', type: 'inline-equation', text: '\\(a^2 + b^2 = c^2\\)' },
        { id: 'svg1', type: 'svg', text: '&lt;svg viewBox="0 0 10 10"&gt;&lt;rect width="10" height="10"/&gt;&lt;/svg&gt;' },
        { id: 'tbl1', type: 'table', text: 'Data', rows: [{ Name: 'Alpha', Value: 1 }, { Name: 'Beta', Value: 2 }] },
        { id: 'mcq1', type: 'mcq', text: 'Capital of France?', options: ['London', 'Paris', 'Berlin'], correct: 'Paris', questionMeta: { year: '2025', marks: '2' } },
      ],
    }],
  }]);
  const fixed = applyAllSafeFixes(book);
  const blocks = fixed.value.content.units[0].topics[0].blocks;
  assert.equal(blocks[0].text, 'E = mc^2');
  assert.equal(blocks[1].text, 'a^2 + b^2 = c^2');
  assert.equal(blocks[2].text, '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>');
  assert.deepEqual(blocks[3].rows, [['Name', 'Value'], ['Alpha', '1'], ['Beta', '2']]);
  assert.equal(blocks[4].correct, 1);
  assert.equal(blocks[4].questionMeta.year, 2025);
  assert.equal(blocks[4].questionMeta.marks, 2);
  assert.doesNotThrow(() => validateBook(fixed.value));
});
