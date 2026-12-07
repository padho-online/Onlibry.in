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

export async function renderTemplate(pack, record, {sections=[],pages=[],logo}={}) {
  const data={
    title:record.title, description:record.description, category:categories[record.category]||categories[record.kind]||categories.manual,
    date:record.published, source:record.source, vacancies:record.vacancies, last_date:record.last_date,
    organization:record.organization||record.university, article_image:record.article_image,
    article_featured_image:record.article_featured_image,article_thumbnail:record.article_thumbnail,
    article_original_image:record.article_original_image,pib_image:record.pib_image,
    website:'onlibry.in',logo:'onlibry-logo',qr_code:''
  };
  const middle=pages.length?pages:sections.map(section=>({...section,role:pack.slides[section.role]?section.role:'content'}));
  if (middle.length>pack.maxSlides-2) throw Error('Article exceeds the configured carousel slide limit');
  const plan=[{role:'cover'},...middle,{role:'closing'}];
  const assets=new Map();
  function image(url) {
    if (!assets.has(url)) assets.set(url,cloudImage(url,logo));
    return assets.get(url);
  }
  const slides=[];
  for (const [i,item] of plan.entries()) {
    if (!item.role) { slides.push(item); continue; }
    const canvas=createCanvas(WIDTH,HEIGHT);
    await paintSlide(canvas.getContext('2d'),pack.slides[item.role],{...data,
      heading:item.heading,content:item.content, slide_number:i+1,total_slides:plan.length
    },image);
    slides.push(canvas);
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
