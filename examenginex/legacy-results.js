const checksum=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data))),byte=>byte.toString(16).padStart(2,'0')).join('');
const normalize=(object)=>{
  if(Array.isArray(object))return object.map(normalize);
  if(object&&typeof object==='object')return Object.fromEntries(Object.keys(object).sort().map(key=>[key,normalize(object[key])]));
  return object;
};
const optional=(value,max)=>value==null||typeof value==='string'&&value.length<=max;
export async function importLegacyResults(db,input){
  if(!Array.isArray(input?.rows)||!input.rows.length||input.rows.length>30)return {status:400,error:'Send 1–30 legacy result rows'};
  const states=[];
  const rows=await Promise.all(input.rows.map(async row=>{
    if(typeof row?.sourceId!=='string'||!row.sourceId.trim()||row.sourceId.length>200||
      !['mock','quiz'].includes(row.kind)||!optional(row.paperId,180)||!optional(row.userId,180)||!optional(row.loggedAt,100)||
      !row.original||typeof row.original!=='object'||Array.isArray(row.original))return null;
    const original=JSON.stringify(normalize(row.original));
    if(original.length>20000)return null;
    const identity={kind:row.kind,paperId:row.paperId??null,userId:row.userId??null,loggedAt:row.loggedAt??null,original};
    return {...identity,sourceId:row.sourceId,hash:await checksum(JSON.stringify(identity))};
  }));
  if(rows.includes(null)||new Set(rows.map(r=>r.sourceId)).size!==rows.length)return {status:400,error:'Invalid or duplicate historical rows'};
  if(input.apply===true)await db.batch(rows.map(r=>db.prepare(`INSERT INTO exam_legacy_results(source_id,kind,legacy_paper_id,user_id,logged_at,original,source_checksum)
    VALUES (?,?,?,?,?,?,?) ON CONFLICT(source_id) DO NOTHING`).bind(r.sourceId,r.kind,r.paperId,r.userId,r.loggedAt,r.original,r.hash)));
  const {results}=await db.prepare('SELECT source_id,source_checksum FROM exam_legacy_results WHERE source_id IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify(rows.map(r=>r.sourceId))).all();
  const hashes=new Map(results.map(r=>[r.source_id,r.source_checksum]));
  for(const row of rows)states.push({sourceId:row.sourceId,state:!hashes.has(row.sourceId)?'new':hashes.get(row.sourceId)===row.hash?'matched':'conflict'});
  return {status:states.some(r=>r.state==='conflict')?409:200,applied:input.apply===true,rows:states};
}
