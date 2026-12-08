import {carouselPlan,visibleSlide} from './instagram-section-plan.js';
import {createCanvas,loadImage} from '@napi-rs/canvas';
import {categories,HEIGHT,WIDTH,paintSlide,templateImageUrl} from './instagram-template.js';

async function cloudImage(url,logo) {
  if (url==='onlibry-logo') return logo;
  const u=templateImageUrl(url);
  if(!u)throw Error('Image host is unsupported');
  const response=await fetch(u,{redirect:'error',signal:AbortSignal.timeout(10000)});
  if (!response.ok||!response.headers.get('content-type')?.match(/^image\/(png|jpeg|webp|gif)(;|$)/i)) throw Error('Template image is unavailable');
  const chunks=[];
  let length=0;
  for await (const chunk of response.body) {
    length+=chunk.length;
    if (length>5000000) throw Error('Template image exceeds 5 MB');
    chunks.push(chunk);
  }
  return loadImage(Buffer.concat(chunks));
}

export async function renderNumberedSlide({slide,data}, number, total, image) {
  const canvas=createCanvas(WIDTH,HEIGHT);
  await paintSlide(canvas.getContext('2d'),slide,{...data,slide_number:number,total_slides:total},image);
  return canvas;
}

export function renderSavedSlide(recipe, number, total, logo) {
  return renderNumberedSlide(recipe,number,total,url=>cloudImage(url,logo));
}

export async function renderTemplate(pack, record, {sections=[],pages=[],logo,onRecipe}={}) {
  const data={
    title:record.title, description:record.description, category:categories[record.category]||categories[record.kind]||categories.manual,
    date:record.published, source:record.source, vacancies:record.vacancies, last_date:record.last_date,
    organization:record.organization||record.university, article_image:record.article_image,
    article_featured_image:record.article_featured_image,article_thumbnail:record.article_thumbnail,
    article_original_image:record.article_original_image,pib_image:record.pib_image,
    website:'onlibry.in',logo:'onlibry-logo',qr_code:''
  };
  const plan=carouselPlan(pack,sections,pages);
  const assets=new Map();
  function image(url) {
    if (!assets.has(url)) assets.set(url,cloudImage(url,logo));
    return assets.get(url);
  }
  const slides=[];
  for (const [i,item] of plan.entries()) {
    if (item.type==='page') { slides.push(item.page); onRecipe?.(null); continue; }
    const slide=visibleSlide(pack.slides[item.role],pack.visibility);
    const values={...data,heading:item.heading,content:item.content};
    const changes={number:false,total:false};
    for(const layer of slide.layers){
      if(layer.hidden)continue;
      changes.number ||= /\{\{\s*slide_number\s*\}\}/.test(layer.value||'');
      changes.total ||= /\{\{\s*total_slides\s*\}\}/.test(layer.value||'');
    }
    onRecipe?.(changes.number||changes.total?JSON.parse(JSON.stringify({slide,data:values,changes,number:i+1,total:plan.length})):null);
    slides.push(await renderNumberedSlide({slide,data:values},i+1,plan.length,image));
  }
  return slides;
}

export function articleSections(input) {
  const sections=[];
  const headingRole=heading=>/eligib|qualif|age limit/i.test(heading)?'eligibility':/date|deadline/i.test(heading)?'dates':/fees?|charges?/i.test(heading)?'fees':'content';
  for (const block of input) {
    const content=String(block.content||'').replace(/\s+/g,' ').trim();
    if (!content) continue;
    let rest=content;
    while (rest.length>460) {
      const split=rest.lastIndexOf(' ',460);
      const end=split>0?split:460;
      sections.push({heading:block.heading,content:rest.slice(0,end),role:headingRole(block.heading)});
      rest=rest.slice(end).trimStart();
    }
    if (rest) sections.push({heading:block.heading,content:rest,role:headingRole(block.heading)});
  }
  return sections;
}
