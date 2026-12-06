// src/utils/examMetaDetect.test.mjs
// Deterministic tests for PDF/file-name metadata detection used by the admin importer.
import assert from 'node:assert/strict';
import { detectExamMeta, parseDurationMinutes, parseMarkingText } from './examMetaDetect.js';

const filename = detectExamMeta({ fileName: 'CPGET - Data Science - 2026 Shift 3.pdf' });
assert.equal(filename.meta.kind, 'mock');
assert.equal(filename.meta.category, 'CPGET');
assert.equal(filename.meta.subCategory, 'Data Science');

const quizFile = detectExamMeta({ fileName: 'quiz-biochemistry-topics11-15.csv' });
assert.equal(quizFile.meta.kind, 'quiz');
assert.equal(quizFile.meta.subCategory, 'Biochemistry');

const ssc = detectExamMeta({ fileName: 'SSC CGL Mock Test 12.pdf' });
assert.equal(ssc.meta.category, 'SSC');
assert.equal(ssc.meta.kind, 'mock');

const paperText = 'M.Sc. Data Science (CPGET 2026) Shift 3. Duration: 90 minutes. Each question carries 1 mark. There is no negative marking.';
const fromPdf = detectExamMeta({ fileName: 'paper.pdf', text: paperText });
assert.equal(fromPdf.meta.category, 'CPGET');
assert.equal(fromPdf.meta.subCategory, 'Data Science');
assert.equal(fromPdf.meta.durationMinutes, 90);
assert.equal(fromPdf.meta.positiveMark, 1);
assert.equal(fromPdf.meta.negativeMark, 0);

// Real Osmania/CPGET PDF layout: long-form category, bare duration, Correct/Wrong Marks.
const cpgetPdf = detectExamMeta({
  fileName: '68_QP_26.pdf',
  text: 'Common Post Graduate Entrance Tests. Question Paper Name : M Sc Mathematics 8th July 2026 Shift 2. Subject Name : M.Sc. Mathematics. Duration : 90. Number of Questions : 100. Correct Marks : 1 Wrong Marks : 0'
});
assert.equal(cpgetPdf.meta.kind, 'mock');
assert.equal(cpgetPdf.meta.category, 'CPGET');
assert.equal(cpgetPdf.meta.subCategory, 'Mathematics');
assert.equal(cpgetPdf.meta.durationMinutes, 90);
assert.equal(cpgetPdf.meta.positiveMark, 1);
assert.equal(cpgetPdf.meta.negativeMark, 0);
assert.equal(parseMarkingText('Wrong Marks : -0.33').negativeMark, 0.33);

const hours = parseDurationMinutes('Time allowed: 2 hours 15 minutes');
assert.equal(hours, 135);
assert.equal(parseDurationMinutes('Duration: 1 hour 30 minutes'), 90);
assert.equal(parseDurationMinutes('nothing here'), null);

const third = parseMarkingText('1 mark for each correct answer and 1/3 negative marking.');
assert.equal(third.positiveMark, 1);
assert.equal(third.negativeMark, 0.33);

const decimal = parseMarkingText('Each question carries 4 marks. 1.25 marks will be deducted for a wrong answer.');
assert.equal(decimal.positiveMark, 4);
assert.equal(decimal.negativeMark, 1.25);

assert.equal(parseMarkingText('No negative marking.').negativeMark, 0);

const free = detectExamMeta({ fileName: 'CPGET Economics Free Test.pdf' });
assert.equal(free.meta.free, true);

const premium = detectExamMeta({ fileName: 'ICET Premium Paper.pdf' });
assert.equal(premium.meta.free, false);

console.log('Exam metadata detection tests passed');
