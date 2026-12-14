import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { settings, rank, DAY, deduplicateRecommendations } from './rank.js';
import { algorithmAction, rebuildTrends } from './worker.js';

const now=Date.now();
const items=[
  {type:'file',id:'a',category:'Math',tags:['Algebra'],created:now-DAY},
  {type:'file',id:'b',category:'Math',tags:['Algebra'],created:now-DAY},
  {type:'file',id:'c',category:'English',tags:[],created:now-DAY}
];
test('ranking deduplicates candidates and activity, applies diversity, feedback, and decay',()=>{
  const config=settings({diversity:1});
  const event={...items[0],event:'file_saved',at:now};
  const cold=rank(items,[],new Map(),config,{now});
  const personal=rank([...items,items[0]],[event,event],new Map(),config,{now});
  assert.deepEqual(personal.map(item=>item.id),['b','c','a']);
  assert.deepEqual(personal,rank(items,[event],new Map(),config,{now}));
  assert.ok(personal[0].score>rank(items,[{...event,at:now-70*DAY}],new Map(),config,{now})[0].score);
  assert.ok(personal[0].score>cold[0].score);
  assert.ok(!rank(items,[event],new Map(),config,{now,hidden:new Set(['file:b'])}).some(item=>item.id==='b'));
  assert.equal(settings({limit:0,weights:{interest:500}}).weights.interest,35);
});

test('deduplicateRecommendations filters duplicate canonical IDs, sources, and same-category title matches while keeping cross-category files',()=>{
  const candidates=[
    {type:'file',id:'f1',originalId:'canon-1',name:'Calculus Notes.pdf',category:'Mathematics'},
    {type:'file',id:'f2',originalId:'canon-1',name:'Calculus Notes Alternate.pdf',category:'Mathematics'},
    {type:'file',id:'f3',cloudflareKey:'cf-unique-key',name:'Organic Chemistry.pdf',category:'Chemistry'},
    {type:'file',id:'f4',cloudflareKey:'cf-unique-key',name:'Organic Chemistry Copy.pdf',category:'Chemistry'},
    {type:'file',id:'f5',name:'Physics Mechanics Volume 1.pdf',category:'Physics'},
    {type:'file',id:'f6',name:'physics mechanics volume 1',category:'Physics'},
    // Genuinely different same-title file in another category/course must be kept!
    {type:'file',id:'f7',name:'Physics Mechanics Volume 1.pdf',category:'Engineering'},
    {type:'quiz',id:'q1',name:'Physics Mechanics Volume 1',category:'Physics'}
  ];
  const deduplicated = deduplicateRecommendations(candidates);
  const ids = deduplicated.map(c=>c.id);
  assert.ok(ids.includes('f1'));
  assert.ok(!ids.includes('f2'), 'f2 must be excluded because it shares originalId with f1');
  assert.ok(ids.includes('f3'));
  assert.ok(!ids.includes('f4'), 'f4 must be excluded because it shares cloudflareKey with f3');
  assert.ok(ids.includes('f5'));
  assert.ok(!ids.includes('f6'), 'f6 must be excluded due to normalized title match in same category');
  assert.ok(ids.includes('f7'), 'f7 must be preserved because it belongs to a genuinely different category');
  assert.ok(ids.includes('q1'), 'q1 must be preserved because it is a different resource type (quiz vs file)');
});

function fixture(books=false) {
  const db=new DatabaseSync(':memory:');
  if (books) {
    for (const file of readdirSync('subscriptionx/migrations').filter(name=>/^\d{4}_.+\.sql$/.test(name)).sort()) {
      db.exec(readFileSync('subscriptionx/migrations/'+file,'utf8'));
    }
  } else {
    db.exec(readFileSync('subscriptionx/migrations/0001_subscriptionx_init.sql','utf8'));
    db.exec(readFileSync('subscriptionx/migrations/0002_subscriptionx_hardening.sql','utf8'));
    db.exec(readFileSync('subscriptionx/migrations/0003_loggerx_identity_savedfiles.sql','utf8'));
    db.exec(readFileSync('subscriptionx/migrations/0011_algorithmx.sql','utf8'));
    db.exec(readFileSync('subscriptionx/migrations/0012_algorithmx_interest.sql','utf8'));
  }
  const adapter={
    prepare(sql){return {bind(...args){return {
      run:()=>db.prepare(sql).run(...args),first:()=>db.prepare(sql).get(...args),
      all:()=>({results:db.prepare(sql).all(...args)})
    };}};},
    async batch(commands){
      db.exec('BEGIN');
      try{for(const cmd of commands) await cmd.run();db.exec('COMMIT');}
      catch(e){db.exec('ROLLBACK');throw e;}
    }
  };
  const files=[
    {id:'a',name:'Visible free',show_on_website:1,is_premium:0,tags:'Math'},
    {id:'b',name:'Visible premium',show_on_website:1,is_premium:1,price:29},
    {id:'c',name:'Hidden',show_on_website:0,is_premium:0},
    {id:'d',name:'Deleted',show_on_website:1,is_premium:0,status:'deleted'}
  ];
  const env={SUBSCRIPTION_GATEWAY_SECRET:'fixture',CATALOG_SERVICE:{fetch:async()=>Response.json({files})}};
  const invoke=(action,opts={})=>algorithmAction({db:adapter,env,action,method:'GET',body:{},
    query:new URLSearchParams('scope=files'),json:(body,status=200)=>({body,status}),...opts});
  return {db,adapter,invoke};
}

test('private checkpoints, admin authorization, disable fallback, and public eligibility',async()=>{
  const {invoke}=fixture();
  assert.equal((await invoke('admin_algorithm_settings')).status,403);
  assert.equal((await invoke('algorithm_discover')).body.enabled,false);
  await invoke('admin_algorithm_settings',{adminId:'owner',method:'POST',body:{enabled:true}});
  const newUser=await invoke('algorithm_discover');
  assert.deepEqual(newUser.body.recommended.map(x=>x.id),['a','b']);
  const checkpoint={action:'algorithm_progress',method:'POST',body:{id:'a',page:2,total:5}};
  assert.equal((await invoke('algorithm_progress',checkpoint)).status,401);
  assert.equal((await invoke('algorithm_progress',{...checkpoint,userId:'u1'})).status,200);
  assert.equal((await invoke('algorithm_discover',{userId:'u1'})).body.reading[0].page,2);
  assert.deepEqual((await invoke('algorithm_discover',{userId:'u2'})).body.reading,[]);
  await invoke('algorithm_feedback',{userId:'u1',method:'POST',body:{type:'file',id:'a'}});
  assert.deepEqual((await invoke('algorithm_discover',{userId:'u1'})).body.recommended.map(x=>x.id),['b']);
  await invoke('algorithm_preferences',{userId:'u1',method:'POST',body:{reset:true}});
  assert.equal((await invoke('algorithm_discover',{userId:'u1'})).body.recommended.length,2);
});

test('home discovery includes published books and account-owned unfinished book checkpoints',async()=>{
  const {db,invoke}=fixture(true);
  db.exec(`INSERT INTO books_catalog (id,slug,title,draft,updated_by,status,published_version,reading_access,sale_price_paise)
      VALUES ('published','physics-book','Physics','{}','fixture','published',1,'restricted',4200),
      ('draft','hidden-book','Hidden','{}','fixture','draft',NULL,'free',0),
      ('finished','finished-book','Finished','{}','fixture','published',1,'free',0);
    INSERT INTO books_versions (book_id,version,title,description,category,content,published_by)
      VALUES ('published',1,'Physics notes','','Science','{"units":[{"id":"motion","topics":[{"id":"speed"},{"id":"laws"}]}]}','fixture'),
      ('finished',1,'Finished notes','','Science','{"units":[{"id":"chapter","topics":[{"id":"end"}]}]}','fixture');
    INSERT INTO books_account_progress (uid,book_id,state) VALUES
      ('reader','published','{"last":{"unitId":"old-chapter","topicId":"speed"},"reading":{"speed":70}}'),
      ('reader','finished','{"last":{"unitId":"chapter","topicId":"end"},"completed":{"end":true}}'),
      ('reader','draft','{"last":{"unitId":"chapter","topicId":"draft"}}'),
      ('different-reader','published','{"last":{"unitId":"chapter","topicId":"removed"},"reading":{"laws":50}}');
    INSERT INTO ax_reading (uid,content_id,page,total,updated_at) VALUES ('reader','a',2,10,100);`);
  await invoke('admin_algorithm_settings',{adminId:'owner',method:'POST',body:{enabled:true}});
  const originalFetch=globalThis.fetch;
  const emptyCatalog=async()=>Response.json({files:[]});
  globalThis.fetch=emptyCatalog;
  try {
    const discover=(uid,scope='home')=>invoke('algorithm_discover',{
      env:{BOOKS_ENGINE_ENABLED:'true',SUBSCRIPTION_GATEWAY_SECRET:'fixture',CATALOG_API_URL:'https://book-fixture.invalid',
        CATALOG_SERVICE:{fetch:async()=>Response.json({files:[{id:'a',name:'Visible PDF',show_on_website:1,is_premium:0}]})}},
      userId:uid,examCatalogItems:async()=>[],query:new URLSearchParams({scope})
    });
    const {body,status}=await discover('reader');
    assert.equal(status,200);
    const book=body.recommended.find(item=>item.id==='physics-book');
    assert.equal(book.path,'/books/physics-book');
    assert.equal(book.pricePaise,4200);
    assert.equal(body.recommended.some(item=>item.id==='hidden-book'),false);
    assert.deepEqual(body.reading[0],{
      type:'book',id:'physics-book',name:'Physics notes',path:'/books/physics-book/read/motion/speed',progressPercent:35
    });
    assert.equal(body.reading[1].id,'a');
    assert.deepEqual((await discover()).body.reading,[]);
    assert.deepEqual((await discover('other-account')).body.reading,[]);
    assert.equal((await discover('different-reader')).body.reading[0].path,'/books/physics-book/read');
    assert.deepEqual((await discover('reader','files')).body.reading.map(item=>item.id),['a']);
    await invoke('admin_algorithm_settings',{adminId:'owner',method:'POST',body:{enabled:true,reading:false}});
    assert.deepEqual((await discover('reader')).body.reading,[]);
  } finally {
    globalThis.fetch=originalFetch;
  }
});

test('trend aggregation caps repeated events per account and excludes guests and short reads',async()=>{
  const {db,adapter}=fixture();
  const put=db.prepare(`INSERT INTO sub_activity_events
    (id,event_type,user_id,resource_type,resource_id,module,timestamp,metadata) VALUES (?,?,?,?,?,?,?,?)`);
  let i=0;
  const read=(uid,id,seconds,at=now)=>put.run(String(++i),'file_read',uid,'file',id,'files',at,JSON.stringify({time_spent:seconds}));
  for(let n=0;n<20;n++) read('u1','a',40);
  read('u2','a',40);read(null,'a',50);read('u3','a',3);
  await rebuildTrends(adapter,now);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ax_trending').get().n,0);
  read('u3','a',40,now-2*DAY);
  await rebuildTrends(adapter,now);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ax_trending').get().n,0);
  await rebuildTrends(adapter,now+60*60000);
  assert.deepEqual(db.prepare('SELECT window_days FROM ax_trending ORDER BY window_days').all().map(x=>x.window_days),[7,30]);
  assert.equal(db.prepare('SELECT MAX(actors) n FROM ax_trending').get().n,3);
});

test('LoggerX projects owned activity once, caps repeats, and honors opt-out and reset',async()=>{
  const {db,invoke}=fixture();
  await invoke('admin_algorithm_settings',{adminId:'owner',method:'POST',body:{enabled:true}});
  const record=db.prepare(`INSERT INTO sub_activity_events
    (id,event_type,user_id,resource_type,resource_id,module,source,timestamp,metadata)
    VALUES (?,?,?,?,?,'algorithmx',?,?,?)`);
  const count=()=>db.prepare('SELECT COUNT(*) n FROM ax_interest_signals').get().n;
  let seq=0;
  const emit=(owner,event,source='web',extra={})=>record.run(String(++seq),event,owner,'file','a',source,Date.now()+100,JSON.stringify(extra));
  emit(null,'file_saved');
  emit('reader','file_purchased');
  emit('reader','file_read','web',{time_spent:1});
  assert.equal(count(),0);
  emit('reader','file_saved');
  emit('reader','file_saved');
  emit('reader','file_purchased','server');
  assert.equal(count(),2);
  await invoke('algorithm_preferences',{method:'POST',userId:'reader',body:{enabled:false}});
  emit('reader','file_view');
  assert.equal(count(),0);
  await invoke('algorithm_preferences',{method:'POST',userId:'reader',body:{enabled:true}});
  emit('reader','file_view');
  assert.equal(count(),1);
  await invoke('algorithm_preferences',{method:'POST',userId:'reader',body:{reset:true}});
  assert.equal(count(),0);
});

test('guest signals influence recommendations without creating an account profile',async()=>{
  const {db,invoke}=fixture();
  await invoke('admin_algorithm_settings',{adminId:'owner',method:'POST',body:{enabled:true}});
  const result=await invoke('algorithm_guest_discover',{method:'POST',body:{signals:[
    {type:'category',id:'Math',event:'category_explored',at:Date.now()-100}
  ]}});
  assert.equal(result.status,200);
  assert.equal(result.body.personalized,true);
  assert.equal(result.body.recommended[0].reason,'Based on your interests');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ax_interest_signals').get().n,0);
});
