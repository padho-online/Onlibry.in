import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createReaderIndex, storedReaderIndex, searchBookIndex } from './reader-index.mjs';
test('rank unordered question and answer words and legacy entries', () => {
 const blocks = [
 {id:'a',type:'question',text:'Explain Deming',answer:'quality management principles'},
 {id:'b',type:'question',text:'Management principles of quality'},
 {id:'c',type:'question',text:'Quality management',answerBlocks:[{type:'paragraph',text:'principles'}]},
 {id:'d',type:'question',text:'Quality management'},
 {id:'e',type:'paragraph',text:'unrelated'}];
 const index=createReaderIndex({units:[{id:'u',topics:[{id:'t',blocks}]}]}).search;
 assert.deepEqual(searchBookIndex(index,'QUALITY principles management').map(x=>x.blockId),['b','c','d','a']);
 assert.deepEqual(searchBookIndex(index,'quality quality principles management').map(x=>x.blockId),['b','c','d','a']);
 assert.equal(searchBookIndex(index,'unrelatedness').length,0);
 assert.ok(searchBookIndex(index,'principles').find(x=>x.blockId==='a').snippet);
 assert.equal(searchBookIndex([{question:true,label:'Quality',terms:'quality management',blockId:'old'}],'management quality')[0].blockId,'old');
});

test('large canonical content never causes derived indexes to exceed the safe row budget', () => {
  const content = { schemaVersion: 1, bookType: 'question-answer', units: [{
    id: 'u', title: 'Unit', topics: [{ id: 't', title: 'Topic', blocks:
      Array.from({ length: 7000 }, (_, i) => ({
        id: `q-${i}`, type: 'question', text: 'Question '.repeat(16) + i, answer: 'Answer',
      })),
    }],
  }] };
  const canonical = JSON.stringify(content);
  assert.ok(Buffer.byteLength(canonical) <= 1700 * 1024);
  assert.ok(Buffer.byteLength(JSON.stringify(createReaderIndex(content).manifest)) > 1800 * 1024 - Buffer.byteLength(canonical));
  const stored = storedReaderIndex(content, canonical);
  assert.equal(stored.manifestJson, null);
  assert.equal(stored.searchIndex, null);
  assert.equal(createReaderIndex(content).manifest.units[0].topics[0].questions.length, 7000);
});
