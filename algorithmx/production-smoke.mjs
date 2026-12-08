import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

const origin='https://onlibry.in';
const paths=['/','/files','/api/subscriptionx?action=algorithm_discover&scope=home',
  '/api/subscriptionx?action=algorithm_discover&scope=files'];
const results=[];
for (let batch=0;batch<5;batch++) {
  // Two in flight at most, with a pause between pairs.
  for (const group of [paths.slice(0,2),paths.slice(2)]) {
    await Promise.all(group.map(async path=>{
      const start=performance.now();
      const response=await fetch(origin+path,{signal:AbortSignal.timeout(10000)});
      if (path.includes('algorithm_discover')) {
        assert.equal(response.headers.get('cache-control'),'no-store');
        const data=await response.json();
        assert.equal(data.success,true);
        assert.equal(data.enabled,true);
      } else await response.arrayBuffer();
      results.push({path,ms:Math.round(performance.now()-start),status:response.status});
    }));
    await wait(1000);
  }
}
const timing=results.map(x=>x.ms).sort((a,b)=>a-b);
const p95=timing[Math.ceil(timing.length*0.95)-1];
console.log(JSON.stringify({requests:results.length,succeeded:results.filter(x=>x.status===200).length,
  medianMs:timing[Math.floor(timing.length/2)],p95Ms:p95,maxMs:timing.at(-1)}));
assert.ok(results.every(x=>x.status===200));
