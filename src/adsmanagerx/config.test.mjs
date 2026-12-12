import assert from 'node:assert/strict';
import {BOOK_PLACEMENTS,DEFAULT_CONFIG,canShowAd,pdfAdAfter,adPath} from './config.js';
const on={...DEFAULT_CONFIG,enabled:true};
assert.equal(canShowAd(DEFAULT_CONFIG,'pdf_reader_inline',{loading:false}),false);
assert.equal(canShowAd(on,'pdf_reader_inline',{loading:false}),true);
for(const flag of ['loading','isSubscribed','isPaid','isPurchased','isPreview','isExamActive']) assert.equal(canShowAd(on,'pdf_reader_inline',{loading:false,[flag]:true}),false);
assert.equal(canShowAd(on,'unknown',{loading:false}),false);
assert.equal(canShowAd({...on,placements:{pdf_reader_inline:false}},'pdf_reader_inline',{loading:false}),false);
assert.deepEqual(Array.from({length:21},(_,i)=>i+1).filter(p=>pdfAdAfter(p,21)),[5,10,15,20]);
assert.equal(pdfAdAfter(5,5),false);
assert.equal(adPath('pdf_reader_inline'),'/23301294554/pdf_reader_inline');
for (const placement of BOOK_PLACEMENTS) {
  assert.equal(canShowAd(on,placement,{loading:false}),false);
  const enabled={...on,placements:{...on.placements,[placement]:true}};
  assert.equal(canShowAd(enabled,placement,{loading:false}),true);
  for (const flag of ['loading','isSubscribed','isPaid','isPreview']) {
    assert.equal(canShowAd(enabled,placement,{loading:false,[flag]:true}),false);
  }
}
console.log('AdsManagerX config tests passed');
