import assert from 'node:assert/strict';
import { parseInstruction, validateProposal, propose, geminiConfigured } from './commercial-proposal.js';

const options = {
  categories: ['CPGET', 'NEET', 'WEBSITE'],
  packages: [
    {
      id: 'pkg_all_ads', name: '24-hour verification benefits',
      included_content: [
        { type: 'file', id: '*' }, { type: 'mock', id: '*' }, { type: 'quiz', id: '*' }
      ],
      ad_free_benefits: 1, download_permissions: 0, status: 'active'
    },
    {
      id: 'pkg_files', name: 'Files only',
      included_content: [{ type: 'file', id: '*' }],
      ad_free_benefits: 0, download_permissions: 1, status: 'active'
    }
  ],
  content: [
    { type: 'category', id: 'CPGET', name: 'CPGET' },
    { type: 'file', id: '*', name: 'All PDFs' },
    { type: 'mock', id: '*', name: 'All mock tests' },
    { type: 'quiz', id: '*', name: 'All quizzes' },
    { type: 'file', id: 'f1', name: 'CPGET previous paper' }
  ]
};

// English instruction
const english = parseInstruction('plan', 'CPGET Pro plan at ₹499 for 3 months with all PDFs, mocks and quizzes, ad-free but no downloads', options);
assert.equal(english.name, 'CPGET 3 Months Access');
assert.equal(english.selling_price, 499);
assert.equal(english.validity_duration, 3);
assert.equal(english.validity_unit, 'months');
assert.equal(english.category, 'CPGET');
assert.equal(english.benefits.file, true);
assert.equal(english.benefits.mock, true);
assert.equal(english.benefits.quiz, true);
assert.equal(english.benefits.ad_free, true);
assert.equal(english.benefits.download, false);

// Hindi instruction
const hindi = parseInstruction('plan', 'NEET के सभी मॉक टेस्ट 6 महीने के लिए ₹299', options);
assert.equal(hindi.selling_price, 299);
assert.equal(hindi.validity_duration, 6);
assert.equal(hindi.validity_unit, 'months');
assert.equal(hindi.category, 'NEET');

// Hinglish instruction and 24-hour conversion
const hinglish = parseInstruction('plan', 'Sabhi PDF aur quiz 24 hours ke liye ₹1, ads free', options);
assert.equal(hinglish.selling_price, 1);
assert.equal(hinglish.validity_duration, 1);
assert.equal(hinglish.validity_unit, 'days');
assert.equal(hinglish.benefits.file, true);
assert.equal(hinglish.benefits.quiz, true);
assert.equal(hinglish.benefits.ad_free, true);

// Lifetime + exact package resolution
const lifetime = validateProposal('plan', parseInstruction('plan', 'Lifetime files access ₹999', options), options);
assert.equal(lifetime.patch.validity_unit, 'lifetime');
assert.equal(lifetime.patch.packageIds[0], 'pkg_files');
assert.equal(lifetime.patch.plan_type, 'custom');

// Exact package for file+mock+quiz+ad-free but no downloads
const exact = validateProposal('plan', {
  benefits: { file: true, mock: true, quiz: true, ad_free: true, download: false }
}, options);
assert.equal(exact.patch.packageIds[0], 'pkg_all_ads');
assert.equal(exact.patch.excluded_benefits[0], 'PDF downloading');

// Current-plan editing only patches asked fields
const edit = parseInstruction('plan', 'make it 6 months and price 599', options, { name: 'CPGET Pro', selling_price: 499, validity_duration: 3, validity_unit: 'months' });
assert.equal(edit.name, undefined);
assert.equal(edit.selling_price, 599);
assert.equal(edit.validity_duration, 6);

// Package instruction resolves exact content names
const pkg = validateProposal('package', parseInstruction(
  'package',
  'CPGET previous paper package for 30 days at ₹99 with ad-free and downloads',
  options
), options);
assert.equal(pkg.patch.selling_price, 99);
assert.equal(pkg.patch.validity_duration, 30);
assert.equal(pkg.patch.included_content[0].id, 'f1');
assert.equal(pkg.patch.ad_free_benefits, true);
assert.equal(pkg.patch.download_permissions, true);

// Local fallback must work without Gemini and must not claim Gemini.
const previous = { key: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL };
delete process.env.GEMINI_API_KEY;
delete process.env.GOOGLE_GEMINI_API_KEY;
delete process.env.GEMINI_MODEL;
assert.equal(geminiConfigured(), false);
const fallback = await propose('plan', '₹149 for 1 month with all PDFs', options);
assert.equal(fallback.source, 'local');
assert.equal(fallback.patch.selling_price, 149);
assert.ok(fallback.warning);

// Gemini path with a mocked provider response.
process.env.GEMINI_API_KEY = 'test-key-not-real';
process.env.GEMINI_MODEL = 'gemini-2.5-flash';
const originalFetch = globalThis.fetch;
try {
  let body;
  globalThis.fetch = async (url, input) => {
    body = JSON.parse(input.body);
    return Response.json({
      candidates: [{ content: { parts: [{ text: JSON.stringify({ name: 'AI Draft', selling_price: 249, validity_duration: 2, validity_unit: 'months', benefits: { file: true, mock: true, quiz: true, ad_free: false, download: true } }) }] } }]
    });
  };
  const ai = await propose('plan', 'AI draft for 2 months at ₹249 with all PDFs, mocks, quizzes and downloads', options);
  assert.equal(ai.source, 'gemini');
  assert.equal(ai.patch.name, 'AI Draft');
  assert.equal(ai.patch.selling_price, 249);
  assert.ok(body.generationConfig.responseJsonSchema);
} finally {
  globalThis.fetch = originalFetch;
  if (previous.key === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = previous.key;
  if (previous.model === undefined) delete process.env.GEMINI_MODEL;
  else process.env.GEMINI_MODEL = previous.model;
}

console.log('commercial-proposal tests passed');
