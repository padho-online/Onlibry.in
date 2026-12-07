const cache=new Map();
async function readSheet(kind,fresh){
  const old=cache.get(kind);
  if(old&&(!old.done||(!fresh&&old.until>Date.now())))return old.promise;
  const entry={done:false};
  entry.promise=(async()=>{
    const url=new URL(process.env.VITE_SHEET_API_URL);
    if(kind==='folders')url.searchParams.set('action','getFolders');else url.searchParams.set('admin','true');
    const response=await fetch(url,{signal:AbortSignal.timeout(20000)});
    if(!response.ok)throw Error('Sheet unavailable');
    const data=await response.json();
    if(!data.success||!Array.isArray(data[kind]))throw Error('Unexpected sheet response');
    entry.done=true;entry.until=Date.now()+60000;
    return data[kind];
  })().catch(error=>{if(cache.get(kind)===entry)cache.delete(kind);throw error;});
  cache.set(kind,entry);return entry.promise;
}

function folderListing(rows,path,search){
  const tree=new Map();
  let files=0,folders=0;
  const exact=search.toLowerCase().startsWith('exact:');
  const terms=(exact?search.slice(6):search).trim().toLowerCase().split(/\s+/).filter(Boolean);
  for(const raw of rows){
    const levels=[];
    for(let i=1;i<=10;i++){const level=String(raw['level'+i]||'').trim();if(!level)break;levels.push(level);}
    const text=levels.join(' ').toLowerCase();
    if(terms.length&&!(exact?terms.every(w=>text.includes(w)):terms.some(w=>text.includes(w))))continue;
    let children=tree;
    levels.forEach((name,i)=>{
      const leaf=i===levels.length-1;
      if(!children.has(name)){children.set(name,{name,link:leaf?raw.link||'':'',children:new Map()});if(leaf)files++;else folders++;}
      else if(!leaf&&!children.get(name).children.size&&children.get(name).leaf){files--;folders++;}
      const node=children.get(name);node.leaf=leaf&&!node.children.size;children=node.children;
    });
  }
  let children=tree;
  for(const segment of path)children=children.get(segment)?.children||new Map();
  return {items:[...children.values()].map(({name,link,children})=>({name,link,isLeaf:!children.size})),stats:{fileCount:files,folderCount:folders}};
}

export async function catalog(req,res){
  res.setHeader('Cache-Control','private, no-store');
  if(req.method!=='GET')return res.status(405).end();
  try{
    const q=String(req.query.search||'').slice(0,500);
    if(req.query.kind==='folders'){
      const path=JSON.parse(req.query.path||'[]');
      if(!Array.isArray(path)||path.length>10||path.some(s=>typeof s!=='string'))return res.status(400).end();
      return res.json(folderListing(await readSheet('folders',false),path,q));
    }
    if(req.query.kind!=='files')return res.status(400).end();
    const token=req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if(!token)return res.status(401).end();
    const {auth,firestore}=await import('./firebase-admin.js');
    const who=await auth.verifyIdToken(token,true).catch(()=>null);
    if(!who)return res.status(401).end();
    if((await firestore.collection('users').doc(who.uid).get()).get('isAdmin')!==true)return res.status(403).end();
    const rows=await readSheet('files',req.query.fresh==='1');
    const filtered=rows.filter(r=>String(r.name||'').toLowerCase().includes(q.toLowerCase()));
    const pages=Math.max(1,Math.ceil(filtered.length/25));
    const page=Math.max(1,Math.min(pages,Number.parseInt(req.query.page,10)||1));
    return res.json({items:filtered.slice((page-1)*25,page*25),page,pages,stats:{
      total:rows.length,visible:rows.filter(f=>f.showOnWebsite).length,premium:rows.filter(f=>f.isPremium).length
    }});
  }catch{return res.status(502).json({error:'Catalog is unavailable'});}
}
