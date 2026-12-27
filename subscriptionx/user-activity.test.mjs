import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { activityPage, deleteActivity } from './user-activity.js';
import { deleteLegacyActivity, legacyActivityPage } from '../examenginex/activity.js';

const sql = new DatabaseSync(':memory:');
sql.exec(`CREATE TABLE sub_activity_events (
  id TEXT PRIMARY KEY, event_type TEXT, user_id TEXT, user_name TEXT, resource_type TEXT,
  resource_id TEXT, resource_name TEXT, metadata TEXT, timestamp INTEGER, schema_version TEXT DEFAULT 'v1'
)`);
const insert = sql.prepare('INSERT INTO sub_activity_events (id,event_type,user_id,user_name,resource_type,resource_id,resource_name,metadata,timestamp) VALUES(?,?,?,?,?,?,?,?,?)');
const db = { prepare(text) {
  const statement = sql.prepare(text);
  const invoke = values => ({
    first: () => statement.get(...values),
    all: () => ({ results: statement.all(...values) }),
    run: () => ({ meta: statement.run(...values) })
  });
  return { ...invoke([]), bind: (...values) => invoke(values) };
} };

for (let index = 1; index <= 53; index++) {
  insert.run('evt_visit' + index, 'page_view', 'user-a', 'User A', null, null, null, '{"page_path":"/files"}', 10);
}
insert.run('evt_guest', 'search_query', null, null, 'search', 'mba', 'MBA', '{"result_count":3}', 30);
insert.run('evt_result', 'mock_result_verified', 'user-a', 'User A', 'mock', 'sample', null, '{"score":4,"max_marks":5}', 28);
insert.run('evt_read', 'file_read', 'user-b', 'User B', 'file', 'file', 'Sample notes', '{}', 27);
insert.run('evt_saved', 'file_saved', 'user-b', 'User B', 'file', 'file', null, '{}', 27);
insert.run('evt_purchase', 'file_purchased', 'user-b', 'User B', 'file', 'file', null, '{}', 27);

const first = await activityPage(db, {});
assert.equal(first.total, 56);
const next = await activityPage(db, { ...first.next, snapshot: first.snapshot });
assert.equal(next.items.length, 6);
assert.equal(new Set([...first.items, ...next.items].map(item => item.id)).size, 56);
assert.equal((await activityPage(db, { auth: 'guest', q: 'mba', from: '30', to: '30' })).items[0].value, 3);
assert.deepEqual((await activityPage(db, { kind: 'result' })).items[0].score, { score: 4, maxMarks: 5 });
assert.equal((await deleteActivity(db, { id: 'evt_purchase' })).deleted, 0);
assert.equal((await deleteActivity(db, { id: 'evt_saved' })).deleted, 0);
assert.equal(await deleteActivity(db, { filters: {}, snapshot: first.snapshot, confirm: 'DELETE' }), null);
assert.equal(await deleteActivity(db, { filters: {kind:'purchase'}, snapshot: first.snapshot, confirm: 'DELETE' }), null);
assert.equal((await deleteActivity(db, { id: 'evt_read' })).deleted, 1);
insert.run('evt_new', 'page_view', 'user-a', 'User A', null, null, null, '{}', 10);
assert.equal((await deleteActivity(db, { filters: {kind:'visit', uid:'user-a', to:'10'}, snapshot: first.snapshot, confirm: 'DELETE' })).deleted, 53);
assert.deepEqual((await activityPage(db, { kind: 'visit' })).items.map(item => item.id), ['evt_new']);
assert.equal(sql.prepare("SELECT COUNT(*) AS total FROM sub_activity_events WHERE event_type IN ('file_purchased','file_saved')").get().total, 2);
insert.run('evt_book', 'book_read', 'user-b', 'User B', 'book', 'physics', 'Physics', '{"time_spent":30}', 40);
const bookRead = (await activityPage(db, { kind: 'book_read' })).items[0];
assert.equal(bookRead.path, '/books/physics');
assert.equal(bookRead.value, 30);
sql.exec("CREATE TABLE user_activity(id INTEGER PRIMARY KEY,owner TEXT,kind TEXT,path TEXT,detail TEXT,value INTEGER,created_at INTEGER)");
const owner = 'firebase:' + 'a'.repeat(64);
const legacyInsert = sql.prepare("INSERT INTO user_activity VALUES(?,?,?,?,?,NULL,?)");
legacyInsert.run(1,owner,'visit','/files','Library',10);
legacyInsert.run(2,owner,'search','/files','MBA',20);
legacyInsert.run(3,owner,'save','/viewer/sample','Protected save log',25);
const legacy = await legacyActivityPage(db,{});
assert.equal(legacy.total,2);
assert.equal((await legacyActivityPage(db,{ owner,q:'MBA',from:20,to:20 })).items[0].id,2);
assert.equal((await deleteLegacyActivity(db,{ id:3 })).deleted,0);
assert.equal(await deleteLegacyActivity(db,{ filters:{},snapshot:legacy.snapshot,confirm:'DELETE' }),null);
legacyInsert.run(4,owner,'search','/files','Added after preview',20);
assert.equal((await deleteLegacyActivity(db,{ filters:{ kind:'search' },snapshot:legacy.snapshot,confirm:'DELETE' })).deleted,1);
assert.equal((await deleteLegacyActivity(db,{ id:1 })).deleted,1);
assert.deepEqual((await legacyActivityPage(db,{})).items.map(item=>item.id),[4]);
console.log('User activity filters, pagination, single delete, snapshot bulk delete and protected event types passed');
