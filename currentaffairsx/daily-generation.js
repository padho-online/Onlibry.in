const DAY_MS=86400000;
const IST_OFFSET=19800000;
const DAILY_START=17*60*60000;
const MAX_ATTEMPTS=3;
const LEASE_MS=10*60000;
const MONTHS='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const LIMIT_SQL="CAST(COALESCE((SELECT value FROM settings WHERE key='daily_generation_limit'),'10') AS INTEGER)";
const ENGINE_SQL="(SELECT value FROM settings WHERE key='engine')='true'";
const ELIGIBLE=`r.status='new' AND a.id IS NULL AND d.published_at>=? AND d.published_at<=?
  AND (g.id IS NULL OR (g.generated=0 AND g.lease_until<=? AND g.attempts<${MAX_ATTEMPTS}))`;

export function istWindow(now=Date.now()){
  const day=new Date(now+IST_OFFSET).toISOString().slice(0,10);
  const start=Date.parse(day+'T00:00:00+05:30');
  return {day,start,resetAt:start+DAY_MS};
}

export function generationBatch(scheduledTime,now=Date.now()){
  const {start}=istWindow(scheduledTime);
  const runAt=start+DAILY_START;
  const cutoff=runAt+14*60000;
  return scheduledTime===runAt&&now>=runAt&&now<cutoff?{runAt,cutoff}:null;
}

export function pibPublicationTime(html){
  const posted=html.match(/<div\b[^>]*\bid\s*=\s*['"]PrDateTime['"][^>]*>([\s\S]*?)<\/div>/i);
  const header=posted?.[1]??html.split(/<div\b[^>]*\bid\s*=\s*['"]pibReleaseBody['"]/i)[0];
  const plain=header.replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ');
  const match=plain.match(/\bPosted on:\s*(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})\s+(\d{1,2}):(\d{2})\s*(AM|PM)\s+by\s+PIB\b/i);
  if(!match)return null;
  const [,date,month,year,hour,minute,period]=match;
  const monthIndex=MONTHS.findIndex(value=>value.toLowerCase()===month.toLowerCase());
  if(monthIndex<0||+date<1||+date>31||+hour<1||+hour>12||+minute>59)return null;
  const local=Date.UTC(+year,monthIndex,+date,(+hour%12)+(period.toUpperCase()==='PM'?12:0),+minute);
  return new Date(local).getUTCDate()===+date?local-IST_OFFSET:null;
}

export function dailyLimit(value){
  if(!/^(0|[1-9]\d*)$/.test(String(value))||!Number.isSafeInteger(Number(value)))
    throw Error('Daily Article Generation Limit must be a non-negative integer');
  return Number(value);
}

export async function generationStatus(db,settings,now=Date.now()){
  const {day,start,resetAt}=istWindow(now);
  const limit=dailyLimit(settings.daily_generation_limit??10);
  const counts=await db.prepare(`SELECT
    COALESCE(SUM(generated),0) AS generated,
    COALESCE(SUM(generated=0 AND lease_until>?),0) AS active
    FROM cax_auto_generation WHERE day=?`).bind(now,day).first();
  const candidate=await db.prepare(`SELECT r.id FROM cax_release_dates d JOIN releases r USING(id)
    LEFT JOIN articles a USING(id) LEFT JOIN cax_auto_generation g USING(id)
    WHERE ${ELIGIBLE} LIMIT 1`).bind(start,now,now).first();
  const remaining=Math.max(0,limit-counts.generated);
  const runAt=start+DAILY_START;
  const status=settings.engine!=='true'||limit===0?'Automatic generation paused':
    counts.active?'Generating':remaining===0?'Daily limit reached':now<runAt?'Waiting for the 5:00 PM IST batch':
    now<runAt+14*60000&&candidate?'Batch window open':'Waiting for the next daily batch';
  return {limit,generated:counts.generated,remaining,resetAt,runAt,status};
}

export async function reserveAutomatic(db,now=Date.now()){
  const {day,start,resetAt}=istWindow(now);
  const token=crypto.randomUUID();
  // D1 atomically picks and leases the newest eligible release across all Workers.
  const reserved=await db.prepare(`INSERT INTO cax_auto_generation (id,day,attempts,token,lease_until)
    SELECT r.id,?,1,?,? FROM cax_release_dates d JOIN releases r USING(id)
    LEFT JOIN articles a USING(id) LEFT JOIN cax_auto_generation g USING(id)
    WHERE ${ELIGIBLE} AND ${ENGINE_SQL}
      AND (SELECT COUNT(*) FROM cax_auto_generation WHERE day=? AND (generated=1 OR lease_until>?))<${LIMIT_SQL}
    ORDER BY d.published_at DESC,r.id ASC LIMIT 1
    ON CONFLICT(id) DO UPDATE SET attempts=attempts+1,token=excluded.token,lease_until=excluded.lease_until
    RETURNING id`).bind(day,token,Math.min(resetAt,now+LEASE_MS),start,now,now,day,now).first();
  return reserved?{id:reserved.id,token,day,resetAt}:null;
}

export async function finishAutomatic(db,reservation,article,now=Date.now()){
  const {id,token,day,resetAt}=reservation;
  const insert=db.prepare(`INSERT OR IGNORE INTO articles (id,slug,title,description,category,body,mcqs,source)
    SELECT ?,?,?,?,?,?,?,? FROM cax_auto_generation
    WHERE id=? AND token=? AND generated=0 AND lease_until>? AND ?<?
      AND ${ENGINE_SQL} AND (SELECT COUNT(*) FROM cax_auto_generation WHERE day=? AND generated=1)<${LIMIT_SQL}
      AND EXISTS (SELECT 1 FROM releases WHERE id=? AND status='new')`)
    .bind(id,...article,id,token,now,now,resetAt,day,id);
  const [result]=await db.batch([
    insert,
    db.prepare('UPDATE cax_auto_generation SET generated=1,lease_until=0 WHERE id=? AND token=? AND changes()=1').bind(id,token),
    db.prepare("UPDATE releases SET status='generated',url=? WHERE id=? AND changes()=1").bind(article.at(-1),id),
    db.prepare("INSERT INTO logs(message) SELECT ? WHERE changes()=1").bind('Automatic generation: '+id)
  ]);
  return result.meta.changes===1;
}

export async function releaseAutomatic(db,{id,token}){
  await db.prepare('UPDATE cax_auto_generation SET lease_until=0 WHERE id=? AND token=? AND generated=0').bind(id,token).run();
}
