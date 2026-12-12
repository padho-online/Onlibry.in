// lib/exam-pricing.test.mjs
// Unit tests for the shared exam free/paid + price helpers.
//
// Regression context: the legacy D1 fallback in mockTestService/quizService
// invented ₹49/₹29 when a row carried no price, and treated only `is_free === 1`
// as free. A free exam could therefore render a price, and a paid exam with an
// explicit price of 0 could render an invented fee.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  contentPrice,
  examFreeMark,
  examPriceLabel,
  examSalePrice,
  filePremiumMark,
  filePurchasePrice
} from './content-price.js';

test('examFreeMark reads engine booleans and legacy 1/0 marks', () => {
  assert.equal(examFreeMark({ free: true }), true);
  assert.equal(examFreeMark({ free: false }), false);
  assert.equal(examFreeMark({ is_free: 1 }), true);
  assert.equal(examFreeMark({ is_free: 0 }), false);
  assert.equal(examFreeMark({ isFree: 'true' }), true);
  assert.equal(examFreeMark({ isFree: 'false' }), false);
  assert.equal(examFreeMark({ is_free: 1, isFree: true }), true);
});

test('examFreeMark fails closed on missing or contradictory marks', () => {
  assert.equal(examFreeMark({}), null);
  assert.equal(examFreeMark({ free: null, is_free: null }), null);
  assert.equal(examFreeMark({ free: true, is_free: 0 }), null);
  assert.equal(examFreeMark({ free: 'yes' }), null);
});

test('examSalePrice never invents a fee', () => {
  assert.equal(examSalePrice({ is_free: 0, price: 25 }), 25);
  assert.equal(examSalePrice({ is_free: 0 }), null);
  assert.equal(examSalePrice({ free: true, price: 29 }), 0);
  assert.equal(examSalePrice({ free: false, price: 0 }), 0);
  assert.equal(examSalePrice({ free: false, price: '19.5' }), 19.5);
  assert.equal(examSalePrice({ free: false, price: 'n/a' }), null);
});

test('examPriceLabel is the single display rule', () => {
  assert.equal(examPriceLabel({ free: true, price: 29 }), 'Free');
  assert.equal(examPriceLabel({ is_free: 1 }), 'Free');
  assert.equal(examPriceLabel({ is_free: 0, price: 29 }), '₹29');
  assert.equal(examPriceLabel({ is_free: 0 }), 'Administrator review');
  assert.equal(examPriceLabel({}), 'Administrator review');
  assert.equal(examPriceLabel({ is_free: 0, price: 0 }), 'Administrator review');
});

test('file pricing helpers are unchanged', () => {
  assert.equal(filePremiumMark({ is_premium: 1 }), true);
  assert.equal(filePurchasePrice({ is_premium: 1, price: 17.5 }), 17.5);
  assert.equal(filePurchasePrice({ is_premium: 1 }), null);
  assert.equal(filePurchasePrice({ is_premium: 0, price: 17.5 }), 0);
  assert.equal(contentPrice(''), null);
});
