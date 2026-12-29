import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {deleteUnpublishedRelease,discoveredCutoff,expireCurrentAffairs,expireDiscoveredReleases,retentionCutoff} from './retention.js';
import {publicArticles} from './public.js';

const now=Date.parse('2026-12-08T23:59:59+05:30');
assert.equal(retentionCutoff(now),Date.parse('2026-06-08T00:00:00+05:30'));
assert.equal(retentionCutoff(Date.parse('2026-08-31T14:30:00+05:30')),Date.parse('2026-02-28T00:00:00+05:30'));
assert.equal(retentionCutoff(now+1000),Date.parse('2026-06-09T00:00:00+05:30'));
const sql=new DatabaseSync(':memory:');
for(const file of ['schema.sql','migration-v5.sql','migration-daily-generation.sql','migration-retention.sql','migration-canonical-v6.sql'])
  sql.exec(readFileSync(new URL(file,import.meta.url),'utf8').replace(/^\uFEFF/,''));
const db={
  prepare(query){
    return {bind(...args){
      return {
        first:()=>sql.prepare(query).get(...args),
        all:()=>({results:sql.prepare(query).all(...args)}),
        run:()=>({meta:sql.prepare(query).run(...args)})
      };
    },first:()=>sql.prepare(query).get()};
  },
  async batch(statements){
    sql.exec('BEGIN');
    try{const results=statements.map(statement=>statement.run());sql.exec('COMMIT');return results;}
    catch(error){sql.exec('ROLLBACK');throw error;}
  }
};
const cutoff=retentionCutoff(now);
const insert=sql.prepare("INSERT INTO releases(id,title,url) VALUES(?,?,'source')");
for(const [id,time,state] of [['1',cutoff-1,'published'],['2',cutoff,'published'],['3',null,'published'],['4',cutoff+1,'draft']]){
  insert.run(id,'Release '+id);
  if(time!==null)sql.prepare('INSERT INTO cax_release_dates VALUES (?,?)').run(id,time);
  sql.prepare('INSERT INTO articles(id,slug,title,description,category,body,source,status) VALUES(?,?,?,?,?,?,?,?)')
    .run(id,'release-'+id,'Release '+id,'summary','policy','long body','source',state);
  sql.prepare("INSERT INTO versions(article_id,snapshot) VALUES (?,'{}')").run(id);
  sql.prepare("INSERT INTO release_images VALUES (?,'[]')").run(id);
}
assert.equal(await expireCurrentAffairs(db,now),1);
assert.equal(await expireCurrentAffairs(db,now),0);
assert.equal(sql.prepare('SELECT count(*) AS total FROM cax_expired_release_ids').get().total,1);
for(const [table,key] of [['articles','id'],['releases','id'],['release_images','id'],['versions','article_id']]){
  assert.equal(sql.prepare('SELECT * FROM '+table+' WHERE '+key+'=?').get('1'),undefined);
  assert.ok(sql.prepare('SELECT * FROM '+table+' WHERE '+key+'=?').get('3'));
}
const endpoint=async query=>publicArticles(new URL('https://fixture.invalid/public?'+query),db);
assert.equal((await endpoint('slug=release-1')).status,404);
assert.equal((await endpoint('slug=release-4')).status,404);
assert.equal((await endpoint('slug=release-2')).status,200);
const listing=await (await endpoint('view=listing')).json();
assert.deepEqual(listing.map(row=>row.id),['2','3']);
assert.ok(listing.every(row=>row.body===undefined));
assert.equal((await (await endpoint('ids=1,2,3')).json()).length,2);
assert.equal(await expireCurrentAffairs(db,now+1000),2);
assert.ok(sql.prepare('SELECT id FROM releases WHERE id=?').get('3'));
await assert.rejects(()=>deleteUnpublishedRelease(db,'3',now),/published/);
insert.run('9','Unpublished draft');
sql.prepare("INSERT INTO articles(id,slug,title,description,category,body,source,status,published) VALUES('9','u-9','Unpublished','desc','policy','body','source','draft','2026-12-01T00:00:00Z')").run();
assert.equal(await deleteUnpublishedRelease(db,'9',now),true);
insert.run('5','Draft');
sql.prepare("INSERT INTO articles(id,slug,title,description,category,body,source) VALUES('5','draft-5','Draft','desc','policy','body','source')").run();
sql.prepare("INSERT INTO versions(article_id,snapshot) VALUES ('5','{}')").run();
assert.equal(await deleteUnpublishedRelease(db,'5',now),true);
assert.equal(await deleteUnpublishedRelease(db,'5',now),true);
assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM versions WHERE article_id='5'").get().n,0);
insert.run('6','Unknown asset ownership');
sql.prepare("INSERT INTO release_images VALUES ('6',?)").run('["https://res.cloudinary.com/cloud/image/upload/example.jpg"]');
await assert.rejects(()=>deleteUnpublishedRelease(db,'6',now),/Review attached media/);
const rolling=discoveredCutoff(now);
for(const [id,date,created] of [['10',rolling-1,now],['11',rolling,now],['12',null,rolling-3000],
  ['13',rolling-1,now],['14',rolling-1,now]]){
  insert.run(id,'Discovered '+id);
  sql.prepare('UPDATE releases SET created=? WHERE id=?').run(new Date(created).toISOString(),id);
  if(date!==null)sql.prepare('INSERT INTO cax_release_dates VALUES (?,?)').run(id,date);
}
sql.exec("INSERT INTO articles(id,slug,title,description,category,body,source,status) VALUES('13','protected','Editorial draft','desc','policy','body','source','draft')");
sql.prepare("INSERT INTO cax_auto_generation(id,day,token,lease_until) VALUES (?,'2026-12-08','fixture',?)").run('14',now+3000);
assert.equal(await expireDiscoveredReleases(db,now),2);
assert.deepEqual(sql.prepare("SELECT id FROM releases WHERE id IN ('10','11','12','13','14') ORDER BY id").all().map(row=>row.id),['11','13','14']);
assert.equal(await expireDiscoveredReleases(db,now),0);
assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM cax_expired_release_ids WHERE id IN ('10','12')").get().n,2);
console.log('Current Affairs retention, six-month calendar cutoff, publication reads, and unknown-date safety passed');
