import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { parseExamFile, prepareFullExamImport, parseDelimitedText, parseStructuredTextQuestions, buildDraftFromObjects, generateSampleCsvTemplate } from '../src/utils/examImportParser.js';
import { categorizePaper, buildCategorySummary, groupPapersByCategory } from '../src/utils/examCatalog.js';

function createTestZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const [name, content] of Object.entries(entries)) {
    const nameBytes = Buffer.from(name, 'utf8');
    const raw = Buffer.from(content, 'utf8');
    const comp = deflateRawSync(raw);

    const local = Buffer.alloc(30 + nameBytes.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    nameBytes.copy(local, 30);

    localParts.push(local, comp);

    const central = Buffer.alloc(46 + nameBytes.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBytes.copy(central, 46);
    centralParts.push(central);

    offset += local.length + comp.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(entries).length, 8);
  eocd.writeUInt16LE(Object.keys(entries).length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

const makeFile = (name, bytes) => ({
  name,
  text: async () => Buffer.from(bytes).toString('utf8'),
  arrayBuffer: async () => {
    const b = Buffer.from(bytes);
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  }
});

// 1. CSV + bilingual test
const csvText = generateSampleCsvTemplate();
const csvResult = await parseExamFile(makeFile('sample_mock.csv', csvText), { kind: 'mock', category: 'Mathematics' });
assert.equal(csvResult.format, 'csv');
assert.equal(csvResult.draft.questions.length, 2);
assert.equal(csvResult.draft.questions[0].correctOptionId, '2');
assert.equal(csvResult.draft.questions[1].correctOptionId, '2');
assert.equal(csvResult.draft.scheme.sections.length, 2);

// 2. Real synthesized XLSX test
const sharedStrings = `<sst><si><t>Question</t></si><si><t>Option A</t></si><si><t>Option B</t></si><si><t>Correct</t></si><si><t>Explanation</t></si><si><t>2 + 2 = ?</t></si><si><t>3</t></si><si><t>4</t></si><si><t>B</t></si><si><t>Sum is 4</t></si></sst>`;
const sheet1 = `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c><c r="E1" t="s"><v>4</v></c></row><row r="2"><c r="A2" t="s"><v>5</v></c><c r="B2" t="s"><v>6</v></c><c r="C2" t="s"><v>7</v></c><c r="D2" t="s"><v>8</v></c><c r="E2" t="s"><v>9</v></c></row></sheetData></worksheet>`;
const xlsxBuf = createTestZip({ 'xl/sharedStrings.xml': sharedStrings, 'xl/worksheets/sheet1.xml': sheet1 });
const xlsxResult = await parseExamFile(makeFile('excel_quiz.xlsx', xlsxBuf), { kind: 'quiz' });
assert.equal(xlsxResult.format, 'excel');
assert.equal(xlsxResult.draft.questions[0].text, '2 + 2 = ?');
assert.equal(xlsxResult.draft.questions[0].correctOptionId, '2');
assert.equal(xlsxResult.draft.questions[0].reviewStatus, 'approved');

// 3. Structured TXT test
const txt = `
Section: Polity
Q1. Who is the head of state in India?
A) Prime Minister
B) President
C) Chief Justice
D) Speaker
Answer: B
Explanation: Article 52-53 vests executive power in the President.

2. Inline test? A) Yes B) No C) Maybe D) None
Ans: A
`;
const txtResult = await parseExamFile(makeFile('polity.txt', txt));
assert.equal(txtResult.format, 'txt');
assert.equal(txtResult.draft.questions.length, 2);
assert.equal(txtResult.draft.questions[0].correctOptionId, '2');
assert.equal(txtResult.draft.questions[1].correctOptionId, '1');

// 4. DOCX test
const docxBuf = createTestZip({
  'word/document.xml': '<w:document><w:body><w:p><w:r><w:t>1. Capital of India?</w:t></w:r></w:p><w:p><w:r><w:t>A) Mumbai</w:t></w:r></w:p><w:p><w:r><w:t>B) New Delhi</w:t></w:r></w:p><w:p><w:r><w:t>Answer: B</w:t></w:r></w:p></w:body></w:document>'
});
const docxResult = await parseExamFile(makeFile('gk.docx', docxBuf));
assert.equal(docxResult.format, 'docx');
assert.equal(docxResult.draft.questions[0].correctOptionId, '2');

// 5. JSON array test
const jsonResult = await parseExamFile(makeFile('data.json', JSON.stringify([{ question: 'H2O is?', optA: 'Water', optB: 'Acid', correct: 'A' }])));
assert.equal(jsonResult.draft.questions[0].correctOptionId, '1');

const fullExam = JSON.parse(readFileSync(new URL('../docs/manuals/examples/exam-full-draft.json', import.meta.url), 'utf8'));
const source = { ...fullExam, identityKind: 'quiz', sourceKey: 'source/previous', slug: 'previous' };
const fullResult = await parseExamFile(makeFile('full.json', '\uFEFF' + JSON.stringify(source)), {
  title: 'Filename guess', durationMinutes: 15, kind: 'quiz',
});
const imported = prepareFullExamImport(fullResult, 'exam-new').draft;
assert.equal(imported.paperId, 'exam-new');
assert.equal(imported.slug, 'exam-new');
assert.equal(imported.identityKind, undefined);
assert.equal(imported.sourceKey, undefined);
assert.equal(imported.title, fullExam.title);
assert.equal(imported.kind, fullExam.kind);
assert.equal(imported.free, fullExam.free);
assert.equal(imported.durationSeconds, fullExam.durationSeconds);
assert.equal(imported.expectedQuestions, 2);
assert.equal(imported.scheme.metadata.subCategory, 'Management');
assert.equal(imported.scheme.metadata.sourceTrust, 'structured-file');
assert.deepEqual(imported.scheme.sections, fullExam.scheme.sections);
assert.deepEqual(imported.scheme.default, fullExam.scheme.default);
assert.deepEqual(imported.questions, fullExam.questions);
assert.throws(() => prepareFullExamImport(jsonResult, 'exam-list'), /full ExamEngineX JSON/);
assert.throws(() => prepareFullExamImport({ ...fullResult, draft: { ...source, questions: [null] } }, 'exam-bad'), /Question 1/);
assert.throws(() => prepareFullExamImport({ ...fullResult, draft: { ...source, expectedQuestions: 4 } }, 'exam-bad'), /question count/i);
await assert.rejects(parseExamFile(makeFile('invalid.json', '{')), /valid JSON/);

// 6. Auto-categorization tests
const samplePapers = [
  { id: '1', originalName: 'cpget-ds', displayName: 'CPGET 2026 Data Science Shift 3', category: 'General', isFree: true },
  { id: '2', originalName: 'ssc-cgl', displayName: 'SSC CGL Tier 1 Practice', category: '', isFree: false },
  { id: '3', originalName: 'custom', displayName: 'Custom Mock', category: 'State PSC', subCategory: 'Group 2', isFree: false }
].map(categorizePaper);

assert.equal(samplePapers[0].autoCategory, 'CPGET');
assert.equal(samplePapers[0].autoSubCategory, 'Data Science');
assert.equal(samplePapers[0].yearTag, '2026');
assert.equal(samplePapers[1].autoCategory, 'SSC & Central Exams');
assert.equal(samplePapers[2].autoCategory, 'State PSC');
assert.equal(samplePapers[2].autoSubCategory, 'Group 2');
assert.equal(buildCategorySummary(samplePapers).length, 3);
assert.equal(groupPapersByCategory(samplePapers).length, 3);

console.log('Exam import parser & catalog tests passed');
