import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createReaderIndex, searchBookIndex } from './reader-index.mjs';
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
