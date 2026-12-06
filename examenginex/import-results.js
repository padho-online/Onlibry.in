import {readFile} from 'node:fs/promises';
import dotenv from 'dotenv';

const [file,destination,mode='validate']=process.argv.slice(2);
if(!file||!destination||!['validate','apply'].includes(mode))throw Error('Usage: node examenginex/import-results.js <private-ndjson-export> <staging-worker-url> [validate|apply]');
const base=new URL(destination);
if(base.protocol!=='https:'||base.username||base.password||base.port||!/^examenginex-staging\.[a-z0-9-]+\.workers\.dev$/.test(base.hostname))throw Error('Use the staging Worker');
dotenv.config({path:'examenginex/.env.local',quiet:true});
if(!process.env.EXAM_GATEWAY_SECRET)throw Error('Staging secret is missing');
const records=(await readFile(file,'utf8')).replace(/^\uFEFF/,'').split(/\r?\n/).filter(line=>line.trim()).map(line=>JSON.parse(line));
if(!records.length||new Set(records.map(r=>r.sourceId)).size!==records.length)throw Error('Empty export or duplicate source IDs');
const totals={rows:records.length,new:0,matched:0,conflict:0};
for(let offset=0;offset<records.length;offset+=30){
  const response=await fetch(new URL('/admin/legacy-results',base),{method:'POST',
    headers:{Authorization:'Bearer '+process.env.EXAM_GATEWAY_SECRET,'Content-Type':'application/json'},
    body:JSON.stringify({apply:mode==='apply',rows:records.slice(offset,offset+30)}),signal:AbortSignal.timeout(30000)
  });
  const result=await response.json();
  if(!Array.isArray(result.rows))throw Error('Import stopped at row '+(offset+1)+': '+(result.error||response.status));
  for(const row of result.rows)totals[row.state]++;
}
console.log(JSON.stringify(totals));
if(totals.conflict)process.exitCode=1;
