// examenginex/quality-audit.test.js
// Deterministic regression tests for the legacy question quality audit.
import assert from 'node:assert/strict';
import {
  AUDIT_VERSION,
  auditPaper,
  auditQuestion,
  excelSerialToIsoDate,
  normalizeOptionText,
  summarizeAudit
} from './quality-audit.js';

const option = (id, text, extra = {}) => ({id, text, ...extra});
const baseQuestion = (overrides = {}) => ({
  id: 'q1',
  sectionId: 'legacy-whole-paper',
  text: 'Which oxide of nitrogen is a neutral oxide?',
  options: [option('A', 'NO'), option('B', 'NO2'), option('C', 'N2O'), option('D', 'N2O5')],
  correctOptionId: 'C',
  ...overrides
});
const basePaper = (questions = [baseQuestion()], overrides = {}) => ({
  paperId: 'cpget-test',
  kind: 'mock',
  title: 'Test paper',
  expectedQuestions: questions.length,
  durationSeconds: 5400,
  scheme: {default: {correct: 1, incorrect: 0, unanswered: 0}},
  questions,
  ...overrides
});
const codes = (findings) => findings.map((item) => item.code);

// --- Pure helpers -----------------------------------------------------------
assert.equal(normalizeOptionText('  Kingdom–Division  '), 'kingdom-division');
assert.equal(excelSerialToIsoDate(45000), '2023-03-15');
assert.equal(excelSerialToIsoDate('46005'), '2025-12-14');
assert.equal(excelSerialToIsoDate('abc'), null);
assert.equal(excelSerialToIsoDate(-4), null);

// --- Clean question ---------------------------------------------------------
assert.deepEqual(auditQuestion(baseQuestion()), []);

// --- Structural defects -----------------------------------------------------
assert.ok(codes(auditQuestion(baseQuestion({text: ''}))).includes('MISSING_QUESTION_TEXT'));
assert.ok(codes(auditQuestion(baseQuestion({options: []}))).includes('MISSING_OPTIONS'));
assert.ok(codes(auditQuestion(baseQuestion({options: [option('A', 'only')]}))).includes('TOO_FEW_OPTIONS'));
assert.ok(codes(auditQuestion(baseQuestion({correctOptionId: 'Z'}))).includes('INVALID_CORRECT_OPTION'));
assert.ok(codes(auditQuestion(baseQuestion({correctOptionId: ''}))).includes('MISSING_CORRECT_OPTION'));
assert.ok(codes(auditQuestion(baseQuestion({
  options: [option('A', 'NO'), option('B', ''), option('C', 'N2O'), option('D', 'N2O5')]
}))).includes('EMPTY_OPTION_TEXT'));

const duplicateOptions = auditQuestion(baseQuestion({
  options: [option('A', 'Parliament members'), option('B', 'Elected MPs+MLAs'), option('C', 'Elected MPs+MLAs'), option('D', 'Others')],
  correctOptionId: 'B'
}));
const duplicateFinding = duplicateOptions.find((item) => item.code === 'DUPLICATE_OPTIONS');
assert.deepEqual(duplicateFinding.optionPairs, [['B', 'C']]);
assert.equal(duplicateFinding.severity, 'error');

// Two-option true/false style questions are shorthands, not missing data.
const shortPaper = auditPaper(basePaper([
  baseQuestion({id: 'q1', text: 'The size of the population is represented by the property called density.', options: [option('A', 'TRUE'), option('B', 'FALSE')], correctOptionId: 'A'})
]));
assert.ok(codes(shortPaper.findings).includes('FEWER_OPTIONS_THAN_EXPECTED'));

// --- Spreadsheet date serial corruption -------------------------------------
const dateQuestion = baseQuestion({
  id: 'q90',
  text: 'When did Mission Kakatiya was initiated in Telangana State?',
  options: [option('A', '46005'), option('B', '45975'), option('C', '45852'), option('D', '45822')],
  correctOptionId: 'A'
});
const dateFinding = auditQuestion(dateQuestion).find((item) => item.code === 'EXCEL_DATE_SERIAL_OPTION');
assert.ok(dateFinding, 'date serial corruption must be reported');
assert.equal(dateFinding.severity, 'error');
assert.equal(dateFinding.repair.kind, 'proposal-only');
assert.deepEqual(dateFinding.repair.proposals[0], {
  optionId: 'A',
  raw: '46005',
  proposedText: '2025-12-14',
  requiresSourceReview: true
});

// Legitimate numeric coding questions must not be reported as date corruption.
const codingQuestion = baseQuestion({
  id: 'q65',
  text: 'If SHARE is coded as 43256 and ARRIVE is coded as 255176 then the code for SHIVER is',
  options: [option('A', '431765'), option('B', '427165'), option('C', '421365'), option('D', '47365')],
  correctOptionId: 'A'
});
assert.ok(!codes(auditQuestion(codingQuestion)).includes('EXCEL_DATE_SERIAL_OPTION'));

// Mathematics papers: clustered serials mean the expressions were lost. The audit
// reports them for review but must not invent a replacement value.
const lostMathQuestion = baseQuestion({
  id: 'q2',
  text: 'If cos(2x) = a0 + a1x + ... then find the value of a4',
  options: [option('A', '1'), option('B', '-2'), option('C', '45691'), option('D', '45660')],
  correctOptionId: 'C'
});
const lostMath = auditQuestion(lostMathQuestion).find((item) => item.code === 'EXCEL_DATE_SERIAL_OPTION');
assert.equal(lostMath.repair.kind, 'review-only');
assert.equal(lostMath.repair.proposals, undefined);

assert.ok(codes(auditQuestion(baseQuestion({text: 'Question:'}))).includes('PLACEHOLDER_QUESTION_TEXT'));

// --- Math, markup and diagram defects ---------------------------------------
assert.ok(codes(auditQuestion(baseQuestion({text: 'Solve $x^2 + 2x'}))).includes('UNBALANCED_MATH_DELIMITER'));
assert.ok(codes(auditQuestion(baseQuestion({text: 'Value of (a+b is'}))).includes('UNBALANCED_PARENTHESES'));
assert.ok(codes(auditQuestion(baseQuestion({text: 'Which reagent &nbsp; is used?'}))).includes('RAW_HTML_IN_TEXT'));
assert.ok(codes(auditQuestion(baseQuestion({text: 'Broken \uFFFD text'}))).includes('CORRUPT_CHARACTERS'));
assert.ok(codes(auditQuestion(baseQuestion({text: 'Rate constant k = \u00c3\u2014 10'}))).includes('MOJIBAKE_TEXT'));
assert.ok(codes(auditQuestion(baseQuestion({text: 'What is X in the following reaction?', options: [option('A', 'A'), option('B', 'B'), option('C', 'C'), option('D', 'D')]}))).includes('IMAGE_DEPENDENT_WITHOUT_ASSET'));
assert.ok(codes(auditQuestion(baseQuestion({sourceAsset: 'http://insecure.example/x.png'}))).includes('BROKEN_SOURCE_IMAGE_REFERENCE'));
const imageWithAsset = auditQuestion(baseQuestion({text: 'What is X in the following reaction?', sourceAsset: 'https://res.cloudinary.com/x/y.png'}));
assert.ok(!codes(imageWithAsset).includes('IMAGE_DEPENDENT_WITHOUT_ASSET'));

// --- Paper level checks -----------------------------------------------------
const duplicateIds = auditPaper(basePaper([baseQuestion({id: 'q1'}), baseQuestion({id: 'q1'})], {expectedQuestions: 2}));
assert.ok(codes(duplicateIds.findings).includes('DUPLICATE_QUESTION_ID'));

const duplicateTexts = auditPaper(basePaper([
  baseQuestion({id: 'q1'}),
  baseQuestion({id: 'q2'})
], {expectedQuestions: 2}));
assert.ok(codes(duplicateTexts.findings).includes('DUPLICATE_QUESTION_TEXT'));

const countMismatch = auditPaper(basePaper([baseQuestion()], {expectedQuestions: 100}));
assert.ok(codes(countMismatch.findings).includes('QUESTION_COUNT_MISMATCH'));

const badMarking = auditPaper(basePaper([baseQuestion()], {scheme: {default: {correct: -1, incorrect: 0}}}));
assert.ok(codes(badMarking.findings).includes('INVALID_MARKING_SCHEME'));

// Fraction marking schemes are valid (scoring.js supports "1/3" strings).
const fractionMarking = auditPaper(basePaper([baseQuestion()], {scheme: {default: {correct: 2, incorrect: '1/3'}}}));
assert.ok(!codes(fractionMarking.findings).includes('INVALID_MARKING_SCHEME'));

const badDuration = auditPaper(basePaper([baseQuestion()], {durationSeconds: 0}));
assert.ok(codes(badDuration.findings).includes('INVALID_DURATION'));

// The audit never mutates the input.
const original = basePaper([baseQuestion({text: '', options: []})]);
const snapshotBefore = JSON.stringify(original);
auditPaper(original);
assert.equal(JSON.stringify(original), snapshotBefore);

// --- Summary ----------------------------------------------------------------
const summary = summarizeAudit([auditPaper(original), auditPaper(basePaper())]);
assert.equal(summary.auditVersion, AUDIT_VERSION);
assert.equal(summary.papers, 2);
assert.equal(summary.questions, 2);
assert.ok(summary.severity.error > 0);
assert.ok(summary.codes.MISSING_QUESTION_TEXT >= 1);
assert.equal(summary.severity.error, summary.findings - summary.severity.warning - summary.severity.info);

console.log('Legacy question quality audit tests passed');
