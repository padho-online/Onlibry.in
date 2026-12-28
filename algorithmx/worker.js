import { accountBookRows } from '../booksenginex/account-progress.mjs';
import { bookPurchasePrice } from '../booksenginex/permissions.mjs';
import { DAY, defaults, settings, rank, keyOf } from './rank.js';

const events = {...defaults.activity, mock_complete:10, quiz_complete:6, file_purchase:12};
const inputEvents = Object.keys(events).filter(name=>name!=='not_interested');
const eventSql = inputEvents.map(name=>"'"+name+"'").join(',');
const catalogCache = new Map();
const guestKinds=new Set(['file','mock','quiz','blog','notice','current_affairs','category','collection','book']);
const guestEvents=new Set(inputEvents.filter(event=>!['file_purchased','file_purchase','mock_complete','quiz_complete'].includes(event)));
const all = async (db,sql,...args) => (await db.prepare(sql).bind(...args).all()).results;
const first = (db,sql,...args) => db.prepare(sql).bind(...args).first();
const statement = (db,sql,...args) => db.prepare(sql).bind(...args);
const readSettings = async db => settings(JSON.parse((await first(db,'SELECT value FROM ax_settings WHERE id=1'))?.value || '{}'));
const trim = (v,n) => typeof v==='string' ? v.trim().slice(0,n) : '';
const date = value => Number(value) > 0 ? Number(value) * (Number(value)<1e12 ? 1000 : 1) : Date.parse(value) || 0;
const idValid = id => typeof id==='string' && id.length>0 && id.length<=160 && !/[\x00-\x1f]/.test(id);
const lookups = [
  ['file','/api/files?page=1&limit=1000','files','/viewer/'],
  ['collection','/api/collections','collections','/files/collections/'],
  ['mock','/api/mock-tests','mockTests','/mock-test/'],
  ['quiz','/api/quizzes','quizzes','/quiz/'],
  ['blog','/api/posts?limit=50','posts','/blog/'],
  ['current_affairs','/api/render?engine=currentaffairsx&format=json&recent=50',null,'/current-affairs/article/'],
  ['notice','/api/notifications?page=1&limit=50','notifications','/notification/'],
  ['notice','/api/exam-updates','records','/notification/']
];
function project(row,type,route) {
  if (row.status && ['draft','deleted','private','archived','unpublished'].includes(String(row.status).toLowerCase())) return null;
  if (date(row.expires_at || row.deadline)>0 && date(row.expires_at || row.deadline)<Date.now()) return null;
  if (type==='file' && (![true,1,'1'].includes(row.show_on_website) || ![0,1,'0','1',true,false].includes(row.is_premium))) return null;
  if (type==='collection' && !(row.total>0)) return null;
  const handle = ['blog','current_affairs','collection'].includes(type) ? row.slug :
    ['mock','quiz'].includes(type) ? row.originalName || row.test_name || row.quiz_name || row.name || row.id : row.id;
  // Blog identity is the stable post ID (matching LoggerX canonical events),
  // while links continue to use the published slug.
  const id=String(type === 'blog' ? row.id || handle || '' :
    ['current_affairs','collection'].includes(type) ? row.id || handle || '' : handle || '');
  const name=trim(row.display_name || row.title || row.name || row.displayName,180);
  if (!idValid(id)||!handle||!name) return null;
  return {type,id,name,path:route+encodeURIComponent(handle),category:trim(row.category || row.category_name || row.subject,80),
    course:trim(row.course || row.courses || row.course_name,80),
    university:trim(row.university || row.university_name,80),
    canonicalId:row.canonicalId || row.canonical_id || row.originalId || row.original_id || (type === 'blog' ? row.id : undefined),
    originalId:row.originalId || row.original_id,
    cloudflareKey:row.cloudflareKey || row.cloudflare_key,
    tags:[row.subject,row.subcategory,row.course,row.university,...String(row.tags||'').split(',')].map(t=>trim(t,70)).filter(Boolean).slice(0,8),
    price: type==='file' ? row.price : undefined, is_premium: type==='file' ? row.is_premium : undefined,
    created:date(row.published_at || row.created_at || row.published || row.date), duration:row.durationSeconds, thumbnail:trim(row.thumbnail || row.thumbnail_url,500)};
}
async function getCandidates(db, env, scope, ttl, examCatalogItems) {
  const lookupsForScope=scope==='home' ? lookups : lookups.filter(([type])=>type==='file'||scope==='files'&&type==='collection');
  const result=await Promise.all(lookupsForScope.map(async ([type,path,field,route])=>{
    const examUpdates=path==='/api/exam-updates';
    const siteRoute=examUpdates||type==='current_affairs';
    const cacheKey=(env.CATALOG_API_URL||'default')+':'+path;
    const cached=catalogCache.get(cacheKey);
    if (cached?.until>Date.now()) return cached.promise;
    const promise=(async()=>{
      if (['mock','quiz'].includes(type)) {
        const rows=await examCatalogItems(env,type);
        return rows.slice(0,100).filter(row=>typeof row.free==='boolean').map(row=>project({
          ...row.metadata,title:row.title,originalName:row.slug,created_at:row.publishedAt,durationSeconds:row.durationSeconds
        },type,route)).filter(Boolean);
      }
      const base=type==='blog' ? env.ALGORITHMX_BLOG_ORIGIN : siteRoute ? 'https://onlibry.in' :
        env.CATALOG_API_URL || 'https://onlibry-main-api.mdhabibul12212141.workers.dev';
      if (!base) return [];
      const req=new Request(new URL(path,base),{signal:AbortSignal.timeout(4500)});
      const response=await (type==='blog' && env.ALGORITHMX_BLOG_SERVICE ? env.ALGORITHMX_BLOG_SERVICE.fetch(req) :
        env.CATALOG_SERVICE && !siteRoute && type!=='blog' ? env.CATALOG_SERVICE.fetch(req) : fetch(req));
      if (!response.ok) throw Error('Catalog unavailable');
      const data=await response.json();
      const rows=field ? data[field] || data.tests || data.data : data;
      if (!Array.isArray(rows)) throw Error('Invalid catalog');
      const records=examUpdates ? rows.filter(row=>row.published && Date.parse(row.published)>Date.now()-365*DAY)
        .sort((a,b)=>Date.parse(b.published)-Date.parse(a.published)).map(row=>({...row,id:'examfetch:'+row.id,
          category:row.university || row.type,course:row.courses})) : rows;
      return records.slice(0,type==='file'?1000:100).map(row=>project(row,type,route)).filter(Boolean);
    })().catch(()=>{catalogCache.delete(cacheKey);return [];});
    catalogCache.set(cacheKey,{until:Date.now()+ttl*1000,promise});
    return promise;
  }));
  const books=scope==='home'&&env.BOOKS_ENGINE_ENABLED==='true'?await all(db,`SELECT b.slug,b.reading_access,
    b.sale_price_paise,v.title,v.category,v.published_at,
    json_extract(v.metadata,'$.subject') AS subject,
    CASE WHEN json_type(v.metadata,'$.tags')='array' THEN json_extract(v.metadata,'$.tags') ELSE '[]' END AS book_tags
    FROM books_catalog b JOIN books_versions v ON v.book_id=b.id AND v.version=b.published_version
    WHERE b.status='published' ORDER BY v.published_at DESC,b.slug LIMIT 100`).catch(()=>[]):[];
  return [...result.flat(),...books.flatMap(row=>{
    const item=project({...row,id:row.slug,tags:JSON.parse(row.book_tags||'[]').join(',')},'book','/books/');
    return item?[{...item,readingAccess:row.reading_access,pricePaise:bookPurchasePrice(row)}]:[];
  })];
}

export async function rebuildTrends(db, now=Date.now()) {
  const commands=[];
  for (const days of [1,7,30]) {
    commands.push(statement(db,'DELETE FROM ax_trending WHERE window_days=?',days));
    commands.push(statement(db,`INSERT INTO ax_trending
      SELECT ?, resource_type, resource_id, SUM(score), COUNT(*) FROM (
        SELECT resource_type,resource_id,user_id,MAX(
          (CASE event_type WHEN 'file_saved' THEN 4 WHEN 'collection_saved' THEN 4 WHEN 'file_read' THEN 3 WHEN 'collection_read' THEN 3 WHEN 'book_read' THEN 3 ELSE 1 END) *
          (1.0 - 0.75 * MIN(1.0, MAX(0.0,(?-timestamp)*1.0/?)))
        ) AS score
        FROM sub_activity_events
        WHERE event_type IN ('file_read','file_saved','article_read','mock_result_verified','quiz_result_verified',
          'collection_read','collection_revisit','collection_saved','book_read')
        AND timestamp BETWEEN ? AND ? AND user_id IS NOT NULL AND resource_id IS NOT NULL
        AND (event_type NOT IN ('file_read','article_read','collection_read','book_read') OR CASE WHEN json_valid(metadata) THEN json_extract(metadata,'$.time_spent') BETWEEN 30 AND 7200 ELSE 0 END)
        AND (event_type<>'collection_saved' OR source='server')
        AND (event_type NOT IN ('mock_result_verified','quiz_result_verified') OR source='server')
        GROUP BY resource_type,resource_id,user_id
      ) GROUP BY resource_type,resource_id HAVING COUNT(*)>=3`,days,now,days*DAY,now-days*DAY,now));
  }
  for(const [table,field,cutoff] of [['ax_reading','updated_at',now-180*DAY],
    ['ax_feedback','updated_at',now-180*DAY],['ax_interest_signals','seen_at',now-90*DAY]]){
    commands.push(statement(db,`DELETE FROM ${table}
      WHERE rowid IN (SELECT rowid FROM ${table} WHERE ${field}<? ORDER BY ${field} LIMIT 250)`,cutoff));
  }
  const claim=await first(db,`INSERT INTO ax_processing VALUES ('trending',?,NULL,'running') ON CONFLICT(task)
    DO UPDATE SET started_at=excluded.started_at, completed_at=NULL,status='running'
    WHERE ax_processing.started_at <= ? RETURNING started_at`,now,now-40*60000);
  if(!claim)return;
  try {
    await db.batch(commands);
    await statement(db,"UPDATE ax_processing SET completed_at=?,status='ok' WHERE task='trending'",Date.now()).run();
  } catch (error) {
    await statement(db,"UPDATE ax_processing SET completed_at=?,status='failed' WHERE task='trending'",Date.now()).run();
    throw error;
  }
}

export async function algorithmAction({db,env,action,method,userId,adminId,query,body,json,examCatalogItems}) {
  const fail=(error,status)=>json({success:false,error},status);
  if (!env.SUBSCRIPTION_GATEWAY_SECRET) return fail('Gateway unavailable',503);
  if (action.startsWith('admin_algorithm_') && !adminId) return fail('Admin access required',403);
  const config=await readSettings(db);
  if (action==='admin_algorithm_settings') {
    if (!['GET','POST'].includes(method)) return fail('Method not allowed',405);
    if (method==='POST') {
      const next=settings(body);
      await statement(db,'INSERT INTO ax_settings VALUES (1,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value',JSON.stringify(next)).run();
      catalogCache.clear();
      return json({success:true,config:next});
    }
    const [profiles,reads,trending,processing,clicks]=await Promise.all([
      first(db,'SELECT COUNT(DISTINCT uid) AS count FROM ax_interest_signals WHERE seen_at>=?',Date.now()-90*DAY),
      first(db,'SELECT COUNT(*) AS count FROM ax_reading'),
      first(db,'SELECT COUNT(*) AS count FROM ax_trending WHERE window_days=7'),
      first(db,"SELECT * FROM ax_processing WHERE task='trending'"),
      first(db,"SELECT COUNT(*) AS count FROM sub_activity_events WHERE event_type='recommendation_click' AND timestamp>=?",Date.now()-7*DAY)
    ]);
    return json({success:true,config,metrics:{profiles:profiles.count,checkpoints:reads.count,trending:trending.count,clicks:clicks.count,processing}});
  }
  if (action==='admin_algorithm_refresh' && method==='POST') {
    catalogCache.clear();
    await rebuildTrends(db);
    return json({success:true});
  }
  const preview = action==='admin_algorithm_preview';
  if (!config.enabled && !preview) return json({success:true,enabled:false});
  const now=Date.now();
  const guest=action==='algorithm_guest_discover' && method==='POST' && !userId;
  if (method==='POST' && !guest) {
    if (!userId) return fail('Sign in required',401);
    if (action==='algorithm_preferences') {
      if (body.reset===true) {
        await db.batch([statement(db,`INSERT INTO ax_preferences VALUES (?,1,?) ON CONFLICT(uid)
          DO UPDATE SET reset_at=excluded.reset_at`,userId,now),statement(db,'DELETE FROM ax_feedback WHERE uid=?',userId),
          statement(db,'DELETE FROM ax_interest_signals WHERE uid=?',userId)]);
      } else if (typeof body.enabled==='boolean') {
        if (body.enabled) {
          await statement(db,`INSERT INTO ax_preferences(uid,enabled) VALUES (?,1) ON CONFLICT(uid)
            DO UPDATE SET enabled=1,reset_at=CASE WHEN ax_preferences.enabled=0 THEN ? ELSE ax_preferences.reset_at END`,userId,now).run();
        } else {
          await db.batch([statement(db,`INSERT INTO ax_preferences VALUES (?,0,?) ON CONFLICT(uid)
            DO UPDATE SET enabled=0,reset_at=excluded.reset_at`,userId,now),
            statement(db,'DELETE FROM ax_interest_signals WHERE uid=?',userId)]);
        }
      } else return fail('Invalid preferences',400);
      return json({success:true});
    }
    if (!['algorithm_progress','algorithm_feedback'].includes(action)) return fail('Unknown action',404);
    const type=action==='algorithm_progress' ? 'file' : body.type;
    if (!idValid(body.id)||!lookups.some(entry=>entry[0]===type)) return fail('Invalid resource',400);
    if (action==='algorithm_progress') {
      if (!config.reading || !Number.isInteger(body.page) || !Number.isInteger(body.total) ||
        body.page<1 || body.total<body.page || body.total>10000) return fail('Invalid checkpoint',400);
      const recentWrites=await first(db,'SELECT COUNT(*) AS count FROM ax_reading WHERE uid=? AND updated_at>=?',userId,now-60000);
      if (recentWrites.count>=30) return fail('Too many checkpoints',429);
      await statement(db,`INSERT INTO ax_reading VALUES (?,?,?,?,?) ON CONFLICT(uid,content_id)
        DO UPDATE SET page=excluded.page,total=excluded.total,updated_at=excluded.updated_at
        WHERE ax_reading.updated_at<=excluded.updated_at-1000`,userId,body.id,body.page,body.total,now).run();
      return json({success:true});
    }
    if (action==='algorithm_feedback') {
      await db.batch([statement(db,`INSERT INTO ax_feedback VALUES (?,?,?) ON CONFLICT(uid,content_key)
        DO UPDATE SET updated_at=excluded.updated_at`,userId,keyOf({type,id:body.id}),now),
        statement(db,`INSERT INTO ax_interest_signals
          SELECT ?,?,?,'not_interested',? WHERE COALESCE((SELECT enabled FROM ax_preferences WHERE uid=?),1)=1
          ON CONFLICT(uid,resource_type,resource_id,event_type) DO UPDATE SET seen_at=excluded.seen_at`,
          userId,type,body.id,now,userId)]);

      return json({success:true});
    }
    return fail('Unknown action',404);
  }
  if (!preview && !guest && action!=='algorithm_discover') return fail('Unknown action',404);
  if (method!=='GET' && !guest) return fail('Method not allowed',405);
  const scope = preview ? 'home' : query.get('scope') || 'home';
  const id=query.get('id');
  if (scope==='progress' && action==='algorithm_discover') {
    const progress=userId&&config.reading&&idValid(id) ?
      await first(db,'SELECT page,total FROM ax_reading WHERE uid=? AND content_id=?',userId,id) : null;
    return json({success:true,enabled:config.reading,progress});
  }
  if (!preview && (!['home','files','viewer'].includes(scope) || !config[scope] || (scope==='home'&&config.mode==='manual')))
    return json({success:true,enabled:false});
  const includeBooks=scope==='home'&&!preview&&userId&&config.reading&&config.homeSections.includes('learning')&&
    !config.hiddenSections.includes('learning')&&env.BOOKS_ENGINE_ENABLED==='true';
  const [catalog,prefs,history,feedback,trendRows,views,bookHistory]=await Promise.all([
    getCandidates(db,env,scope,config.cacheSeconds,examCatalogItems),
    userId ? first(db,'SELECT * FROM ax_preferences WHERE uid=?',userId) : null,
    userId ? all(db,'SELECT * FROM ax_reading WHERE uid=? ORDER BY updated_at DESC LIMIT 24',userId) : [],
    userId ? all(db,'SELECT content_key FROM ax_feedback WHERE uid=? ORDER BY updated_at DESC LIMIT 200',userId) : [],
    config.trending ? all(db,'SELECT * FROM ax_trending WHERE window_days=? ORDER BY score DESC LIMIT 200',
      [1,7,30].includes(Number(query.get('window'))) ? Number(query.get('window')) : 7) : [],
    userId && config.recent ? all(db,`SELECT resource_id FROM sub_activity_events
      WHERE user_id=? AND timestamp>=? AND event_type='file_view' ORDER BY timestamp DESC LIMIT 80`,userId,now-30*DAY) : [],
    includeBooks ? accountBookRows((sql,...values)=>statement(db,sql,...values),userId,
      {view:'continue',unfinished:true,limit:6}).catch(error=>{
      console.warn('AlgorithmX book resume unavailable',error.name);
      return [];
    }) : []
  ]);
  const guestSignals=guest&&Array.isArray(body.signals)?body.signals.slice(-40)
    .filter(x=>x&&guestKinds.has(x.type)&&guestEvents.has(x.event)&&idValid(x.id)&&Number.isFinite(x.at)&&x.at>=now-DAY&&x.at<=now)
    .map(({type,event,id,at})=>({type,event,id,at})).sort((a,b)=>b.at-a.at):[];
  const personalized=Boolean((userId && prefs?.enabled!==0) || guestSignals.length);
  const profile=userId&&personalized ? await all(db,`SELECT resource_type AS type,resource_id AS id,event_type AS event,seen_at AS at
    FROM ax_interest_signals WHERE uid=? AND seen_at>=? ORDER BY seen_at DESC LIMIT 240`,
    userId,Math.max(prefs?.reset_at||0,now-90*DAY)):[];
  const signals=profile.length ? profile : userId&&personalized ? await all(db,`SELECT resource_type AS type,resource_id AS id,event_type AS event,timestamp AS at
    FROM sub_activity_events WHERE user_id=? AND timestamp>=? AND timestamp<=? AND event_type IN (${eventSql})
    AND (event_type NOT IN ('file_read','book_read') OR CASE WHEN json_valid(metadata) THEN json_extract(metadata,'$.time_spent')>=30 ELSE 0 END)
    ORDER BY timestamp DESC LIMIT 240`,userId,Math.max(prefs?.reset_at||0,now-90*DAY),now) : guestSignals;
  const aliases={mock_complete:'mock_test_completed',mock_result_verified:'mock_test_completed',quiz_complete:'quiz_completed',quiz_result_verified:'quiz_completed',file_purchase:'file_purchased'};
  signals.forEach(row=>{row.event=aliases[row.event]||row.event;});
  const visible = new Map(catalog.map(item=>[keyOf(item),item]));
  const hidden=new Set(feedback.map(row=>row.content_key));
  const trend=new Map(trendRows.map(row=>[row.content_type+':'+row.content_id,row.score]));
  const pool=scope==='home'?catalog:catalog.filter(item=>item.type==='file');
  const selected=scope==='home'&&config.mode==='hybrid' ? pool.filter(item=>item.category.toLowerCase()===config.category.toLowerCase()) : pool;
  const testProfile=preview ? trim(query.get('profile'),60).toLowerCase() : '';
  const profileSignals=testProfile ? selected.filter(item=>(item.category+' '+item.tags.join(' ')+' '+item.name).toLowerCase().includes(testProfile))
    .slice(0,5).map(item=>({...item,at:now,event:item.type==='mock'?'mock_test_completed':'file_saved'})) : [];
  const eligible=scope==='viewer' && visible.has('file:'+id) ? selected.filter(item=>item.id!==id) : selected;
  const recommended=rank(eligible,preview?profileSignals:signals,trend,config,
    {now,hidden,signalCatalog:catalog,related:scope==='viewer'?visible.get('file:'+id):undefined});
  const trendCategory=trim(query.get('category'),80).toLowerCase();
  const trending=trendRows.map(row=>visible.get(row.content_type+':'+row.content_id))
    .filter(item=>item&&(scope==='home'||item.type==='file')&&!hidden.has(keyOf(item))&&(!trendCategory||item.category.toLowerCase()===trendCategory)).slice(0,config.limit);
  const latest=pool.filter(item=>item.created>0).sort((a,b)=>b.created-a.created||keyOf(a).localeCompare(keyOf(b))).slice(0,config.limit);
  const recent=history.flatMap(row=>{
    const item=visible.get('file:'+row.content_id);
    return item ? [{...item,page:row.page,total:row.total}] : [];
  });
  const booksToResume=bookHistory.map(book=>{
    const path='/books/'+encodeURIComponent(book.slug)+'/read';
    return {type:'book',id:book.slug,name:book.title,
      path:book.resumeUnit&&book.resumeTopic?path+'/'+encodeURIComponent(book.resumeUnit)+'/'+encodeURIComponent(book.resumeTopic):path,
      progressPercent:Math.round(book.readingPoints/book.topics)};
  });
  const recentViews=[...new Set(views.map(row=>row.resource_id))].flatMap(id=>{
    const item=visible.get('file:'+id);
    return item ? [item] : [];
  }).slice(0,6);
  return json({success:true,enabled:true,personalized,recommended,trending,latest,
    collections:scope==='files' ? rank(catalog.filter(item=>item.type==='collection'),signals,trend,config,
      {now,hidden,signalCatalog:catalog}).map(item=>item.id) : [],
    collectionTrending:scope==='files' ? trendRows.filter(row=>row.content_type==='collection' &&
      visible.has('collection:'+row.content_id) && !hidden.has('collection:'+row.content_id)).slice(0,6).map(row=>row.content_id) : [],
    hiddenCollections:scope==='files' ? [...hidden].filter(key=>key.startsWith('collection:')).map(key=>key.slice(11)) : [],
    sections:config.homeSections.filter(section=>!config.hiddenSections.includes(section)),
    categories:[...new Set(pool.map(item=>item.category).filter(Boolean))].sort().slice(0,80),
    reading:config.reading?[...booksToResume,...recent.filter(item=>item.page<item.total).slice(0,6)]:[],
    recent:recentViews, exams:scope==='home'?catalog.filter(item=>['mock','quiz'].includes(item.type)):[]});
}
