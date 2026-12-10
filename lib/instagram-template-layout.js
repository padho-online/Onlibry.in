import {richCarouselPlan} from './instagram-rich-carousel.js';
import {carouselPlan,sectionVisibility,slideForEntry,visibleSlide} from './instagram-section-plan.js';
import {categories,HEIGHT,WIDTH,paintSlide} from './instagram-template.js';

export async function renderNumberedSlide({slide,data}, number, total, image, createCanvas) {
  const canvas=createCanvas(WIDTH,HEIGHT);
  await paintSlide(canvas.getContext('2d'),slide,{...data,slide_number:number,total_slides:total},image);
  return canvas;
}

export async function renderTemplate(pack, record, {sections=[],pages=[],richSections,onRecipe}={}, {createCanvas,loadImage}) {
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
    if (!assets.has(url)) assets.set(url,loadImage(url));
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
    slides.push(await renderNumberedSlide({slide,data:values},i+1,plan.length,image,createCanvas));
  }
  return slides;
}
