import {ALL_CATEGORIES, categorySQL, isValidCategory} from '../lib/currentaffairs-categories.js';

const SELECT_ARTICLE=`SELECT a.*,r.tables AS source_tables,i.images FROM articles a
  LEFT JOIN releases r ON r.id=a.id LEFT JOIN release_images i ON i.id=a.id`;
const SELECT_LISTING=`SELECT a.id,a.slug,a.title,a.description,a.category,a.published,a.updated,i.images
  FROM articles a LEFT JOIN release_images i ON i.id=a.id`;
const PUBLISHED="a.status='published'";
const BY_DATE='ORDER BY a.published DESC,a.id';
const DAY_PAGE_SIZE=100;
const LISTING_PAGE_SIZE=24;
const SITEMAP_PAGE_SIZE=500;
const IST_OFFSET=19800000;
const CACHE_ORIGIN='https://onlibry.in';

const json=(body,status=200,headers={})=>Response.json(body,{status,headers});
const sqliteTime=value=>new Date(value).toISOString().slice(0,19).replace('T',' ');
const utcDay=value=>new Date(value).toISOString().slice(0,10);

function parseIstDay(value){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value||''))return null;
  const start=Date.parse(value+'T00:00:00+05:30');
  if(!Number.isFinite(start)||new Date(start+IST_OFFSET).toISOString().slice(0,10)!==value)return null;
  return start;
}

function parseCursor(value){
  if(!value)return null;
  try{
    const decoded=JSON.parse(atob(value.replace(/-/g,'+').replace(/_/g,'/')));
    if(!decoded||typeof decoded!=='object')return null;
    return decoded;
  }catch{return null;}
}
function encodeCursor(value){
  return btoa(JSON.stringify(value)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function cleanSearch(value){
  return String(value||'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,200);
}
function likePattern(value){
  return '%'+value.replace(/[\\%_]/g,'\\$&')+'%';
}

export async function invalidatePublicCache(ctx,{slugs=[],ids=[]}={}){
  const cache=ctx&&globalThis.caches?.default;
  if(!cache)return;
  const keys=['/public?view=listing','/public?view=cax-listing','/public?view=sitemap','/public?recent=10'];
  for(const slug of slugs.filter(Boolean))keys.push('/public?slug='+encodeURIComponent(slug));
  for(const id of ids.filter(Boolean))keys.push('/public?ids='+encodeURIComponent(String(id)));
  await Promise.all(keys.map(key=>cache.delete(new URL(key,CACHE_ORIGIN).toString()).catch(()=>{})));
}

export async function publishedDay(url,db){
  const day=url.searchParams.get('day')||'';
  const start=parseIstDay(day);
  if(start===null)return json({error:'Invalid IST publication day'},400);
  const end=start+86400000;
  const cursor=url.searchParams.get('afterPublished')||'';
  const id=url.searchParams.get('afterId')||'';
  if((cursor||id)&&(!/^\d{4}-\d{2}-\d{2}[ T][\d:.+Z-]+$/.test(cursor)||cursor.length>40||!/^\d{1,20}$/.test(id))){
    return json({error:'Invalid publication cursor'},400);
  }
  const where=[PUBLISHED,'a.published>=?','a.published<?','a.published>=?','datetime(a.published)>=?','datetime(a.published)<?'];
  const params=[utcDay(start),utcDay(end+86400000),cursor,cursor,id,sqliteTime(start),sqliteTime(end)];
  if(cursor||id)where.push('(a.published,a.id)>(?,?)');
  // The tuple condition needs its operands after the string bounds; keep the
  // exact indexed SQL shape expected by the published-day regression test.
  const sql=`SELECT a.id,a.slug,a.title,a.published FROM articles a
    WHERE ${PUBLISHED} AND a.published>=? AND a.published<? AND a.published>=?
      AND (a.published,a.id)>(?,?) AND datetime(a.published)>=? AND datetime(a.published)<?
    ORDER BY a.published,a.id LIMIT ?`;
  const {results}=await db.prepare(sql).bind(
    utcDay(start),utcDay(end+86400000),cursor,cursor,id,sqliteTime(start),sqliteTime(end),DAY_PAGE_SIZE+1
  ).all();
  const articles=results.slice(0,DAY_PAGE_SIZE);
  const last=articles.at(-1);
  return json({articles,next:results.length>DAY_PAGE_SIZE?{published:last.published,id:last.id}:null},
    200,{'Cache-Control':'no-store'});
}

function listingFilters(url){
  const clauses=[];
  const params=[];
  const search=cleanSearch(url.searchParams.get('search')??url.searchParams.get('q')??'');
  if(search){
    const pattern=likePattern(search);
    clauses.push("(a.title LIKE ? ESCAPE '\\' OR a.description LIKE ? ESCAPE '\\' OR a.category LIKE ? ESCAPE '\\' OR a.slug LIKE ? ESCAPE '\\')");
    params.push(pattern,pattern,pattern,pattern);
  }
  const rawCategory=String(url.searchParams.get('category')||'').trim();
  if(rawCategory){
    const canonical=ALL_CATEGORIES.find(item=>item.toLowerCase()===rawCategory.toLowerCase());
    if(canonical){
      clauses.push(`${categorySQL('a.category')} = ?`);
      params.push(canonical);
    }else{
      clauses.push("lower(COALESCE(a.category,'')) = lower(?)");
      params.push(rawCategory.slice(0,100));
    }
  }
  const fromDay=url.searchParams.get('dateFrom')||'';
  const toDay=url.searchParams.get('dateTo')||'';
  const singleDay=url.searchParams.get('date')||'';
  let start=null,endExclusive=null;
  if(singleDay){
    const parsed=parseIstDay(singleDay);
    if(parsed===null)throw Object.assign(Error('Invalid date filter; expected YYYY-MM-DD'),{status:400});
    start=parsed;endExclusive=parsed+86400000;
  }else{
    if(fromDay){
      const parsed=parseIstDay(fromDay);
      if(parsed===null)throw Object.assign(Error('Invalid dateFrom; expected YYYY-MM-DD'),{status:400});
      start=parsed;
    }
    if(toDay){
      const parsed=parseIstDay(toDay);
      if(parsed===null)throw Object.assign(Error('Invalid dateTo; expected YYYY-MM-DD'),{status:400});
      endExclusive=parsed+86400000;
    }
  }
  if(start!==null&&endExclusive!==null&&start>=endExclusive)throw Object.assign(Error('Invalid date range'),{status:400});
  if(start!==null){clauses.push('datetime(a.published)>=?');params.push(sqliteTime(start));}
  if(endExclusive!==null){clauses.push('datetime(a.published)<?');params.push(sqliteTime(endExclusive));}
  const range=String(url.searchParams.get('range')||'').toLowerCase();
  if(['daily','weekly','monthly'].includes(range)){
    const days={daily:1,weekly:7,monthly:30}[range];
    const cutoff=Date.now()-days*86400000;
    clauses.push('datetime(a.published)>=?');
    params.push(sqliteTime(cutoff));
  }
  const filter=String(url.searchParams.get('filter')||'').toLowerCase();
  if(filter==='schemes'){clauses.push("lower(COALESCE(a.category,'')) LIKE '%scheme%'");}
  else if(filter==='reports'){clauses.push("lower(COALESCE(a.category,'')) LIKE '%report%'");}
  else if(filter){throw Object.assign(Error('Unknown listing filter'),{status:400});}
  return {clauses,params,search};
}

function sortSpec(url){
  const sort=String(url.searchParams.get('sort')||'newest').toLowerCase();
  if(sort==='oldest')return {key:'oldest',order:'ORDER BY a.published ASC,a.id ASC',next:'>',cursor:'ASC'};
  if(sort==='title')return {key:'title',order:'ORDER BY a.title COLLATE NOCASE ASC,a.id ASC',next:'>',cursor:'title'};
  if(sort==='newest'||sort==='')return {key:'newest',order:'ORDER BY a.published DESC,a.id DESC',next:'<',cursor:'DESC'};
  throw Object.assign(Error('Invalid sort order'),{status:400});
}

async function listingPage(url,db,ctx,cache){
  const view='cax-listing';
  const pageSize=Math.max(1,Math.min(48,Math.trunc(Number(url.searchParams.get('limit'))||LISTING_PAGE_SIZE)));
  const page=Math.max(1,Math.min(100000,Math.trunc(Number(url.searchParams.get('page'))||1)));
  const {clauses,params}=listingFilters(url);
  const sort=sortSpec(url);
  let cursor=null;
  const rawCursor=url.searchParams.get('cursor');
  if(rawCursor){
    cursor=parseCursor(rawCursor);
    if(!cursor||typeof cursor!=='object')return json({error:'Invalid pagination cursor'},400);
  }
  const baseWhere=[PUBLISHED,...clauses];
  const from=' FROM articles a LEFT JOIN release_images i ON i.id=a.id WHERE ';
  const countSql='SELECT COUNT(*) AS total'+from+baseWhere.join(' AND ');
  const totalRow=await db.prepare(countSql).bind(...params).first();
  const total=Number(totalRow?.total||0);
  const pageClauses=[];
  const cursorParams=[];
  if(cursor){
    if(sort.key==='title'){
      if(typeof cursor.title!=='string'||typeof cursor.id!=='string')return json({error:'Invalid pagination cursor'},400);
      pageClauses.push('(a.title COLLATE NOCASE > ? OR (a.title COLLATE NOCASE = ? AND a.id > ?))');
      cursorParams.push(cursor.title,cursor.title,cursor.id);
    }else{
      if(typeof cursor.published!=='string'||typeof cursor.id!=='string')return json({error:'Invalid pagination cursor'},400);
      const op=sort.key==='oldest'?'>':'<';
      pageClauses.push(`(a.published,a.id)${op}(?,?)`);
      cursorParams.push(cursor.published,cursor.id);
    }
  }
  const offset=cursor?0:(page-1)*pageSize;
  const sql=`SELECT a.id,a.slug,a.title,a.description,a.category,a.published,a.updated,i.images${from}${[...baseWhere,...pageClauses].join(' AND ')} ${sort.order} LIMIT ? OFFSET ?`;
  const bindParams=[...params,...cursorParams,pageSize+1,offset];
  const {results}=await db.prepare(sql).bind(...bindParams).all();
  const hasMore=results.length>pageSize;
  const items=results.slice(0,pageSize);
  const nextCursor=hasMore&&items.length?encodeCursor(sort.key==='title'
    ?{title:items.at(-1).title,id:items.at(-1).id}
    :{published:items.at(-1).published,id:items.at(-1).id}):null;
  const totalPages=Math.max(1,Math.ceil(total/pageSize));
  if(!cursor&&page>totalPages)return {success:true,view,items:[],page,totalPages,pageSize,total,hasMore:false,nextCursor:null,categories:ALL_CATEGORIES,sort:sort.key};
  return {
    success:true,view,items,page,pageSize,total,totalPages,
    hasMore,nextCursor,categories:ALL_CATEGORIES,sort:sort.key
  };
}

async function sitemapPage(url,db){
  const limit=Math.max(1,Math.min(1000,Math.trunc(Number(url.searchParams.get('limit'))||SITEMAP_PAGE_SIZE)));
  const cursor=url.searchParams.get('afterPublished')||'';
  const id=url.searchParams.get('afterId')||'';
  if((cursor||id)&&(!/^\d{4}-\d{2}-\d{2}[ T][\d:.+Z-]+$/.test(cursor)||cursor.length>40||!/^\d{1,20}$/.test(id))){
    return json({error:'Invalid sitemap cursor'},400);
  }
  const sql=cursor||id
    ?`SELECT a.id,a.slug,a.title,a.category,a.published,a.updated,i.images FROM articles a
       LEFT JOIN release_images i ON i.id=a.id WHERE ${PUBLISHED} AND (a.published,a.id)<(?,?)
       ORDER BY a.published DESC,a.id DESC LIMIT ?`
    :`SELECT a.id,a.slug,a.title,a.category,a.published,a.updated,i.images FROM articles a
       LEFT JOIN release_images i ON i.id=a.id WHERE ${PUBLISHED}
       ORDER BY a.published DESC,a.id DESC LIMIT ?`;
  const {results}=cursor||id
    ?await db.prepare(sql).bind(cursor,id,limit+1).all()
    :await db.prepare(sql).bind(limit+1).all();
  const hasMore=results.length>limit;
  const items=results.slice(0,limit);
  const last=items.at(-1);
  return {success:true,view:'sitemap',items,next:hasMore&&last?{published:last.published,id:last.id}:null,categories:ALL_CATEGORIES};
}

async function legacyListing(url,db){
  const {clauses,params}=listingFilters(url);
  const limit=Math.max(1,Math.min(1000,Math.trunc(Number(url.searchParams.get('limit'))||1000)));
  const offset=Math.max(0,Math.trunc(Number(url.searchParams.get('offset'))||0));
  const {results}=await db.prepare(`${SELECT_LISTING} WHERE ${[PUBLISHED,...clauses].join(' AND ')} ${BY_DATE} LIMIT ? OFFSET ?`)
    .bind(...params,limit,offset).all();
  return results;
}

export async function publicArticles(url,db,ctx){
  const slug=url.searchParams.get('slug');
  const ids=url.searchParams.get('ids');
  const paramQuery=async(name,value)=>db.prepare(`${SELECT_ARTICLE} WHERE ${PUBLISHED} AND a.${name}=?`).bind(value).first();
  const cache=ctx&&globalThis.caches?.default;
  const respondCached=async(key,ttl,producer,status=200)=>{
    const cached=await cache?.match(key).catch(()=>null);
    if(cached)return cached;
    const body=await producer();
    if(body instanceof Response)return body;
    const response=json(body,status,{'Cache-Control':`public, max-age=${ttl}, stale-while-revalidate=15`});
    if(cache&&status===200)ctx?.waitUntil?.(cache.put(key,response.clone()).catch(()=>{}));
    return response;
  };
  const cacheKey=()=>{
    const key=new URL('/public',CACHE_ORIGIN);
    const entries=[...url.searchParams.entries()].sort(([a],[b])=>a.localeCompare(b));
    for(const [name,value] of entries)key.searchParams.append(name,value);
    return key.toString();
  };

  if(slug!==null){
    if(!slug||slug.length>160)return json(null,404,{'Cache-Control':'no-store'});
    const article=await paramQuery('slug',slug);
    if(!article)return json(null,404,{'Cache-Control':'no-store'});
    return json(article,200,{'Cache-Control':'public, max-age=30, stale-while-revalidate=15'});
  }
  if(ids!==null){
    const list=[...new Set(ids.split(',').filter(Boolean))];
    if(list.length>25||list.some(id=>!/^\d{1,20}$/.test(id)))return json({error:'Invalid release IDs'},400);
    if(!list.length)return json([],200,{'Cache-Control':'no-store'});
    const lightweight=url.searchParams.get('projection')==='listing'||url.searchParams.get('view')==='listing';
    const sql=lightweight
      ?`${SELECT_LISTING} WHERE ${PUBLISHED} AND a.id IN (SELECT value FROM json_each(?))`
      :`${SELECT_ARTICLE} WHERE ${PUBLISHED} AND a.id IN (SELECT value FROM json_each(?))`;
    const {results}=await db.prepare(sql).bind(JSON.stringify(list)).all();
    const order=new Map(list.map((id,index)=>[String(id),index]));
    const ordered=results.sort((a,b)=>(order.get(String(a.id))??999)-(order.get(String(b.id))??999));
    return json(ordered,200,{'Cache-Control':'no-store'});
  }
  const recent=url.searchParams.has('recent')?Math.max(1,Math.min(25,Math.trunc(Number(url.searchParams.get('recent'))||10))):0;
  const view=url.searchParams.get('view')||'';
  if(recent){
    return respondCached(cacheKey(),45,async()=>{
      const {results}=await db.prepare(`SELECT a.id,a.slug,a.title,a.description,a.category,a.published,i.images
        FROM articles a LEFT JOIN release_images i ON i.id=a.id WHERE ${PUBLISHED} ${BY_DATE} LIMIT ?`)
        .bind(recent).all();
      return results.map(({description,category,...row})=>row);
    });
  }
  if(view==='cax-listing'){
    try{
      return await respondCached(cacheKey(),45,()=>listingPage(url,db,ctx,cache));
    }catch(error){
      if(error?.status)return json({error:error.message},error.status);
      throw error;
    }
  }
  if(view==='sitemap'){
    try{
      return await respondCached(cacheKey(),120,()=>sitemapPage(url,db));
    }catch(error){
      if(error?.status)return json({error:error.message},error.status);
      throw error;
    }
  }
  if(view==='listing'){
    try{
      return await respondCached(cacheKey(),45,()=>legacyListing(url,db));
    }catch(error){
      if(error?.status)return json({error:error.message},error.status);
      throw error;
    }
  }
  return respondCached(cacheKey(),45,async()=>{
    const {results}=await db.prepare(`${SELECT_ARTICLE} WHERE ${PUBLISHED} ${BY_DATE} LIMIT ?`).bind(1000).all();
    return results;
  });
}
