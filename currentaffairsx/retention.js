import {istWindow,pibPublicationTime} from './daily-generation.js';

const DAY=86400000;
const BATCH_SIZE=100;
const numericId=id=>typeof id==='string'&&/^\d{1,20}$/.test(id);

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
        date=pibPublicationTime(await fetchPIB('https://www.pib.gov.in/PressReleasePage.aspx?PRID='+id+'&lang=1&reg=1'));
      }catch{/* Retry only the source timestamp lookup. */}
    }
    if(date&&date<=now){
      await db.prepare('INSERT OR IGNORE INTO cax_release_dates(id,published_at) SELECT id,? FROM releases WHERE id=?')
        .bind(date,id).run();
    }else{
      await db.prepare('UPDATE cax_date_checks SET attempts=attempts+1,next_at=? WHERE id=? AND attempts=?')
        .bind(now+DAY*2**attempts,id,attempts).run();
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
  const eligible='SELECT id FROM cax_expired_release_ids WHERE id IN (SELECT value FROM json_each(?))';
  const ownedTables=['versions:article_id','release_images:id','cax_auto_generation:id','cax_date_checks:id',
    'articles:id','releases:id','cax_release_dates:id'];
  const [marks]=await db.batch([
    db.prepare('INSERT OR IGNORE INTO cax_expired_release_ids(id) SELECT id FROM cax_release_dates WHERE published_at<? AND id IN (SELECT value FROM json_each(?))')
      .bind(cutoff,ids),
    ...ownedTables.map(entry=>{
      const [table,key]=entry.split(':');
      return db.prepare('DELETE FROM '+table+' WHERE '+key+' IN ('+eligible+')').bind(ids);
    })
  ]);
  if(marks.meta.changes>0)
    await db.prepare('INSERT INTO logs(message) VALUES(?)').bind('Retention removed '+marks.meta.changes+' expired source releases').run();
  return marks.meta.changes;
}
