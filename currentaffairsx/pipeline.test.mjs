import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {
  batchCompleted,finishAutomatic,generationBatch,generationStatus,generationTime,
  hasEligible,istWindow,markBatchCompleted,missedGenerationBatch,pibPublicationDate,pibPublicationTime,
  releaseAutomatic,reserveAutomatic,resetAutomatic
} from './daily-generation.js';
import currentAffairs,{discover,parseModelJSON,pibListing} from './worker.js';

const now=Date.parse('2026-12-12T10:00:00+05:30');
const day=istWindow(now);
const resetAt=day.resetAt;

function openDatabase(){
  const sql=new DatabaseSync(':memory:');
  for(const file of ['schema.sql','migration-v5.sql','migration-daily-generation.sql','migration-retention.sql','migration-canonical-v6.sql'])
    sql.exec(readFileSync(new URL(file,import.meta.url),'utf8').replace(/^\uFEFF/,''));
  const db={
    prepare(query){
      return {
        bind(...args){
          return {
            first:()=>sql.prepare(query).get(...args),
            all:()=>({results:sql.prepare(query).all(...args)}),
            run:()=>({meta:sql.prepare(query).run(...args)})
          };
        },
        first:()=>sql.prepare(query).get(),
        all:()=>({results:sql.prepare(query).all()}),
        run:()=>({meta:sql.prepare(query).run()})
      };
    },
    async batch(statements){
      sql.exec('BEGIN');
      try{
        const results=statements.map(statement=>statement.run());
        sql.exec('COMMIT');
        return results;
      }catch(error){
        sql.exec('ROLLBACK');
        throw error;
      }
    }
  };
  return {sql,db};
}

function fixture(){
  return `<html><body><ul>
    <li><a href="/PressReleasePage.aspx?PRID=123">First Title</a><span>Posted on: 12 DEC 2026</span></li>
    <li><a href="/PressReleasePage.aspx?PRID=123">Duplicate PRID With A Different Title</a><span>Posted on: 12 DEC 2026</span></li>
    <li><a href="https://www.pib.gov.in/PressReleasePage.aspx?PRID=456&amp;lang=1">Second Release</a><span>Posted on: 12 DEC 2026</span></li>
    <li><a href="https://example.com/PressReleasePage.aspx?PRID=789">External release</a><span>Posted on: 12 DEC 2026</span></li>
    <li><a href="/PressReleasePage.aspx?PRID=bad">Invalid PRID</a></li>
  </ul></body></html>`;
}

function detail(){
  return `<html><body>
    <div id="PrDateTime">Posted on: 12 DEC 2026 9:15AM by PIB Delhi</div>
    <div id="pibReleaseBody"><p>${'Official release text. '.repeat(40)}</p></div>
  </body></html>`;
}

const listing=fixture();
const parsed=pibListing(listing,{now});
assert.deepEqual(parsed.map(item=>item.id),['123','456']);
assert.ok(parsed.every(item=>item.today));
assert.ok(parsed.every(item=>item.source.startsWith('https://www.pib.gov.in/PressReleasePage.aspx?PRID=')));
assert.equal(pibPublicationDate('<div id="PrDateTime">Posted On: 12 DEC 2026</div>'),day.start);
assert.equal(pibPublicationDate('<div id="PrDateTime">Posted on : 12&nbsp;December 2026</div>'),day.start);
assert.equal(pibPublicationTime('<div id="PrDateTime">Posted On: 12 DEC 2026</div>'),null);
assert.equal(pibPublicationTime('<div id="PrDateTime">Posted On: 12 DEC 2026 9:15AM by PIB Delhi</div>'),
  Date.parse('2026-12-12T09:15:00+05:30'));

const {sql,db}=openDatabase();
const env={DB:db};
const originalFetch=globalThis.fetch;
try{
  globalThis.fetch=async input=>{
    const url=String(input);
    if(url.includes('AllRelease.aspx'))return new Response(listing,{status:200});
    if(url.includes('PressReleasePage.aspx'))return new Response(detail(),{status:200});
    return new Response('not found',{status:404});
  };
  assert.equal(await discover(env,{syncDates:true,now}),2);
  assert.equal(sql.prepare('SELECT COUNT(*) AS total FROM releases').get().total,2);
  assert.equal(sql.prepare("SELECT COUNT(*) AS total FROM releases WHERE status='new'").get().total,2);
  assert.equal(sql.prepare('SELECT COUNT(*) AS total FROM articles').get().total,0);
  assert.equal(sql.prepare('SELECT COUNT(*) AS total FROM cax_release_dates').get().total,2);
  assert.equal(sql.prepare('SELECT published_at FROM cax_release_dates WHERE id=?').get('123').published_at,
    Date.parse('2026-12-12T09:15:00+05:30'));

  // A second discovery must not create another release, date or article.
  assert.equal(await discover(env,{syncDates:true,now}),0);
  assert.equal(sql.prepare('SELECT COUNT(*) AS total FROM releases').get().total,2);
  assert.equal(sql.prepare('SELECT COUNT(*) AS total FROM cax_release_dates').get().total,2);
  assert.equal(sql.prepare('SELECT COUNT(*) AS total FROM articles').get().total,0);
}finally{
  globalThis.fetch=originalFetch;
}

sql.exec("UPDATE settings SET value='true' WHERE key='engine'");
sql.exec("UPDATE settings SET value='2' WHERE key='daily_generation_limit'");
const first=await reserveAutomatic(db,now);
assert.equal(first.id,'123');
const article=id=>['slug-'+id,'Title','Description','Policy','## Why in News\n\nBody','[]','https://www.pib.gov.in/PressReleasePage.aspx?PRID='+id];
assert.equal(await finishAutomatic(db,first,article(first.id),now),true);
assert.equal(sql.prepare('SELECT COUNT(*) AS total FROM articles').get().total,1);
assert.equal(sql.prepare('SELECT status FROM releases WHERE id=?').get('123').status,'generated');
assert.equal(await finishAutomatic(db,first,article(first.id),now),false);
assert.equal(sql.prepare('SELECT COUNT(*) AS total FROM articles').get().total,1);
const second=await reserveAutomatic(db,now);
assert.equal(second.id,'456');
assert.equal(await finishAutomatic(db,second,article(second.id),now),true);
assert.equal(await reserveAutomatic(db,now),null);
assert.equal(sql.prepare("SELECT COUNT(*) AS total FROM cax_auto_generation WHERE generated=1").get().total,2);

// A release is retried at most three times, then becomes a permanent failure
// until an explicit admin retry clears its queue record.
sql.exec("UPDATE settings SET value='10' WHERE key='daily_generation_limit'");
sql.prepare('INSERT INTO releases(id,url,title) VALUES(?,?,?)').run('789','source','Third Release');
sql.prepare('INSERT INTO cax_release_dates(id,published_at) VALUES(?,?)').run('789',now-1000);
for(let attempt=1;attempt<=3;attempt+=1){
  const reservation=await reserveAutomatic(db,now);
  assert.equal(reservation.id,'789');
  assert.equal(sql.prepare('SELECT attempts FROM cax_auto_generation WHERE id=?').get('789').attempts,attempt);
  await releaseAutomatic(db,reservation,now);
}
assert.equal(sql.prepare('SELECT status FROM releases WHERE id=?').get('789').status,'ignored');
assert.match(sql.prepare("SELECT message FROM logs WHERE message LIKE 'Automatic generation failed%'").get().message,
  /after 3 attempts: 789/);
assert.equal(await reserveAutomatic(db,now),null);
await resetAutomatic(db,'789');
assert.equal(sql.prepare('SELECT status FROM releases WHERE id=?').get('789').status,'new');
assert.equal(sql.prepare('SELECT * FROM cax_auto_generation WHERE id=?').get('789'),undefined);
assert.equal((await reserveAutomatic(db,now)).id,'789');

// Configured IST time, limit and missed-batch recovery.
assert.equal(generationTime('9:30'),'09:30');
assert.throws(()=>generationTime('25:00'));
assert.throws(()=>generationTime('17:60'));
const nine=Date.parse('2026-12-12T09:30:00+05:30');
assert.deepEqual(generationBatch(nine,nine+60_000,'09:30'),{runAt:nine,cutoff:nine+14*60_000});
assert.equal(generationBatch(nine,nine-1,'09:30'),null);
assert.equal(generationBatch(nine,nine+14*60_000,'09:30'),null);
assert.deepEqual(missedGenerationBatch(nine+15*60_000,nine+15*60_000,'09:30'),
  {runAt:nine,cutoff:resetAt,missed:true});
assert.equal(missedGenerationBatch(nine,nine-1,'09:30'),null);
const nextDay=Date.parse('2026-12-13T08:00:00+05:30');
assert.equal(missedGenerationBatch(nextDay,nextDay,'09:30'),null);
assert.equal(
  (await generationStatus(db,{engine:'true',daily_generation_limit:'10',daily_generation_time:'09:30'},nextDay)).status,
  'Waiting for the 09:30 IST batch');
assert.equal(
  (await generationStatus(db,{engine:'true',daily_generation_limit:'10',daily_generation_time:'09:30'},Date.parse('2026-12-12T08:00:00+05:30'))).runAt,
  nine);

// Any HH:MM setting works on the 15-minute cron grid: the first tick at or
// after the configured time opens the batch.
const seven=Date.parse('2026-12-12T17:07:00+05:30');
assert.deepEqual(
  generationBatch(Date.parse('2026-12-12T17:15:00+05:30'),Date.parse('2026-12-12T17:15:30+05:30'),'17:07'),
  {runAt:seven,cutoff:seven+14*60_000});
assert.equal(
  generationBatch(Date.parse('2026-12-12T17:00:00+05:30'),Date.parse('2026-12-12T17:00:30+05:30'),'17:07'),
  null);

// The configured limit caps a batch even when more releases are eligible.
const limited=openDatabase();
limited.sql.exec("UPDATE settings SET value='true' WHERE key='engine'");
limited.sql.exec("UPDATE settings SET value='2' WHERE key='daily_generation_limit'");
for(const id of ['11','12','13','14','15']){
  limited.sql.prepare('INSERT INTO releases(id,url,title) VALUES(?,?,?)').run(id,'source','Release '+id);
  limited.sql.prepare('INSERT INTO cax_release_dates(id,published_at) VALUES(?,?)').run(id,now-Number(id));
}
let generated=0;
for(let reservation=await reserveAutomatic(limited.db,now);reservation;reservation=await reserveAutomatic(limited.db,now)){
  assert.equal(await finishAutomatic(limited.db,reservation,article(reservation.id),now),true);
  generated+=1;
}
assert.equal(generated,2);
assert.equal(limited.sql.prepare("SELECT COUNT(*) AS total FROM cax_auto_generation WHERE generated=1").get().total,2);
assert.equal(limited.sql.prepare("SELECT COUNT(*) AS total FROM releases WHERE status='new'").get().total,3);
assert.equal(await hasEligible(limited.db,now),true);
assert.equal(await batchCompleted(limited.db,day.day),false);
await markBatchCompleted(limited.db,day.day);
assert.equal(await batchCompleted(limited.db,day.day),true);

assert.deepEqual(parseModelJSON('```json\n{"relevant":true}\n```'),{relevant:true});
assert.throws(()=>parseModelJSON('not json'),/Unexpected token|JSON/);
assert.throws(()=>parseModelJSON('x'.repeat(1_500_001)),/too large/);

// The Worker scheduled handler itself must respect the saved time and limit,
// and a second invocation on the same IST day must not duplicate articles.
const batchListing=Array.from({length:5},(_,index)=>`<li><a href="/PressReleasePage.aspx?PRID=${201+index}">Release ${201+index}</a><span>Posted on: 12 DEC 2026</span></li>`).join('');
const schedulerListing=`<html><body><ul>${batchListing}</ul></body></html>`;
let activeListing=schedulerListing;
const schedulerArticle={
  title:'Scheduled Fixture',description:'Fixture description',category:'Policy',
  body:'## Why in News\n\nFixture text.\n\n## Key Highlights\n\n- First point\n\n## Important Exam Facts\n\n- Second point',
  mcqs:[1,2,3].map(index=>({question:'Question '+index,options:['A','B','C','D'],answer:'A',explanation:'Because A is correct'})),
  relevant:true
};
const schedulerDb=openDatabase();
schedulerDb.sql.exec("UPDATE settings SET value='true' WHERE key='engine'");
schedulerDb.sql.exec("UPDATE settings SET value='2' WHERE key='daily_generation_limit'");
schedulerDb.sql.exec("UPDATE settings SET value='09:30' WHERE key='daily_generation_time'");
let clock=Date.parse('2026-12-12T09:31:00+05:30');
let geminiCalls=0,brokenCalls=0;
const originalNow=Date.now;
const originalSchedulerFetch=globalThis.fetch;
try{
  Date.now=()=>clock;
  globalThis.fetch=async (input,init={})=>{
    const url=String(input);
    if(url.includes('AllRelease.aspx'))return new Response(activeListing,{status:200});
    if(url.includes('generativelanguage.googleapis.com')){
      geminiCalls+=1;
      const prompt=JSON.parse(init.body).contents[0].parts[0].text;
      if(prompt.includes('Broken Release')){
        brokenCalls+=1;
        return Response.json({candidates:[{content:{parts:[{text:'{"title": broken'}]}}]});
      }
      return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(schedulerArticle)}]}}]});
    }
    if(url.includes('PressReleasePage.aspx'))return new Response(detail(),{status:200});
    return new Response('not found',{status:404});
  };
  const runScheduled=async (targetDb,scheduledTime)=>{
    const ctx={promise:null,waitUntil(promise){this.promise=promise;}};
    await currentAffairs.scheduled(
      {cron:'*/15 * * * *',scheduledTime},
      {DB:targetDb.db,GEMINI_API_KEY:'fixture-key'},
      ctx
    );
    await ctx.promise;
  };
  await runScheduled(schedulerDb,Date.parse('2026-12-12T09:30:00+05:30'));
  assert.equal(schedulerDb.sql.prepare('SELECT COUNT(*) AS total FROM articles').get().total,2);
  assert.equal(schedulerDb.sql.prepare("SELECT COUNT(*) AS total FROM cax_auto_generation WHERE generated=1").get().total,2);
  assert.equal(await batchCompleted(schedulerDb.db,day.day),true);

  // Later the same day the completed batch is not re-run and no duplicate is made.
  clock=Date.parse('2026-12-12T10:00:00+05:30');
  await runScheduled(schedulerDb,Date.parse('2026-12-12T10:00:00+05:30'));
  assert.equal(schedulerDb.sql.prepare('SELECT COUNT(*) AS total FROM articles').get().total,2);

  // A missed batch is recovered by a later same-day tick.
  const recovered=openDatabase();
  recovered.sql.exec("UPDATE settings SET value='true' WHERE key='engine'");
  recovered.sql.exec("UPDATE settings SET value='1' WHERE key='daily_generation_limit'");
  recovered.sql.exec("UPDATE settings SET value='09:30' WHERE key='daily_generation_time'");
  recovered.sql.prepare('INSERT INTO releases(id,url,title) VALUES(?,?,?)').run('301','source','Recovered Release');
  recovered.sql.prepare('INSERT INTO cax_release_dates(id,published_at) VALUES(?,?)').run('301',Date.parse('2026-12-12T09:00:00+05:30'));
  activeListing='<html><body><ul><li><a href="/PressReleasePage.aspx?PRID=301">Recovered Release</a><span>Posted on: 12 DEC 2026</span></li></ul></body></html>';
  clock=Date.parse('2026-12-12T11:00:00+05:30');
  await runScheduled(recovered,clock);
  assert.equal(recovered.sql.prepare('SELECT COUNT(*) AS total FROM articles').get().total,1);
  assert.equal(await batchCompleted(recovered.db,day.day),true);

  // A release published after an incomplete batch is not orphaned: the next
  // tick keeps the remaining quota and generates it.
  const late=openDatabase();
  late.sql.exec("UPDATE settings SET value='true' WHERE key='engine'");
  late.sql.exec("UPDATE settings SET value='2' WHERE key='daily_generation_limit'");
  late.sql.exec("UPDATE settings SET value='09:30' WHERE key='daily_generation_time'");
  activeListing='<html><body><ul><li><a href="/PressReleasePage.aspx?PRID=501">Late Release One</a><span>Posted on: 12 DEC 2026</span></li></ul></body></html>';
  clock=Date.parse('2026-12-12T09:31:00+05:30');
  await runScheduled(late,Date.parse('2026-12-12T09:30:00+05:30'));
  assert.equal(late.sql.prepare('SELECT COUNT(*) AS total FROM articles').get().total,1);
  assert.equal(await batchCompleted(late.db,day.day),false);
  activeListing='<html><body><ul>'
    +'<li><a href="/PressReleasePage.aspx?PRID=501">Late Release One</a><span>Posted on: 12 DEC 2026</span></li>'
    +'<li><a href="/PressReleasePage.aspx?PRID=502">Late Release Two</a><span>Posted on: 12 DEC 2026</span></li>'
    +'</ul></body></html>';
  clock=Date.parse('2026-12-12T10:00:00+05:30');
  await runScheduled(late,Date.parse('2026-12-12T10:00:00+05:30'));
  assert.equal(late.sql.prepare('SELECT COUNT(*) AS total FROM articles').get().total,2);
  assert.equal(await batchCompleted(late.db,day.day),true);

  // Malformed AI output is retried a bounded number of times, becomes a
  // permanent failure for that release, and does not block later releases.
  const broken=openDatabase();
  broken.sql.exec("UPDATE settings SET value='true' WHERE key='engine'");
  broken.sql.exec("UPDATE settings SET value='2' WHERE key='daily_generation_limit'");
  broken.sql.exec("UPDATE settings SET value='09:30' WHERE key='daily_generation_time'");
  activeListing='<html><body><ul>'
    +'<li><a href="/PressReleasePage.aspx?PRID=601">Broken Release</a><span>Posted on: 12 DEC 2026</span></li>'
    +'<li><a href="/PressReleasePage.aspx?PRID=602">Good Release</a><span>Posted on: 12 DEC 2026</span></li>'
    +'</ul></body></html>';
  clock=Date.parse('2026-12-12T09:31:00+05:30');
  const brokenBefore=brokenCalls;
  await runScheduled(broken,Date.parse('2026-12-12T09:30:00+05:30'));
  assert.equal(brokenCalls-brokenBefore,6);
  assert.equal(broken.sql.prepare('SELECT status FROM releases WHERE id=?').get('601').status,'ignored');
  assert.equal(broken.sql.prepare('SELECT attempts FROM cax_auto_generation WHERE id=?').get('601').attempts,3);
  assert.match(broken.sql.prepare("SELECT message FROM logs WHERE message LIKE 'Automatic generation failed%'").get().message,
    /after 3 attempts: 601/);
  assert.equal(broken.sql.prepare('SELECT status FROM releases WHERE id=?').get('602').status,'generated');
  assert.equal(broken.sql.prepare('SELECT COUNT(*) AS total FROM articles').get().total,1);
  const callsAfter=geminiCalls;
  clock=Date.parse('2026-12-12T10:00:00+05:30');
  await runScheduled(broken,Date.parse('2026-12-12T10:00:00+05:30'));
  assert.equal(geminiCalls,callsAfter);
  assert.equal(broken.sql.prepare('SELECT COUNT(*) AS total FROM articles').get().total,1);
}finally{
  Date.now=originalNow;
  globalThis.fetch=originalSchedulerFetch;
}

console.log('Discovery PRID dedupe, eligible generation, bounded retry, duplicate prevention and configured batch schedule passed');
