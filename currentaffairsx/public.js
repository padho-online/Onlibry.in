const SELECT_ARTICLE=`SELECT a.*,r.tables AS source_tables,i.images FROM articles a
  LEFT JOIN releases r ON r.id=a.id LEFT JOIN release_images i ON i.id=a.id`;
const PUBLISHED="a.status='published'";
const BY_DATE='ORDER BY a.published DESC,a.id';
const DAY_PAGE_SIZE=100;

export async function publishedDay(url,db){
  const day=url.searchParams.get('day')||'';
  const start=Date.parse(day+'T00:00:00+05:30');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(start)||
      new Date(start+19800000).toISOString().slice(0,10)!==day){
    return Response.json({error:'Invalid IST publication day'},{status:400});
  }
  const end=start+86400000;
  const utcDay=value=>new Date(value).toISOString().slice(0,10);
  const sqliteTime=value=>new Date(value).toISOString().slice(0,19).replace('T',' ');
  const cursor=url.searchParams.get('afterPublished')||'';
  const id=url.searchParams.get('afterId')||'';
  if((cursor||id)&&(!/^\d{4}-\d{2}-\d{2}[ T][\d:.+Z-]+$/.test(cursor)||cursor.length>40||!/^\d{1,20}$/.test(id))){
    return Response.json({error:'Invalid publication cursor'},{status:400});
  }
  const {results}=await db.prepare(`SELECT a.id,a.slug,a.title,a.published FROM articles a
    WHERE ${PUBLISHED} AND a.published>=? AND a.published<? AND a.published>=?
      AND (a.published,a.id)>(?,?) AND datetime(a.published)>=? AND datetime(a.published)<?
    ORDER BY a.published,a.id LIMIT ?`).bind(
    utcDay(start),utcDay(end+86400000),cursor,cursor,id,sqliteTime(start),sqliteTime(end),DAY_PAGE_SIZE+1
  ).all();
  const articles=results.slice(0,DAY_PAGE_SIZE);
  const last=articles.at(-1);
  return Response.json({articles,next:results.length>DAY_PAGE_SIZE?{published:last.published,id:last.id}:null},
    {headers:{'Cache-Control':'no-store'}});
}

export async function publicArticles(url,db,ctx){
  const slug=url.searchParams.get('slug');
  const ids=url.searchParams.get('ids');
  const params=(name,value)=>db.prepare(`${SELECT_ARTICLE} WHERE ${PUBLISHED} AND a.${name}=?`).bind(value).first();
  if(slug!==null){
    const article=slug&&slug.length<=160?await params('slug',slug):null;
    return Response.json(article??null,{status:article?200:404,headers:{'Cache-Control':'no-store'}});
  }
  if(ids!==null){
    const list=[...new Set(ids.split(','))];
    if(list.length>25||list.some(id=>!/^\d{1,20}$/.test(id)))return Response.json({error:'Invalid release IDs'},{status:400});
    const {results}=await db.prepare(`${SELECT_ARTICLE} WHERE ${PUBLISHED} AND a.id IN (SELECT value FROM json_each(?))`)
      .bind(JSON.stringify(list)).all();
    return Response.json(results,{headers:{'Cache-Control':'no-store'}});
  }
  const recent=url.searchParams.has('recent')?Math.max(1,Math.min(25,Math.trunc(Number(url.searchParams.get('recent'))||10))):0;
  const listing=url.searchParams.get('view')==='listing';
  const key=new URL('/public',url.origin);
  if(recent)key.searchParams.set('recent',String(recent));
  else if(listing)key.searchParams.set('view','listing');
  const cache=ctx&&globalThis.caches?.default;
  const cached=await cache?.match(key.toString()).catch(()=>null);
  if(cached)return cached;
  const query=recent||listing?`SELECT a.id,a.slug,a.title,a.description,a.category,a.published,i.images FROM articles a
    LEFT JOIN release_images i ON i.id=a.id WHERE ${PUBLISHED} ${BY_DATE} LIMIT ?`:
    `${SELECT_ARTICLE} WHERE ${PUBLISHED} ${BY_DATE} LIMIT ?`;
  const {results}=await db.prepare(query).bind(recent||1000).all();
  const rows=recent?results.map(({description,category,...row})=>row):results;
  const response=Response.json(rows,{headers:{'Cache-Control':'public, max-age=45'}});
  if(cache)ctx.waitUntil(cache.put(key.toString(),response.clone()).catch(()=>{}));
  return response;
}
