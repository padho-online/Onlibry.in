import {richCarouselPlan} from './instagram-rich-carousel.js';
import {carouselPlan,sectionVisibility,slideForEntry,visibleSlide} from './instagram-section-plan.js';
import {createCanvas,loadImage} from '@napi-rs/canvas';
import {categories,HEIGHT,WIDTH,paintSlide,templateImageUrl} from './instagram-template.js';

export async function loadTemplateImage(url,logo) {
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
  return renderNumberedSlide(recipe,number,total,url=>loadTemplateImage(url,logo));
}

export async function renderTemplate(pack, record, {sections=[],pages=[],richSections,logo,onRecipe}={}) {
  const data={
    title:record.title, description:record.description, category:categories[record.category]||categories[record.kind]||categories.manual,
    date:record.published, source:record.source, vacancies:record.vacancies, last_date:record.last_date,
    organization:record.organization||record.university, article_image:record.article_image,
    article_featured_image:record.article_featured_image,article_thumbnail:record.article_thumbnail,
    article_original_image:record.article_original_image,pib_image:record.pib_image,
    website:'onlibry.in',logo:'onlibry-logo',qr_code:''
  };
  const plan=richSections?richCarouselPlan(pack,richSections,data,createCanvas(1,1).getContext('2d')).plan:carouselPlan(pack,sections,pages,data);
  const assets=new Map();
  function image(url) {
    if (!assets.has(url)) assets.set(url,loadTemplateImage(url,logo));
    return assets.get(url);
  }
  const slides=[];
  for (const [i,item] of plan.entries()) {
    if (item.type==='page') { slides.push(item.page); onRecipe?.(null); continue; }
    const slide=visibleSlide(slideForEntry(pack,item),sectionVisibility(pack));
    const values={...data,heading:item.heading,content:item.content,articleBody:item.articleBody};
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
