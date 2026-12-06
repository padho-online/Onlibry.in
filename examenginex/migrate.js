import { isRetiredExam } from './retired-papers.js';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {normalizeLegacyPaper} from './legacy.js';
import {paperMarking} from './scoring.js';

const mode=process.argv[2];
const input=process.argv[3];
if(!input||!['snapshot','validate','import-drafts'].includes(mode))throw Error('Usage: node examenginex/migrate.js snapshot|validate|import-drafts <directory> [worker-url] [--only <sourceId>] [--allow-count-mismatch]');
const flagIndex=name=>process.argv.indexOf(name);
const flagValue=name=>{const index=flagIndex(name);return index>0?process.argv[index+1]:null;};
const only=flagValue('--only');
const allowCountMismatch=process.argv.includes('--allow-count-mismatch');
const directory=resolve(input);
const catalog='https://onlibry-main-api.mdhabibul12212141.workers.dev';
const sourceMap={mock:['mock-tests','tests','src/services/mockTestService.js'],quiz:['quizzes','quizzes','src/services/quizService.js']};
const digest=value=>createHash('sha256').update(value).digest('hex');
const issue=e=>String(e.message).slice(0,180);

async function fetchJson(url,options){
  const response=await fetch(url,{...options,signal:AbortSignal.timeout(40_000)});
  if(!response.ok)throw Error('Source HTTP '+response.status);
  return response.json();
}

if(mode==='snapshot'){
  await mkdir(directory,{recursive:true});
  const report={createdAt:new Date().toISOString(),items:[],failed:[]};
  for(const [kind,[route,field,path]] of Object.entries(sourceMap)){
    const source=await readFile(path,'utf8');
    const liveUrl=source.match(/https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec/)?.[0];
    if(!liveUrl)throw Error('Apps Script source not found');
    const data=await fetchJson(catalog+'/api/'+route);
    if(!Array.isArray(data[field]))throw Error('Invalid catalog response');
    const pending=data[field].filter(item=>!isRetiredExam(kind,item.id));
    await Promise.all(Array.from({length:3},async()=>{
      while(pending.length){
        const item=pending.shift();
        try{
          const name=kind+'-'+digest(String(item.id)).slice(0,24)+'.json';
          const file=join(directory,name);
          let payload,content;
          try{content=await readFile(file,'utf8');}
          catch(e){if(e.code!=='ENOENT')throw e;}
          if(content){
            const saved=JSON.parse(content);
            if(saved.kind!==kind||String(saved.item?.id)!==String(item.id))throw Error('Snapshot identity differs');
            payload=saved.payload;
          }else{
            const url=new URL(liveUrl);
            url.search=new URLSearchParams({action:'getExamData',examName:item.sheet_name||item.name});
            payload=await fetchJson(url);
            if(payload.status!=='success'||!Array.isArray(payload.questions)||!payload.questions.length)throw Error('Invalid paper response');
            content=JSON.stringify({kind,item,payload});
            await writeFile(file,content,{flag:'wx'});
          }
          if(payload.status!=='success'||!Array.isArray(payload.questions)||!payload.questions.length)throw Error('Invalid paper response');
          report.items.push({kind,sourceId:String(item.id),name,checksum:digest(content),questions:payload.questions.length});
        }catch(e){report.failed.push({kind,sourceId:String(item.id),reason:issue(e)});}
      }
    }));
  }
  report.items.sort((a,b)=>a.name.localeCompare(b.name));
  await writeFile(join(directory,'manifest.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({saved:report.items.length,failed:report.failed.length}));
  if(report.failed.length)process.exitCode=1;
}else{
  const manifest=JSON.parse(await readFile(join(directory,'manifest.json'),'utf8'));
  const duplicates=new Set();
  const report={papers:0,questions:0,issues:[...manifest.failed],notes:[]};
  let destination;
  if(mode==='import-drafts'){
    destination=new URL(process.argv[4]);
    if(destination.protocol!=='https:'||destination.username||destination.password||destination.port||
      !destination.hostname.endsWith('.workers.dev')||!destination.hostname.startsWith('examenginex-staging.'))throw Error('An ExamEngineX staging Worker URL is required');
    if(!process.env.EXAM_GATEWAY_SECRET||process.env.EXAM_GATEWAY_SECRET.length<32)throw Error('Missing staging gateway secret');
  }
  for(const entry of manifest.items){
    if(isRetiredExam(entry.kind,entry.sourceId))continue;
    try{
      if(only&&entry.sourceId!==only)continue;
      if(!/^(mock|quiz)-[a-f0-9]{24}\.json$/.test(entry.name))throw Error('Invalid snapshot path');
      const content=await readFile(join(directory,entry.name),'utf8');
      if(digest(content)!==entry.checksum)throw Error('Snapshot checksum differs');
      const {kind,item,payload}=JSON.parse(content);
      const draft=normalizeLegacyPaper(kind,item,payload,{allowCountMismatch});
      const identity=kind+':'+draft.paperId;
      if(duplicates.has(identity))throw Error('Duplicate legacy paper ID');
      duplicates.add(identity);
      paperMarking(draft.scheme,draft.questions);
      if(draft.questions.length!==entry.questions)throw Error('Manifest question count differs');
      if(draft.sourceConfiguredQuestions!==draft.questions.length){
        report.notes.push({kind:entry.kind,sourceId:entry.sourceId,
          note:'Source config expected '+draft.sourceConfiguredQuestions+' questions but the legacy response contains '+draft.questions.length+'. Review before publishing.'});
      }
      if(destination)await fetchJson(new URL('/admin/drafts',destination),{
        method:'POST',headers:{Authorization:'Bearer '+process.env.EXAM_GATEWAY_SECRET,'Content-Type':'application/json'},
        body:JSON.stringify(draft)
      });
      report.papers++;report.questions+=draft.questions.length;
    }catch(e){report.issues.push({kind:entry.kind,sourceId:entry.sourceId,reason:issue(e)});}
  }
  console.log(JSON.stringify(report,null,2));
  if(report.issues.length)process.exitCode=1;
}
