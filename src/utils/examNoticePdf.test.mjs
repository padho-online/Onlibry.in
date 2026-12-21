import assert from 'node:assert/strict';
import {
  buildPdfFilename,
  classifyPdfError,
  resolvePdfFetchUrl,
} from './examNoticePdf.js';

// 1. resolvePdfFetchUrl
assert.equal(
  resolvePdfFetchUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing'),
  'https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMnOpQrStUvWxYz'
);
assert.equal(
  resolvePdfFetchUrl('  https://example.edu/notices/exam-2026.pdf  '),
  'https://example.edu/notices/exam-2026.pdf'
);
assert.equal(resolvePdfFetchUrl(''), '');
assert.equal(resolvePdfFetchUrl(null), '');

// 2. buildPdfFilename
assert.equal(
  buildPdfFilename('Osmania University: MBA (Sem III) Exam Notice / 2026?'),
  'Osmania-University-MBA-(Sem-III)-Exam-Notice-2026.pdf'
);
assert.equal(buildPdfFilename(''), 'exam-notice.pdf');
assert.equal(buildPdfFilename('///'), 'exam-notice.pdf');

// 3. classifyPdfError
assert.match(classifyPdfError({ name: 'PasswordException' }), /password-protected|encrypted/i);
assert.match(classifyPdfError({ name: 'InvalidPDFException' }), /valid PDF|corrupted/i);
assert.match(classifyPdfError({ name: 'MissingPDFException' }), /could not be found/i);
assert.match(
  classifyPdfError({ name: 'UnexpectedResponseException', message: 'Unexpected server response (404)' }),
  /404/
);
assert.match(
  classifyPdfError({ name: 'UnknownErrorException', message: 'Failed to fetch' }),
  /cross-origin|network/i
);

console.log('ExamNoticePdf helper tests passed');
