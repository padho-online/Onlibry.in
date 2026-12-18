import assert from 'node:assert/strict';
import {
  isOpenPreviewPage, previewCacheKey, previewOpenPageCount, previewPageDisplay,
  previewPageIndex, PREVIEW_POLICY
} from './file-preview-pattern.js';

assert.equal(previewOpenPageCount(50), 30);
assert.deepEqual(Array.from({length:50},(_,i)=>previewPageIndex(i+1)).filter(Boolean),
  Array.from({length:30},(_,i)=>i+1));
for (const page of [4,5,9,10,49,50]) {
  assert.equal(isOpenPreviewPage(page), false);
  assert.equal(previewPageIndex(page), 0);
}
assert.equal(previewPageIndex(1), 1);
assert.equal(previewPageIndex(3), 3);
assert.equal(previewPageIndex(6), 4);
assert.equal(previewPageIndex(48), 30);
assert.match(PREVIEW_POLICY, /3-open-2-locked/);
assert.equal(previewCacheKey({id:'file-1',version:'etag-1'}), 'file-previews/file-1/etag-1/' + encodeURIComponent(PREVIEW_POLICY) + '.pdf');
assert.notEqual(previewCacheKey({id:'file-1',version:'etag-2'}), previewCacheKey({id:'file-1',version:'etag-1'}));
assert.notEqual(previewCacheKey({id:'file-1',version:'etag-1',policy:'v2'}), previewCacheKey({id:'file-1',version:'etag-1'}));
assert.deepEqual(Array.from({length:12},(_,i)=>previewPageDisplay(i+1,3,true)),
 ['sample','sample','sample','locked','locked','image','image','image','locked','locked','image','image']);
console.log('Preview page mapping, policy and cache-key tests passed');
