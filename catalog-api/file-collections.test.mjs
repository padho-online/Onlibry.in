import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileCollections } from './file-collections.js';

const sqlite = new DatabaseSync(':memory:');
sqlite.exec(`CREATE TABLE files (
  id TEXT PRIMARY KEY,name TEXT,tags TEXT,category TEXT,status TEXT,price INTEGER,
  is_premium INTEGER,show_on_website INTEGER,created_at TEXT,actual_file_link TEXT
);
CREATE TABLE file_folder_membership(file_id TEXT,folder_id TEXT,PRIMARY KEY(file_id,folder_id));
INSERT INTO files VALUES
  ('a','Paper','CPGET,Maths','', 'active',29,0,1,'2025-01-01','protected'),
  ('b','Notes','CPGET,M.Sc.','', 'active',29,1,1,'2025-01-02','protected'),
  ('c','Hidden','CPGET,Mathematics','', 'active',17,1,0,'2025-01-03','protected'),
  ('d','Other','Management','', 'active',0,1,1,'2025-01-04','protected'),
  ('e','Retired','CPGET','', 'deleted',5,1,1,'2025-01-05','protected');
INSERT INTO file_folder_membership VALUES('b','test-folder');`);
const migration = readFileSync(new URL('./migration-file-collections.sql', import.meta.url),'utf8');
sqlite.exec(migration);
sqlite.exec(migration);
const db = {
  prepare(sql) {
    return { bind(...args) {
      const statement = sqlite.prepare(sql);
      return {
        all: () => ({ results: statement.all(...args) }),
        first: () => statement.get(...args),
        run: () => /^WITH |^SELECT /i.test(sql.trim()) ? { results:statement.all(...args) } : { meta: statement.run(...args) }
      };
    } };
  },
  batch(statements) {
    sqlite.exec('BEGIN');
    try {
      const results = statements.map(statement => statement.run());
      sqlite.exec('COMMIT');
      return results;
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
    }
  }
};

const adminPath = '/api/admin/collections';
const publicPath = '/api/collections';
async function request(path, { method = 'GET', body, admin = false, status = 200 } = {}) {
  const url = new URL(path,'https://site.example');
  const response = await fileCollections(new Request(url,{method,body: JSON.stringify(body)}),db,url,admin);
  const payload = await response.json();
  assert.equal(response.status,status,JSON.stringify(payload));
  return payload;
}
const save = body => request(adminPath,{method:'POST',body,admin:true});
const preview = body => request(adminPath+'/preview',{method:'POST',body,admin:true});

await request(adminPath,{status:401});
const draft = {
  name:'CPGET papers',slug:'cpget',category:'Competitive Exams',mode:'hybrid',
  include_tags:'CPGET, M.Sc.',include_ids:'a, a\t c\n d,missing',exclude_ids:'b',published:true
};
const check = await preview(draft);
assert.equal(check.duplicates,1);
assert.deepEqual(check.invalid,['missing']);
assert.deepEqual(check.hidden.map(file => file.id),['c']);
assert.equal(check.free,1);
assert.equal(check.paid,0);
assert.equal(check.total,2);
assert.equal(check.files[0].price,0);
assert.equal(check.files[1].access,'unavailable');
await request(adminPath,{ method:'POST',body:draft,admin:true,status:400 });
const valid = {...draft,include_ids:'a,c,d'};
const saved = await save(valid);
await request(adminPath,{method:'POST',body:valid,admin:true,status:409});
await request(adminPath,{method:'POST',body:{...valid,id:saved.id,revision:saved.revision,parent_id:saved.id},admin:true,status:409});
const child = await save({name:'Paper',slug:'paper',parent_id:saved.id,include_ids:'a'});
await request(adminPath,{method:'POST',body:{...valid,id:saved.id,revision:saved.revision,parent_id:child.id},admin:true,status:409});
assert.equal((await request(publicPath)).collections.length,1);
await request(publicPath+'/paper',{status:404});
assert.deepEqual((await request(publicPath+'/cpget')).files.map(file => file.id),['a','d']);
assert.deepEqual((await request(publicPath+'/cpget?access=free')).files.map(file => file.id),['a']);
assert.ok(!(await request(publicPath+'/cpget')).files.some(file => file.actual_file_link));
assert.equal((await request(publicPath+'?q=cpget')).collections.length,1);

const dynamic = await save({name:'Dynamic',slug:'dynamic',mode:'dynamic',match_mode:'any',
  include_tags:'Maths, MA',required_tags:'CPGET',published:true});
assert.deepEqual((await request(publicPath+'/dynamic')).files.map(file => file.id),['a']);
sqlite.exec("UPDATE files SET tags='CPGET,MA' WHERE id='b'; UPDATE files SET tags='Management' WHERE id='a'");
assert.deepEqual((await request(publicPath+'/dynamic')).files.map(file => file.id),['b']);
assert.deepEqual((await request(publicPath+'/dynamic?view=checkout')).files[0].folders,['test-folder']);
sqlite.exec("DELETE FROM files WHERE id='b'");
assert.equal((await request(publicPath+'/dynamic')).files.length,0);
const edit = await save({name:'Private',slug:'dynamic',mode:'manual',include_ids:'d',...dynamic});
await request(publicPath+'/dynamic',{status:404});
await request(adminPath+'/'+dynamic.id+'?revision='+edit.revision,{method:'DELETE',admin:true});
await request(adminPath+'/'+dynamic.id,{admin:true,status:404});
const bulk = [{name:'One',slug:'one',include_ids:'a',published:true},{name:'Two',slug:'two',include_ids:'bad',published:true}];
const bulkCall = (rows,commit=false) => request(adminPath+'/bulk',{method:'POST',body:{rows,commit},admin:true});
assert.ok((await bulkCall(bulk)).rows[1].error);
assert.equal((await bulkCall(bulk,true)).saved,0);
await request(publicPath+'/one',{status:404});
const validBulk = [bulk[0],{...bulk[1],include_ids:'d'}];
assert.equal((await bulkCall(validBulk)).rows[0].free,1);
assert.equal((await bulkCall(validBulk,true)).saved,2);
assert.equal((await request(publicPath+'?view=sitemap')).collections.length,3);
assert.deepEqual((await request(publicPath+'?view=categories')).categories.map(row => row.name),['Competitive Exams']);
assert.equal((await request(adminPath+'/category',{ method:'POST',admin:true,body:{from:'Competitive Exams',to:'Exam Preparation'} })).updated,1);
assert.equal((await request(publicPath+'/cpget')).collection.category,'Exam Preparation');

console.log('FileCollectionsX authorization, membership, pricing, exclusions, updates and visibility passed');
