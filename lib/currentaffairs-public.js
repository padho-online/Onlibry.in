import { categoryFromPath, categoryOf } from './currentaffairs-categories.js';
import {readFile} from 'node:fs/promises';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const base='https://onlibry.in/current-affairs';
function publishedImage(article) {
  if (!article) return null;
  try {
    const images = Array.isArray(article.images) ? article.images : JSON.parse(article.images || '[]');
    for (const source of images) {
      try {
        const url = new URL(source);
        if (url.protocol === 'https:' && !url.username && !url.password && !url.port &&
            ['pib.gov.in', 'www.pib.gov.in', 'static.pib.gov.in'].includes(url.hostname)) return url.href;
      } catch {
        continue;
      }
    }
  } catch {
    return null;
  }
  return null;
}
export default async function handler(req,res){try{if(!['GET','HEAD'].includes(req.method))return res.status(405).end();const path=String(req.query.path||'').replace(/\/$/,'');
if(path==='pdf'||path==='quiz')return res.redirect(301,'/current-affairs');
const endpoint=new URL('/public',req.currentAffairsOrigin || process.env.CAX_WORKER_URL);
const json=req.query.format==='json';
const articlePath=path.startsWith('article/');
const rawSlug=json?req.query.slug:articlePath?path.slice('article/'.length):'';
const slug=typeof rawSlug==='string'?rawSlug:'';
if(json&&req.query.recent)endpoint.searchParams.set('recent',String(req.query.recent));
else if(slug)endpoint.searchParams.set('slug',slug);
else if(!json||req.query.view==='listing')endpoint.searchParams.set('view','listing');
const r=await (req.fetchPublic || fetch)(endpoint,{signal:AbortSignal.timeout(10000)});
if(!r.ok&&!(slug&&r.status===404))throw Error('Worker unavailable');
const payload=await r.json();
// The previous Worker returns an array for every /public query. Accept that
// response until the D1 migration and replacement Worker have been deployed.
const data=slug&&Array.isArray(payload)?payload.find(article=>article.slug===slug)??null:payload;
const statusCode=slug&&!data?404:r.status;
res.setHeader('Cache-Control',slug?'no-store':'public, s-maxage=30');
if(json){
  if(req.query.recent&&Array.isArray(data)){
    const limit=Math.max(1,Math.min(25,Math.trunc(Number(req.query.recent)||10)));
    return res.json(data.slice(0,limit).map(({id,slug,title,published,images})=>({id,slug,title,published,images})));
  }
  if(req.query.view==='listing'&&Array.isArray(data))
    return res.json(data.map(({id,slug,title,description,category,published,images})=>({id,slug,title,description,category,published,images})));
  return res.status(statusCode).json(data);
}
const rows=slug?(data?[data]:[]):data;
if(path==='sitemap.xml'){res.setHeader('Content-Type','application/xml');return res.send('<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+[base,...rows.map(a=>base+'/article/'+encodeURIComponent(a.slug))].map(u=>'<url><loc>'+esc(u)+'</loc></url>').join('')+'</urlset>');}const a=articlePath?rows[0]:null;const category=categoryFromPath(path,rows);const listing=category?rows.filter(row=>categoryOf(row.category)===category):rows;const valid=!!a||['','articles','daily','weekly','monthly','schemes','reports'].includes(path)||!!category;const status=valid?200:404;const title=a?.title||category||(valid?'Current Affairs':'Page not found');const desc=a?.description||'Exam-focused current affairs from official PIB releases.';const canonical=base+(category?'/category/'+encodeURIComponent(category):path?'/'+path:'');const host=process.env.VERCEL_URL;const origin=host?'https://'+host:'https://onlibry.in';const template=req.loadRenderTemplate?await req.loadRenderTemplate():await readFile(process.cwd()+'/dist/renderx-template.html','utf8').catch(async()=>{const t=await fetch(origin+'/renderx-template.html',{signal:AbortSignal.timeout(8000),headers:process.env.VERCEL_AUTOMATION_BYPASS_SECRET?{'x-vercel-protection-bypass':process.env.VERCEL_AUTOMATION_BYPASS_SECRET}:{}});if(!t.ok)throw Error('Template unavailable');return t.text()});if(!template.includes('<!-- RENDERX_HEAD -->')||!template.includes('<div id="root"></div>'))throw Error('Template markers missing');const image=publishedImage(a);const schema=a?'<script type="application/ld+json">'+JSON.stringify({'@context':'https://schema.org','@type':'Article',headline:a.title,description:a.description,...(image?{image}:{}),mainEntityOfPage:canonical,publisher:{'@type':'Organization',name:'Onlibry'},datePublished:a.published?.replace(' ','T')+'Z',dateModified:a.updated?.replace(' ','T')+'Z'}).replace(/</g,'\\u003c')+'</script>':'';const meta='<title data-renderx>'+esc(title)+' | Onlibry</title><meta data-renderx name="description" content="'+esc(desc)+'"><link data-renderx rel="canonical" href="'+esc(canonical)+'"><meta data-renderx property="og:title" content="'+esc(title)+'"><meta data-renderx property="og:description" content="'+esc(desc)+'">'+(image?'<meta data-renderx property="og:image" content="'+esc(image)+'">':'')+(status===404||(!a&&(!rows.length||(!category&&path!=='')) )?'<meta name="robots" content="noindex">':'')+schema;const body='<main><h1>'+esc(title)+'</h1><p>'+esc(desc)+'</p>'+(image?'<img src="'+esc(image)+'" alt="'+esc(title)+'">':'')+(a?a.body.split('\n').filter(Boolean).map(x=>/^## /.test(x)?'<h2>'+esc(x.slice(3))+'</h2>':'<p>'+esc(x)+'</p>').join('')+'<a href="https://www.pib.gov.in/PressReleasePage.aspx?PRID='+encodeURIComponent(a.id)+'&amp;lang=1&amp;reg=1">Official PIB source</a>':valid?listing.map(x=>'<p><a href="/current-affairs/article/'+encodeURIComponent(x.slug)+'">'+esc(x.title)+'</a></p>').join(''):'')+'</main>';res.setHeader('Content-Type','text/html; charset=utf-8');return res.status(status).send(template.replace('<!-- RENDERX_HEAD -->',()=>meta).replace('<div id="root"></div>',()=>'<div id="root">'+body+'</div>'));}catch(e){res.setHeader('Cache-Control','no-store');return res.status(503).send('Current Affairs temporarily unavailable');}}
