import {istWindow,pibPublicationDate,pibPublicationTime} from './daily-generation.js';

const DAY=86400000;
const BATCH_SIZE=100;
export const discoveredCutoff=(now=Date.now())=>now-3*DAY;
export const discoveredDateSQL="COALESCE(d.published_at,unixepoch(r.created)*1000)";
const numericId=id=>typeof id==='string'&&/^\d{1,20}$/.test(id);
const ownedTables=['versions:article_id','release_images:id','cax_auto_generation:id','cax_date_checks:id',
  'articles:id','releases:id','cax_release_dates:id'];

function purgeStatements(db,ids){
  const eligible='SELECT id FROM cax_expired_release_ids WHERE id IN (SELECT value FROM json_each(?))';
  return ownedTables.map(entry=>{
    const [table,key]=entry.split(':');
    return db.prepare('DELETE FROM '+table+' WHERE '+key+' IN ('+eligible+')').bind(ids);
  });
}

export async function deleteUnpublishedRelease(db,id,now=Date.now()){
  if(!numericId(id))throw Error('Invalid release');
  const {images}=await db.prepare("SELECT COALESCE((SELECT images FROM release_images WHERE id=?),'[]') AS images").bind(id).first();
  const references=JSON.parse(images);
  if(!Array.isArray(references)||references.some(value=>{
    try{
      const url=new URL(value);
      return url.protocol!=='https:'||!['pib.gov.in','www.pib.gov.in','static.pib.gov.in'].includes(url.hostname);
    }catch{return true;}
  }))throw Error('Review attached media before deletion');
  const [marked]=await db.batch([
    db.prepare(`INSERT OR IGNORE INTO cax_expired_release_ids(id)
      SELECT r.id FROM releases r LEFT JOIN articles a USING(id) LEFT JOIN cax_auto_generation g USING(id)
      WHERE r.id=? AND (a.id IS NULL OR a.status='draft')
        AND COALESCE(g.lease_until,0)<=?
        AND COALESCE((SELECT images FROM release_images WHERE id=r.id),'[]')=?`).bind(id,now,images),
    ...purgeStatements(db,JSON.stringify([id]))
  ]);
  if(!marked.meta.changes&&!(await db.prepare('SELECT id FROM cax_expired_release_ids WHERE id=?').bind(id).first()))
    throw Error('This release is published, under review, or being generated');
  return true;
}

export function retentionCutoff(now=Date.now()){
  const [year,month,date]=istWindow(now).day.split('-').map(Number);
  const target=new Date(Date.UTC(year,month-7,1));
  const daysInTarget=new Date(Date.UTC(target.getUTCFullYear(),target.getUTCMonth()+1,0)).getUTCDate();
  target.setUTCDate(Math.min(date,daysInTarget));
  return Date.parse(target.toISOString().slice(0,10)+'T00:00:00+05:30');
}

export async function reviewSourceDates(db,fetchPIB,now=Date.now()){
  const {results}=await db.prepare('SELECT id,attempts FROM cax_date_checks WHERE attempts<3 AND next_at<=? ORDER BY next_at,id LIMIT 4').bind(now).all();
  await Promise.all(results.map(async ({id,attempts})=>{
    let date=null;
    if(numericId(id)){
      try{
        const html=await fetchPIB('https://www.pib.gov.in/PressReleasePage.aspx?PRID='+id+'&lang=1&reg=1');
        date=pibPublicationTime(html)??pibPublicationDate(html);
      }catch{/* Retry only the source timestamp lookup. */}
    }
    if(date&&date<=now){
      await db.prepare('INSERT OR IGNORE INTO cax_release_dates(id,published_at) SELECT id,? FROM releases WHERE id=?')
        .bind(date,id).run();
    }else{
      const slowRetry=attempts>=2;
      await db.prepare('UPDATE cax_date_checks SET attempts=?,next_at=? WHERE id=? AND attempts=?')
        .bind(Math.min(2,attempts+1),now+DAY*(slowRetry?30:2**attempts),id,attempts).run();
    }
  }));
}

export async function expireCurrentAffairs(db,now=Date.now()){
  const {day}=istWindow(now);
  const state=await db.prepare('SELECT day FROM cax_retention_run WHERE id=1').first();
  if(state?.day===day)return 0;
  const cutoff=retentionCutoff(now);
  const {results}=await db.prepare('SELECT id FROM cax_release_dates WHERE published_at<? ORDER BY published_at ASC,id DESC LIMIT ?')
    .bind(cutoff,BATCH_SIZE).all();
  if(!results.length){
    await db.prepare('INSERT OR REPLACE INTO cax_retention_run(id,day) VALUES(1,?)').bind(day).run();
    return 0;
  }
  const ids=JSON.stringify(results.map(row=>row.id));
  const [marks]=await db.batch([
    db.prepare('INSERT OR IGNORE INTO cax_expired_release_ids(id) SELECT id FROM cax_release_dates WHERE published_at<? AND id IN (SELECT value FROM json_each(?))')
      .bind(cutoff,ids),
    ...purgeStatements(db,ids)
  ]);
  if(marks.meta.changes>0)
    await db.prepare('INSERT INTO logs(message) VALUES(?)').bind('Retention removed '+marks.meta.changes+' expired source releases').run();
  return marks.meta.changes;
}

export async function expireDiscoveredReleases(db,now=Date.now()){
  const query=`SELECT r.id FROM releases r
    LEFT JOIN cax_release_dates d USING(id) LEFT JOIN cax_auto_generation g USING(id)
    WHERE r.status='new' AND NOT EXISTS(SELECT 1 FROM articles a WHERE a.id=r.id)
      AND ${discoveredDateSQL}<? AND COALESCE(g.lease_until,0)<=?
    ORDER BY ${discoveredDateSQL},r.id LIMIT ?`;
  const cutoff=discoveredCutoff(now);
  const {results}=await db.prepare(query).bind(cutoff,now,BATCH_SIZE).all();
  if(!results.length)return 0;
  const ids=JSON.stringify(results.map(row=>row.id));
  const [marks]=await db.batch([
    db.prepare(`INSERT OR IGNORE INTO cax_expired_release_ids(id)
      SELECT id FROM (${query}) WHERE id IN (SELECT value FROM json_each(?))`).bind(cutoff,now,BATCH_SIZE,ids),
    ...purgeStatements(db,ids)
  ]);
  return marks.meta.changes;
}
