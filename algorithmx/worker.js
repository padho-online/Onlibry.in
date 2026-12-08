import { DAY, defaults, settings, rank, keyOf } from './rank.js';

const events = {...defaults.activity, mock_complete:10, quiz_complete:6, file_purchase:12};
const inputEvents = Object.keys(events).filter(name=>name!=='not_interested');
const eventSql = inputEvents.map(name=>"'"+name+"'").join(',');
const catalogCache = new Map();
const all = async (db,sql,...args) => (await db.prepare(sql).bind(...args).all()).results;
const first = (db,sql,...args) => db.prepare(sql).bind(...args).first();
const statement = (db,sql,...args) => db.prepare(sql).bind(...args);
const readSettings = async db => settings(JSON.parse((await first(db,'SELECT value FROM ax_settings WHERE id=1'))?.value || '{}'));
const trim = (v,n) => typeof v==='string' ? v.trim().slice(0,n) : '';
const date = value => Number(value) > 0 ? Number(value) * (Number(value)<1e12 ? 1000 : 1) : Date.parse(value) || 0;
const idValid = id => typeof id==='string' && id.length>0 && id.length<=160 && !/[\x00-\x1f]/.test(id);
const lookups = [
  ['file','/api/files?page=1&limit=1000','files','/viewer/'],
  ['mock','/api/mock-tests','mockTests','/mock-test/'],
  ['quiz','/api/quizzes','quizzes','/quiz/'],
  ['blog','/api/posts?limit=50','posts','/blog/'],
  ['current_affairs','/api/render?engine=currentaffairsx&format=json&recent=50',null,'/current-affairs/article/'],
  ['notice','/api/notifications?page=1&limit=50','notifications','/notification/']
];
function project(row,type,route) {
  if (row.status && ['draft','deleted','private','archived','unpublished'].includes(String(row.status).toLowerCase())) return null;
  if (date(row.expires_at || row.deadline)>0 && date(row.expires_at || row.deadline)<Date.now()) return null;
  if (type==='file' && (![true,1,'1'].includes(row.show_on_website) || ![0,1,'0','1',true,false].includes(row.is_premium))) return null;
  const handle = type==='blog' || type==='current_affairs' ? row.slug :
    ['mock','quiz'].includes(type) ? row.originalName || row.test_name || row.quiz_name || row.name || row.id : row.id;
  const id=String(type==='current_affairs' ? row.id || handle || '' : handle || '');
  const name=trim(row.display_name || row.title || row.name || row.displayName,180);
  if (!idValid(id)||!handle||!name) return null;
  return {type,id,name,path:route+encodeURIComponent(handle),category:trim(row.category || row.category_name || row.subject,80),
    tags:[row.subject,row.subcategory,row.course,row.university,...String(row.tags||'').split(',')].map(t=>trim(t,70)).filter(Boolean).slice(0,8),
    price: type==='file' ? row.price : undefined, is_premium: type==='file' ? row.is_premium : undefined,
    created:date(row.published_at || row.created_at || row.date), duration:row.durationSeconds, thumbnail:trim(row.thumbnail || row.thumbnail_url,500)};
}
async function getCandidates(env, scope, ttl, examCatalogItems) {
  const lookupsForScope=scope==='home' ? lookups : lookups.slice(0,1);
  const result=await Promise.all(lookupsForScope.map(async ([type,path,field,route])=>{
    const cached=catalogCache.get(type);
    if (cached?.until>Date.now()) return cached.promise;
    const promise=(async()=>{
      if (['mock','quiz'].includes(type)) {
        const rows=await examCatalogItems(env,type);
        return rows.slice(0,100).filter(row=>typeof row.free==='boolean').map(row=>project({
          ...row.metadata,title:row.title,originalName:row.slug,created_at:row.publishedAt,durationSeconds:row.durationSeconds
        },type,route)).filter(Boolean);
      }
      const base=type==='blog' ? env.ALGORITHMX_BLOG_ORIGIN : type==='current_affairs' ? 'https://onlibry.in' :
        env.CATALOG_API_URL || 'https://onlibry-main-api.mdhabibul12212141.workers.dev';
      if (!base) return [];
      const req=new Request(new URL(path,base),{signal:AbortSignal.timeout(4500)});
      const response=await (type==='blog' && env.ALGORITHMX_BLOG_SERVICE ? env.ALGORITHMX_BLOG_SERVICE.fetch(req) :
        env.CATALOG_SERVICE && !['blog','current_affairs'].includes(type) ? env.CATALOG_SERVICE.fetch(req) : fetch(req));
      if (!response.ok) throw Error('Catalog unavailable');
      const data=await response.json();
      const rows=field ? data[field] || data.tests || data.data : data;
      if (!Array.isArray(rows)) throw Error('Invalid catalog');
      return rows.slice(0,type==='file'?1000:100).map(row=>project(row,type,route)).filter(Boolean);
    })().catch(()=>{catalogCache.delete(type);return [];});
    catalogCache.set(type,{until:Date.now()+ttl*1000,promise});
    return promise;
  }));
  return result.flat();
}

export async function rebuildTrends(db, now=Date.now()) {
  const commands=[];
  for (const days of [1,7,30]) {
    commands.push(statement(db,'DELETE FROM ax_trending WHERE window_days=?',days));
    commands.push(statement(db,`INSERT INTO ax_trending
      SELECT ?, resource_type, resource_id, SUM(score), COUNT(*) FROM (
        SELECT resource_type,resource_id,user_id,MAX(
          (CASE event_type WHEN 'file_saved' THEN 4 WHEN 'file_read' THEN 3 ELSE 1 END) *
          (1.0 - 0.75 * MIN(1.0, MAX(0.0,(?-timestamp)*1.0/?)))
        ) AS score
        FROM sub_activity_events
        WHERE event_type IN ('file_read','file_saved','blog_view','current_affairs_view')
        AND timestamp BETWEEN ? AND ? AND user_id IS NOT NULL AND resource_id IS NOT NULL
        AND (event_type!='file_read' OR CASE WHEN json_valid(metadata) THEN json_extract(metadata,'$.time_spent')>=30 ELSE 0 END)
        GROUP BY resource_type,resource_id,user_id
      ) GROUP BY resource_type,resource_id HAVING COUNT(*)>=3`,days,now,days*DAY,now-days*DAY,now));
  }
  commands.push(statement(db,'DELETE FROM ax_reading WHERE updated_at<?',now-180*DAY),
    statement(db,'DELETE FROM ax_feedback WHERE updated_at<?',now-180*DAY));
  await db.batch(commands);
}

export async function algorithmAction({db,env,action,method,userId,adminId,query,body,json,examCatalogItems}) {
  const fail=(error,status)=>json({success:false,error},status);
  if (!env.SUBSCRIPTION_GATEWAY_SECRET) return fail('Gateway unavailable',503);
  if (action.startsWith('admin_algorithm_') && !adminId) return fail('Admin access required',403);
  const config=await readSettings(db);
  if (action==='admin_algorithm_settings') {
    if (method==='POST') {
      const next=settings(body);
      await statement(db,'INSERT INTO ax_settings VALUES (1,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value',JSON.stringify(next)).run();
      catalogCache.clear();
      return json({success:true,config:next});
    }
    const [profiles,reads,trending]=await Promise.all([
      first(db,'SELECT COUNT(*) AS count FROM ax_preferences'),
      first(db,'SELECT COUNT(*) AS count FROM ax_reading'),
      first(db,'SELECT COUNT(*) AS count FROM ax_trending WHERE window_days=7')
    ]);
    return json({success:true,config,metrics:{profiles:profiles.count,checkpoints:reads.count,trending:trending.count}});
  }
  if (action==='admin_algorithm_refresh' && method==='POST') {
    catalogCache.clear();
    await rebuildTrends(db);
    return json({success:true});
  }
  const preview = action==='admin_algorithm_preview';
  if (!config.enabled && !preview) return json({success:true,enabled:false});
  const now=Date.now();
  if (method==='POST') {
    if (!userId) return fail('Sign in required',401);
    if (action==='algorithm_preferences') {
      if (body.reset===true) {
        await db.batch([statement(db,`INSERT INTO ax_preferences VALUES (?,1,?) ON CONFLICT(uid)
          DO UPDATE SET reset_at=excluded.reset_at`,userId,now),statement(db,'DELETE FROM ax_feedback WHERE uid=?',userId)]);
      } else if (typeof body.enabled==='boolean') {
        await statement(db,`INSERT INTO ax_preferences(uid,enabled) VALUES (?,?) ON CONFLICT(uid)
          DO UPDATE SET enabled=excluded.enabled`,userId,Number(body.enabled)).run();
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
        WHERE ax_reading.updated_at<=excluded.updated_at-5000`,userId,body.id,body.page,body.total,now).run();
      return json({success:true});
    }
    if (action==='algorithm_feedback') {
      await statement(db,`INSERT INTO ax_feedback VALUES (?,?,?) ON CONFLICT(uid,content_key)
        DO UPDATE SET updated_at=excluded.updated_at`,userId,keyOf({type,id:body.id}),now).run();
      return json({success:true});
    }
    return fail('Unknown action',404);
  }
  if (!preview && action!=='algorithm_discover') return fail('Unknown action',404);
  if (method!=='GET') return fail('Method not allowed',405);
  const scope = preview ? 'home' : query.get('scope') || 'home';
  const id=query.get('id');
  if (scope==='progress' && action==='algorithm_discover') {
    const progress=userId&&config.reading&&idValid(id) ?
      await first(db,'SELECT page,total FROM ax_reading WHERE uid=? AND content_id=?',userId,id) : null;
    return json({success:true,enabled:config.reading,progress});
  }
  if (!preview && (!['home','files','viewer'].includes(scope) || !config[scope] || (scope==='home'&&config.mode==='manual')))
    return json({success:true,enabled:false});
  const [catalog,prefs,history,feedback,trendRows,views]=await Promise.all([
    getCandidates(env,scope,config.cacheSeconds,examCatalogItems),
    userId ? first(db,'SELECT * FROM ax_preferences WHERE uid=?',userId) : null,
    userId ? all(db,'SELECT * FROM ax_reading WHERE uid=? ORDER BY updated_at DESC LIMIT 24',userId) : [],
    userId ? all(db,'SELECT content_key FROM ax_feedback WHERE uid=? ORDER BY updated_at DESC LIMIT 200',userId) : [],
    config.trending ? all(db,'SELECT * FROM ax_trending WHERE window_days=? ORDER BY score DESC LIMIT 200',
      [1,7,30].includes(Number(query.get('window'))) ? Number(query.get('window')) : 7) : [],
    userId && config.recent ? all(db,`SELECT resource_id FROM sub_activity_events
      WHERE user_id=? AND timestamp>=? AND event_type='file_view' ORDER BY timestamp DESC LIMIT 80`,userId,now-30*DAY) : []
  ]);
  const personalized=Boolean(userId && prefs?.enabled!==0);
  const signals=userId&&personalized ? await all(db,`SELECT resource_type AS type,resource_id AS id,event_type AS event,timestamp AS at
    FROM sub_activity_events WHERE user_id=? AND timestamp>=? AND timestamp<=? AND event_type IN (${eventSql})
    AND (event_type!='file_read' OR CASE WHEN json_valid(metadata) THEN json_extract(metadata,'$.time_spent')>=30 ELSE 0 END)
    ORDER BY timestamp DESC LIMIT 240`,userId,Math.max(prefs?.reset_at||0,now-90*DAY),now) : [];
  const aliases={mock_complete:'mock_test_completed',quiz_complete:'quiz_completed',file_purchase:'file_purchased'};
  signals.forEach(row=>{row.event=aliases[row.event]||row.event;});
  const visible = new Map(catalog.map(item=>[keyOf(item),item]));
  const hidden=new Set(feedback.map(row=>row.content_key));
  const trend=new Map(trendRows.map(row=>[row.content_type+':'+row.content_id,row.score]));
  const selected=scope==='home'&&config.mode==='hybrid' ? catalog.filter(item=>item.category.toLowerCase()===config.category.toLowerCase()) : catalog;
  const testProfile=preview ? trim(query.get('profile'),60).toLowerCase() : '';
  const profileSignals=testProfile ? selected.filter(item=>(item.category+' '+item.tags.join(' ')+' '+item.name).toLowerCase().includes(testProfile))
    .slice(0,5).map(item=>({...item,at:now,event:item.type==='mock'?'mock_test_completed':'file_saved'})) : [];
  const eligible=scope==='viewer' && visible.has('file:'+id) ? selected.filter(item=>item.id!==id) : selected;
  const recommended=rank(eligible,preview?profileSignals:signals,trend,config,
    {now,hidden,related:scope==='viewer'?visible.get('file:'+id):undefined});
  const trendCategory=trim(query.get('category'),80).toLowerCase();
  const trending=trendRows.map(row=>visible.get(row.content_type+':'+row.content_id))
    .filter(item=>item&&!hidden.has(keyOf(item))&&(!trendCategory||item.category.toLowerCase()===trendCategory)).slice(0,config.limit);
  const latest=catalog.filter(item=>item.created>0).sort((a,b)=>b.created-a.created||keyOf(a).localeCompare(keyOf(b))).slice(0,config.limit);
  const recent=history.flatMap(row=>{
    const item=visible.get('file:'+row.content_id);
    return item ? [{...item,page:row.page,total:row.total}] : [];
  });
  const recentViews=[...new Set(views.map(row=>row.resource_id))].flatMap(id=>{
    const item=visible.get('file:'+id);
    return item ? [item] : [];
  }).slice(0,6);
  return json({success:true,enabled:true,personalized,recommended,trending,latest,
    sections:config.homeSections.filter(section=>!config.hiddenSections.includes(section)),
    categories:[...new Set(catalog.map(item=>item.category).filter(Boolean))].sort().slice(0,80),
    reading:config.reading?recent.filter(item=>item.page<item.total).slice(0,6):[],
    recent:recentViews, exams:scope==='home'?catalog.filter(item=>['mock','quiz'].includes(item.type)):[]});
}
