// src/utils/bannerTemplates.test.mjs
// Deterministic tests for the homepage slider banner templates.
import assert from 'node:assert/strict';
import {
  BANNER_TEMPLATES,
  FALLBACK_BANNER_GRADIENT,
  bannerTemplateValue,
  getBannerTemplate
} from './bannerTemplates.js';

assert.equal(BANNER_TEMPLATES.length, 6);
assert.equal(new Set(BANNER_TEMPLATES.map((t) => t.key)).size, 6);

for (const template of BANNER_TEMPLATES) {
  assert.equal(getBannerTemplate(bannerTemplateValue(template.key)).key, template.key);
  assert.ok(template.gradient.includes('bg-gradient-to-'));
}

assert.equal(getBannerTemplate('https://example.com/banner.jpg'), null);
assert.equal(getBannerTemplate('template:missing'), null);
assert.equal(getBannerTemplate(''), null);
assert.ok(FALLBACK_BANNER_GRADIENT.includes('from-slate-800'));

console.log('Banner template tests passed');
