const DAY_MS=86400000;
const IST_OFFSET=19800000;
export const DEFAULT_GENERATION_TIME='17:00';
export const DEFAULT_DAILY_LIMIT=10;
export const MAX_ATTEMPTS=3;
const LEASE_MS=10*60000;
const BATCH_MINUTES=14;
const LAST_RUN_KEY='daily_generation_last_run';
const MONTHS='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const LIMIT_SQL=`CAST(COALESCE((SELECT value FROM settings WHERE key='daily_generation_limit'),'${DEFAULT_DAILY_LIMIT}') AS INTEGER)`;
const ENGINE_SQL="(SELECT value FROM settings WHERE key='engine')='true'";
const ELIGIBLE=`r.status='new' AND a.id IS NULL AND d.published_at>=? AND d.published_at<=?
  AND (g.id IS NULL OR (g.generated=0 AND g.lease_until<=? AND g.attempts<${MAX_ATTEMPTS}))`;

export function istWindow(now=Date.now()){
  const day=new Date(now+IST_OFFSET).toISOString().slice(0,10);
  const start=Date.parse(day+'T00:00:00+05:30');
  return {day,start,resetAt:start+DAY_MS};
}

export function generationTime(value){
  if(value===undefined||value===null||value==='')return DEFAULT_GENERATION_TIME;
  const match=String(value).trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if(!match)throw Error('Daily Article Generation Time must be HH:MM in IST');
  return match[1].padStart(2,'0')+':'+match[2];
}

export function generationOffset(value){
  const [hour,minute]=generationTime(value).split(':').map(Number);
  return (hour*60+minute)*60000;
}

export function generationBatch(scheduledTime,now=Date.now(),time=DEFAULT_GENERATION_TIME){
  const {start}=istWindow(scheduledTime);
  const runAt=start+generationOffset(time);
  const cutoff=runAt+BATCH_MINUTES*60000;
  // The first cron tick at or after the configured time opens the batch, so
  // any HH:MM setting works even when it is not on the cron grid.
  return scheduledTime>=runAt&&scheduledTime<cutoff&&now>=runAt&&now<cutoff?{runAt,cutoff}:null;
}

// A later tick on the same IST day may recover a batch that the Worker missed.
export function missedGenerationBatch(scheduledTime,now=Date.now(),time=DEFAULT_GENERATION_TIME){
  const {start,resetAt}=istWindow(scheduledTime);
  const runAt=start+generationOffset(time);
  return now>=runAt&&now<resetAt?{runAt,cutoff:resetAt,missed:true}:null;
}

function postedParts(html){
  const posted=html.match(/<div\b[^>]*\bid\s*=\s*['"]PrDateTime['"][^>]*>([\s\S]*?)<\/div>/i);
  const header=posted?.[1]??html.split(/<div\b[^>]*\bid\s*=\s*['"]pibReleaseBody['"]/i)[0];
  const plain=header.replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ');
  const match=plain.match(/\bPosted\s+on\s*:?\s*-?\s*(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})(?:\s+(\d{1,2}):(\d{2})\s*(AM|PM))?/i);
  if(!match)return null;
  const [,date,month,year,hour,minute,period]=match;
  const monthIndex=MONTHS.findIndex(value=>value.toLowerCase()===month.slice(0,3).toLowerCase());
  if(monthIndex<0||+date<1||+date>31)return null;
  if(hour!==undefined&&(+hour<1||+hour>12||+minute>59))return null;
  return {date,monthIndex,year,hour,minute,period};
}

function postedTimestamp(parts){
  const {date,monthIndex,year,hour,minute,period}=parts;
  const hours=hour===undefined?0:(+hour%12)+(period.toUpperCase()==='PM'?12:0);
  const minutes=hour===undefined?0:+minute;
  const local=Date.UTC(+year,monthIndex,+date,hours,minutes);
  return new Date(local).getUTCDate()===+date?local-IST_OFFSET:null;
}

// Date-only PIB headers still establish same-day eligibility and ordering.
export function pibPublicationDate(html){
  const parts=postedParts(html);
  return parts?postedTimestamp(parts):null;
}

export function pibPublicationTime(html){
  const parts=postedParts(html);
  return parts&&parts.hour!==undefined?postedTimestamp(parts):null;
}

export function dailyLimit(value){
  if(!/^(0|[1-9]\d*)$/.test(String(value))||!Number.isSafeInteger(Number(value)))
    throw Error('Daily Article Generation Limit must be a non-negative integer');
  return Number(value);
}

export async function batchCompleted(db,day){
  const row=await db.prepare('SELECT value FROM settings WHERE key=?').bind(LAST_RUN_KEY).first();
  return row?.value===day;
}

export async function markBatchCompleted(db,day){
  await db.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .bind(LAST_RUN_KEY,day).run();
}

export async function hasEligible(db,now=Date.now()){
  const {start}=istWindow(now);
  const row=await db.prepare(`SELECT r.id FROM cax_release_dates d JOIN releases r USING(id)
    LEFT JOIN articles a USING(id) LEFT JOIN cax_auto_generation g USING(id)
    WHERE ${ELIGIBLE} LIMIT 1`).bind(start,now,now).first();
  return Boolean(row);
}

export async function generationStatus(db,settings,now=Date.now()){
  const {day,start,resetAt}=istWindow(now);
  const limit=dailyLimit(settings.daily_generation_limit??DEFAULT_DAILY_LIMIT);
  let time=DEFAULT_GENERATION_TIME;
  try{time=generationTime(settings.daily_generation_time);}catch{/* Keep the automation status readable. */}
  const counts=await db.prepare(`SELECT
    COALESCE(SUM(generated),0) AS generated,
    COALESCE(SUM(generated=0 AND lease_until>?),0) AS active
    FROM cax_auto_generation WHERE day=?`).bind(now,day).first();
  const candidate=await db.prepare(`SELECT r.id FROM cax_release_dates d JOIN releases r USING(id)
    LEFT JOIN articles a USING(id) LEFT JOIN cax_auto_generation g USING(id)
    WHERE ${ELIGIBLE} LIMIT 1`).bind(start,now,now).first();
  const remaining=Math.max(0,limit-counts.generated);
  const runAt=start+generationOffset(time);
  const status=settings.engine!=='true'||limit===0?'Automatic generation paused':
    counts.active?'Generating':remaining===0?'Daily limit reached':now<runAt?`Waiting for the ${time} IST batch`:
    candidate?'Daily batch in progress':'Waiting for the next eligible release';
  return {limit,generated:counts.generated,remaining,resetAt,runAt,time,status};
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

export async function releaseAutomatic(db,{id,token},now=Date.now()){
  await db.prepare('UPDATE cax_auto_generation SET lease_until=0 WHERE id=? AND token=? AND generated=0').bind(id,token).run();
  // The third failed reservation is terminal until an admin retries the release.
  // The existing "ignored" bucket keeps the admin Retry control usable.
  const failed=await db.prepare(`UPDATE releases SET status='ignored' WHERE id=? AND status='new'
    AND EXISTS (SELECT 1 FROM cax_auto_generation WHERE id=? AND generated=0 AND attempts>=?)`)
    .bind(id,id,MAX_ATTEMPTS).run();
  if(failed.meta?.changes)
    await db.prepare('INSERT INTO logs(message) VALUES(?)')
      .bind('Automatic generation failed after '+MAX_ATTEMPTS+' attempts: '+id).run();
}

export async function resetAutomatic(db,id){
  await db.batch([
    db.prepare("UPDATE releases SET status='new' WHERE id=? AND status IN ('ignored','failed')").bind(id),
    db.prepare('DELETE FROM cax_auto_generation WHERE id=? AND generated=0').bind(id)
  ]);
}
