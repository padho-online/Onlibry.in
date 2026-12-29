import { catalogCategories, publicCollections, publicExams, publicFiles } from '../lib/public-catalog-seo.js';
import { categories as caxCategories, ALL_CATEGORIES } from '../lib/currentaffairs-categories.js';
import { examDetailUrl, recentExamUpdates } from '../src/services/examFetchService.js';
import { universityNoticeRecords } from '../lib/university-notice-seo.js';
const DOMAIN='https://onlibry.in';
const namespace='http://www.sitemaps.org/schemas/sitemap/0.9';
const pages=['/','/pricing','/files','/folders','/mock-tests','/quizzes','/blog','/exam-updates','/notifications','/info','/current-affairs'];
const sections=['pages','blogs','current-affairs','images','exams','files','categories'];
const reserved=new Set(['dashboard','create','edit','admin','login']);
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));

function date(value){
  if(!value)return '';
  const utc=typeof value==='string'&&/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value)?
    value.replace(' ','T')+'Z':value;
  const parsed=new Date(utc);
  return Number.isFinite(parsed.getTime())?parsed.toISOString():'';
}

async function feed(base,path,fetchPublic){
  const url=new URL(path,base);
  if(url.protocol!=='https:'||url.username||url.password||url.port)throw Error('Invalid public feed configuration');
  const response=await fetchPublic(url,{redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error('Public feed status '+response.status);
  return response.json();
}

function image(value){
  try{
    const url=new URL(value);
    if(url.protocol!=='https:'||url.username||url.password||url.port)return null;
    const publicHost=['cdn.onlibry.in','res.cloudinary.com','pib.gov.in','www.pib.gov.in','static.pib.gov.in'].includes(url.hostname);
    if(!publicHost||/\/(?:private|authenticated|onlibry-instagram|instagram(?:-\w+)?|carousel(?:-\w+)?|temp|tmp)\//i.test(url.pathname))return null;
    return url.href;
  }catch{return null;}
}

function imagesFor(post){
  let source=post.images;
  if(typeof source==='string'){
    try{source=JSON.parse(source);}catch{source=[];}
  }
  return [...new Set([post.og_image,...(Array.isArray(source)?source:[])].map(image).filter(Boolean))];
}

function posts(rows,prefix){
  if(!Array.isArray(rows))throw Error('Invalid public feed');
  const seen=new Set();
  return rows.flatMap(post=>{
    if(typeof post.slug!=='string'||!/^[a-z0-9_-]+$/i.test(post.slug)||reserved.has(post.slug.toLowerCase())||seen.has(post.slug))return [];
    seen.add(post.slug);
    return [{path:prefix+encodeURIComponent(post.slug),modified:date(post.updated_at||post.updated)||date(post.published_at||post.published),images:imagesFor(post)}];
  });
}

async function blog(req,fetchPublic){
  const data=await feed(req.blogOrigin || process.env.VITE_BLOG_API_URL,'/api/sitemap',fetchPublic);
  if(data.success!==true)throw Error('Blog sitemap unavailable');
  return posts(data.posts,'/blog/');
}
async function currentAffairs(req,fetchPublic){
  const base=req.currentAffairsOrigin || process.env.CAX_WORKER_URL;
  if(!base)throw Error('Current affairs feed is not configured');
  const rows=[];
  const categorySet=new Set();
  let afterPublished='',afterId='';
  for(let pages=0;pages<100;pages++){
    const url=new URL('/public',base);
    url.searchParams.set('view','sitemap');
    url.searchParams.set('limit','1000');
    if(afterPublished){url.searchParams.set('afterPublished',afterPublished);url.searchParams.set('afterId',afterId);}
    if(url.protocol!=='https:'||url.username||url.password||url.port)throw Error('Invalid public feed configuration');
    const response=await fetchPublic(url,{redirect:'error',signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw Error('Public feed status '+response.status);
    const payload=await response.json();
    if(Array.isArray(payload)){
      // Mixed-version fallback while a previous Worker is still deployed.
      rows.push(...payload);
      break;
    }
    if(!payload||payload.success!==true||!Array.isArray(payload.items))throw Error('Invalid current affairs sitemap feed');
    rows.push(...payload.items);
    if(Array.isArray(payload.categories))for(const category of payload.categories)if(typeof category==='string'&&category)categorySet.add(category);
    const next=payload.next;
    if(!next)break;
    if(typeof next.published!=='string'||typeof next.id!=='string')throw Error('Invalid current affairs sitemap cursor');
    if(next.published===afterPublished&&next.id===afterId)throw Error('Current affairs sitemap cursor did not advance');
    afterPublished=next.published;afterId=next.id;
  }
  if(!categorySet.size)for(const category of ALL_CATEGORIES)categorySet.add(category);
  return [...posts(rows,'/current-affairs/article/'), ...[...categorySet].map(category=>({
    path:'/current-affairs/category/'+encodeURIComponent(category),images:[]
  }))];
}

function urlset(entries,includeImages){
  if(entries.length>50000)throw Error('Sitemap URL limit exceeded');
  const items=entries.map(({path,modified,images})=>'<url><loc>'+escape(DOMAIN+path)+'</loc>'+
    (modified?'<lastmod>'+modified+'</lastmod>':'')+
    (includeImages?images.map(url=>'<image:image><image:loc>'+escape(url)+'</image:loc></image:image>').join(''):'')+'</url>');
  return '<urlset xmlns="'+namespace+'"'+(includeImages?' xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"':'')+'>'+items.join('\n')+'</urlset>';
}

export default async function handler(req,res){
  if(!['GET','HEAD'].includes(req.method))return res.status(405).end();
  try{
    const section=req.query?.section;
    const fetchPublic=req.fetchPublic || fetch;
    let xml;
    if(!section){
      const available = [...sections];
      if (req.bookSitemap) available.push('books');
      if (req.universityNotices) available.push('exam-updates');
      xml='<sitemapindex xmlns="'+namespace+'">'+available.map(name=>'<sitemap><loc>'+DOMAIN+'/sitemap-'+name+'.xml</loc></sitemap>').join('')+'</sitemapindex>';
    }else if(section==='pages')xml=urlset((req.bookSitemap ? [...pages,'/books'] : pages).map(path=>({path})),false);
    else if(section==='books' && req.bookSitemap) xml=urlset((await req.bookSitemap()).map(row=>({path:row.path,modified:date(row.updated)})),false);
    else if(section==='exam-updates' && req.universityNotices) {
      const notices = recentExamUpdates(universityNoticeRecords(await req.universityNotices()));
      xml=urlset(notices.map(notice=>({path:examDetailUrl(notice)})),false);
    }
    else if(section==='blogs')xml=urlset(await blog(req,fetchPublic),false);
    else if(section==='current-affairs')xml=urlset(await currentAffairs(req,fetchPublic),false);
    else if(section==='images')xml=urlset((await Promise.all([blog(req,fetchPublic),currentAffairs(req,fetchPublic)])).flat().filter(row=>row.images.length),true);
    else if(section==='exams'||section==='files'){
      const rows=section==='exams'?await publicExams(fetchPublic):(await Promise.all([publicFiles(undefined,fetchPublic),publicCollections(fetchPublic)])).flat();
      xml=urlset(rows.map(row=>({path:row.path,modified:date(row.updated)})),false);
    }else if(section==='categories'){
      const rows=(await Promise.all([publicExams(fetchPublic),publicFiles(undefined,fetchPublic)])).flat();
      xml=urlset(catalogCategories(rows),false);
    }
    else return res.status(404).end();
    if(Buffer.byteLength(xml)>50*1024*1024)throw Error('Sitemap size limit exceeded');
    res.setHeader('Content-Type','application/xml; charset=utf-8');
    res.setHeader('Cache-Control','public, s-maxage=120, stale-while-revalidate=30');
    return res.status(200).send('<?xml version="1.0" encoding="UTF-8"?>\n'+xml);
  }catch(error){
    console.error('SitemapX:',error.message);
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Retry-After','120');
    return res.status(503).send('Sitemap temporarily unavailable');
  }
}
