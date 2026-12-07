export async function publicFilePage(request,db){
  const url=new URL(request.url);
  const params=url.searchParams;
  const mode=params.get('mode')||'basic';
  const page=Number(params.get('page')||1);
  const headers={'Access-Control-Allow-Origin':'*'};
  if(request.method!=='GET'||!Number.isSafeInteger(page)||page<1||page>1000000||!['exact','basic','subpage'].includes(mode)){
    return Response.json({error:'Invalid query'},{status:400,headers});
  }
  const predicates=['show_on_website = 1'],values=[];
  for(const [query,join] of [[params.get('q'),mode==='basic'?' OR ':' AND '],[params.get('nested'),' OR ']]){
    const words=[...new Set((query||'').trim().toLowerCase().split(/\s+/).filter(Boolean))];
    if(words.length>35)return Response.json({error:'Search has too many words'},{status:400,headers});
    if(words.length)predicates.push('('+words.map(()=>"instr(lower(coalesce(name,'') || ' ' || coalesce(tags,'')), ?) > 0").join(join)+')');
    values.push(...words);
  }
  const where=' WHERE '+predicates.join(' AND ');
  const fields='id,name,size,mime_type,price,is_premium,show_on_website,tags,cloudflare_key,category,created_at,updated_at,actual_file_link,website_view_link,status';
  const [count,rows]=await db.batch([
    db.prepare('SELECT COUNT(*) AS total FROM files'+where).bind(...values),
    db.prepare('SELECT '+fields+' FROM files'+where+' ORDER BY is_premium ASC,name ASC,id ASC LIMIT 20 OFFSET ?').bind(...values,(page-1)*20)
  ]);
  return Response.json({files:rows.results,total:count.results[0].total},{headers});
}
