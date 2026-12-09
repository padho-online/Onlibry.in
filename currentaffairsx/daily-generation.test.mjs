import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {dailyLimit,finishAutomatic,generationBatch,generationStatus,istWindow,pibPublicationTime,releaseAutomatic,reserveAutomatic} from './daily-generation.js';

const sql=new DatabaseSync(':memory:');
for(const file of ['schema.sql','migration-daily-generation.sql'])
  sql.exec(readFileSync(new URL(file,import.meta.url),'utf8'));
const db={
  prepare(query){
    return {bind(...args){
      return {first:()=>sql.prepare(query).get(...args),run:()=>({meta:sql.prepare(query).run(...args)})};
    }};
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
const now=Date.parse('2026-12-08T22:30:00+05:30');
const {start,resetAt}=istWindow(now);
const batchTime=Date.parse('2026-12-08T17:00:00+05:30');
assert.deepEqual(generationBatch(batchTime,batchTime+60_000),{runAt:batchTime,cutoff:batchTime+14*60_000});
assert.equal(generationBatch(batchTime,batchTime-1),null);
assert.equal(generationBatch(batchTime,batchTime+14*60_000),null);
assert.equal(generationBatch(batchTime+15*60_000,batchTime+15*60_000),null);
assert.equal(generationBatch(batchTime-15*60_000,batchTime-15*60_000),null);
assert.equal(resetAt,Date.parse('2026-12-09T00:00:00+05:30'));
assert.equal(pibPublicationTime('<div id="PrDateTime">Posted On: 08 DEC 2026 2:38PM by PIB Delhi</div>'),
  Date.parse('2026-12-08T14:38:00+05:30'));
assert.equal(pibPublicationTime('Posted On: 08 DEC 2026'),null);
for(const limit of [0,5,10,15,20])assert.equal(dailyLimit(String(limit)),limit);
for(const limit of [-1,1.5,'',null,true,'10000000000000000'])assert.throws(()=>dailyLimit(limit));
sql.exec("UPDATE settings SET value='true' WHERE key='engine'");
const limit=value=>sql.prepare("UPDATE settings SET value=? WHERE key='daily_generation_limit'").run(String(value));
function seed(id,published){
  sql.prepare('INSERT INTO releases(id,url,title) VALUES(?,?,?)').run(id,'url','title');
  if(published!==null)sql.prepare('INSERT INTO cax_release_dates(id,published_at) VALUES(?,?)').run(id,published);
}
seed('old-discovered-today',start-1);
seed('unknown',null);
seed('future',resetAt+1);
seed('oldest',now-2000);
seed('beta',now-1000);
seed('alpha',now-1000);
limit(0);
assert.equal(await reserveAutomatic(db,now),null);
limit(2);
const [first,second,overflow]=await Promise.all([reserveAutomatic(db,now),reserveAutomatic(db,now),reserveAutomatic(db,now)]);
assert.equal(first.id,'alpha');
assert.equal(second.id,'beta');
assert.equal(overflow,null);
const article=id=>['slug-'+id,'title','description','category','body','[]','https://www.pib.gov.in'];
assert.equal(await finishAutomatic(db,first,article(first.id),now),true);
assert.equal(await finishAutomatic(db,first,article(first.id),now),false);
assert.equal(sql.prepare('SELECT status FROM articles WHERE id=?').get('alpha').status,'draft');
assert.equal(sql.prepare('SELECT status FROM releases WHERE id=?').get('alpha').status,'generated');
await releaseAutomatic(db,second);
const retry=await reserveAutomatic(db,now);
assert.equal(retry.id,'beta');
limit(1);
assert.equal(await finishAutomatic(db,retry,article(retry.id),now),false);
await releaseAutomatic(db,retry);
assert.equal(await reserveAutomatic(db,now),null);
limit(5);
const third=await reserveAutomatic(db,now);
assert.equal(third.id,'beta');
await releaseAutomatic(db,third);
const next=await reserveAutomatic(db,now);
assert.equal(next.id,'oldest');
assert.equal(await finishAutomatic(db,next,article(next.id),now),true);
assert.equal(await reserveAutomatic(db,now),null);
assert.equal((await generationStatus(db,{engine:'true',daily_generation_limit:'5'},now)).generated,2);
assert.equal(await reserveAutomatic(db,resetAt),null);
assert.equal((await reserveAutomatic(db,resetAt+2)).id,'future');
console.log('D1 automatic generation quota, release ordering, retry and midnight safety passed');
