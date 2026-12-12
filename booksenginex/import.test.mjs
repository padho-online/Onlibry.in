import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectColumns, parseDelimited, previewRows } from './import.mjs';

test('quoted CSV and partially valid grouped imports retain existing matching IDs on replacement', () => {
  const [header, ...rows] = parseDelimited('Chapter,Section,Question,Answer\r\nUnit,Topic,"a, ""quoted""\nquestion",Answer\nUnit,Topic,"a, ""quoted""\nquestion",Answer\nUnit,Topic,,Answer', ',');
  const book = { title: 'Fixture', slug: 'fixture', content: { schemaVersion: 1, bookType: 'question-answer', units: [] } };
  const mapping = detectColumns(header);
  const initial = previewRows({ book, rows, mapping });
  assert.equal(initial.added.length, 1);
  assert.equal(initial.issues.length, 2);
  assert.equal(initial.content.units[0].topics[0].blocks[0].text, 'a, "quoted"\nquestion');
  const replaced = previewRows({ book: { ...book, content: initial.content }, rows, mapping, replace: true });
  assert.deepEqual(replaced.content, initial.content);
  assert.equal(previewRows({ book: { ...book, content: initial.content }, rows, mapping }).added.length, 0);
  assert.throws(() => parseDelimited('x,"bad', ','), /Unterminated/);
});
