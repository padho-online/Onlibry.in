import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import deliverPdf from './delivery.js';

const secret = 'local-pdf-test-secret';
const id = 'test-file';
const bytes = new Uint8Array([1,2,3,4,5]);
let premium = 1;
let price = 3;
let visible = 1;
let reads = 0;
const env = {
  FILE_DELIVERY_SECRET: secret,
  CATALOG:{prepare:()=>({bind:()=>({all:async()=>({results:[{id,price,is_premium:premium,show_on_website:visible}]})})})},
  MY_BUCKET:{
    head:async()=>({size:bytes.length,etag:'file-etag',httpEtag:'"file-etag"'}),
    get:async(_key,{range})=>{
      reads++;
      return {body:range?bytes.slice(range.offset,range.offset+range.length):bytes};
    }
  }
};
const grant=(mode,seconds=20)=>{
  const expiry=Math.floor(Date.now()/1000)+seconds;
  const hash=createHmac('sha256',secret).update(JSON.stringify([id,mode,expiry])).digest('hex');
  return expiry+'.'+hash;
};
const request=(path,init)=>deliverPdf(new Request('https://example.test'+path,init),env);
for(const path of ['/test-file.pdf','/view/test-file','/download/test-file?subscribed=true']) {
  assert.equal((await request(path)).status,403);
}
assert.equal((await request('/download/test-file?grant='+grant('view'))).status,403);
assert.equal((await request('/view/test-file?grant='+grant('view',-1))).status,403);
assert.equal(reads,0);
const view=await request('/view/test-file?grant='+grant('view'),{headers:{Range:'bytes=1-2'}});
assert.equal(view.status,206);
assert.equal(view.headers.get('Content-Range'),'bytes 1-2/5');
assert.match(view.headers.get('Cache-Control'),/no-store/);
assert.deepEqual([...new Uint8Array(await view.arrayBuffer())],[2,3]);
assert.equal((await request('/view/test-file?grant='+grant('view'),{method:'HEAD'})).status,200);
const download=await request('/download/test-file?grant='+grant('download'));
assert.equal(download.status,200);
assert.match(download.headers.get('Content-Disposition'),/^attachment/);
price=null;
assert.equal((await request('/view/test-file')).status,403);
price=2;
assert.equal((await request('/view/test-file')).status,403);
price=0;
assert.equal((await request('/view/test-file')).status,403);
premium=null;
assert.equal((await request('/view/test-file')).status,403);
premium=0;
price=29;
assert.equal((await request('/download/test-file')).status,403);
assert.equal((await request('/view/test-file')).status,403);
assert.equal((await request('/view/test-file?grant='+grant('view'))).status,200);
assert.equal((await request('/view/test-file?grant='+grant('view'),{headers:{Range:'bytes=42-'}})).status,416);
visible=0;
assert.equal((await request('/view/test-file?grant='+grant('view'))).status,404);
console.log('PDF delivery authorization and range tests passed');
