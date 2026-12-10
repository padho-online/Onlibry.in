import {createCanvas,GlobalFonts,loadImage} from '@napi-rs/canvas';
import {createRequire} from 'node:module';
import {templateImageUrl} from './instagram-template.js';
import {renderNumberedSlide as paintNumbered,renderTemplate as paintTemplate} from './instagram-template-layout.js';
import {renderLegacyCurrentAffairs as paintLegacy} from './legacy-currentaffairs-layout.js';

const require = createRequire(import.meta.url);
for (const weight of ['Regular', 'Bold']) {
  if (!GlobalFonts.registerFromPath(require.resolve(`pdfjs-dist/standard_fonts/LiberationSans-${weight}.ttf`), 'OnlibrySans')) {
    throw Error('AutoRenderX font registration failed');
  }
}
export const templateLogo = await loadImage(require.resolve('../src/assets/logo.png'));
const validation = createCanvas(300,100).getContext('2d');
validation.font = 'bold 40px OnlibrySans';
validation.fillText('ONLIBRY',5,55);
if (!validation.getImageData(0,0,300,100).data.some((value,index) => index % 4 === 3 && value > 0)) throw Error('Font pixel validation failed');

export function renderLegacyCurrentAffairs(article) {
  return paintLegacy(article, { createCanvas, logo: templateLogo });
}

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

export function renderNumberedSlide(recipe,number,total,image){
  return paintNumbered(recipe,number,total,image,createCanvas);
}

export function renderSavedSlide(recipe, number, total, logo) {
  return renderNumberedSlide(recipe,number,total,url=>loadTemplateImage(url,logo));
}

export function renderTemplate(pack,record,options={}){
  return paintTemplate(pack,record,options,{createCanvas,loadImage:url=>loadTemplateImage(url,options.logo)});
}
