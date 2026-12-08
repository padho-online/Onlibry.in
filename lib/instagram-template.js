import {articleBodyLayer,paintArticleBody} from './instagram-rich-canvas.js';

export const WIDTH = 1080;
export const HEIGHT = 1350;
export const roles = ['cover', 'overview', 'eligibility', 'dates', 'fees', 'content', 'closing'];
export const categories = {blog:'Recruitment / Blogger', currentaffairs:'Current Affairs', exam:'University Notices', quiz:'Mock Tests & Quizzes', manual:'Manual'};
export const variables = ['title','description','category','date','source','vacancies','last_date','organization','article_image','article_featured_image','article_thumbnail','article_original_image','pib_image','website','logo','slide_number','total_slides','content','qr_code'];
const templateImageHosts=new Set(['res.cloudinary.com','cdn.onlibry.in','pib.gov.in','www.pib.gov.in','static.pib.gov.in']);
export function templateImageUrl(value) {
  if(typeof value!=='string'||!value)return '';
  try{
    const url=new URL(value);
    return url.protocol==='https:'&&!url.port&&!url.username&&!url.password&&templateImageHosts.has(url.hostname)?url.href:'';
  }catch{return '';}
}
const names = [
  'Modern Minimal','Dark Premium','Breaking News','Corporate Blue','Editorial','Education Pro',
  'Green Insight','Bold Typography','Purple Gradient','Newspaper','Information Card','Midnight Tech',
  'Field Notes','Press Brief','Monograph','Studio Grid','Sunrise','Blueprint','Research Digest','Sage Journal',
  'Signal','Paper Cut','Campus Weekly','Quartz','Metro Bulletin','Cobalt Ledger','Night Edition','Citrus',
  'Exam Desk','Daily Quiz Modern'
];
const palettes = [
  ['#f8fafc','#172554','#1d4ed8'], ['#111827','#fff7ed','#fbbf24'],
  ['#fff1f2','#4c0519','#be123c'], ['#eff6ff','#172554','#2563eb'],
  ['#fdf2e9','#422006','#9a3412'], ['#f5f3ff','#2e1065','#6d28d9'],
  ['#ecfdf5','#022c22','#047857'], ['#fefce8','#422006','#a16207'],
  ['#312e81','#ffffff','#c4b5fd'], ['#fafaf9','#1c1917','#57534e']
];
const headings = {cover:'{{title}}', overview:'Key Highlights', eligibility:'Eligibility', dates:'Important Dates', fees:'Application Fees', content:'{{heading}}', closing:'Read the Full Article'};
export const stock = names.map((name,i)=>{
  const [background, ink, accent] = palettes[i%palettes.length];
  const x = [80,150,244,95,300,120][i%6], y = 174 + (i%5)*42, align = ['left','center','right'][Math.floor(i/10)];
  const text = (label,value,left,top,w,h,size,color=ink)=>({type:'text',label,value,x:left,y:top,w,h,size,color,align,font:i%4===0?'serif':'sans-serif',bold:size>=50,rotation:0});
  const shape = (x,y,w,h)=>({type:'shape',label:'Accent',x,y,w,h,color:accent,rotation:0});
  return {id:'stock-'+(i+1),name,maxSlides:10,slides:Object.fromEntries(roles.map(role=>[role,{
    background, gradient:i===8?'#4c1d95':'', layers:[
      [shape(0,0,WIDTH,24),shape(0,1260,WIDTH,90)],
      [shape(48,130,22,1090)],
      [shape(80,118,920,10),shape(80,1208,920,10)],
      [shape(0,0,190,24),shape(890,1326,190,24)],
      [shape(0,0,24,HEIGHT),shape(1056,0,24,HEIGHT)],
      [shape(80,125,170,18),shape(830,1205,170,18)]
    ][i%6].concat(
      text('Category','{{category}}',x,58,WIDTH-x-80,64,32,accent),
      text('Headline',headings[role],x,y,WIDTH-x-80,role==='cover'?500:290,role==='cover'?96:78),
      text('Body',role==='cover'?'{{description}}':role==='closing'?'Visit {{website}}':'{{content}}',x,role==='cover'?y+510:y+310,WIDTH-x-80,role==='cover'?285:560,40),
      text('Footer','{{website}}  •  {{slide_number}} / {{total_slides}}',x,1218,WIDTH-x-80,42,26,accent)
    )
  }]))};
});

export function interpolate(value, data) {
  return value.replace(/\{\{\s*(\w+)\s*\}\}/g, (_,key)=>String(Object.hasOwn(data,key)?data[key]??'':''));
}

function linesFor(ctx, value, width) {
  const lines=[];
  for (const paragraph of value.split('\n')) {
    let line='';
    for (const word of paragraph.trim().split(/\s+/)) {
      const next=line ? line+' '+word : word;
      if (ctx.measureText(next).width<=width) {line=next; continue;}
      if (line) lines.push(line);
      line='';
      for (const char of word) {
        if (line && ctx.measureText(line+char).width>width) {lines.push(line);line='';}
        line+=char;
      }
    }
    lines.push(line);
  }
  return lines;
}

export async function paintSlide(ctx, slide, data, image, strict=true) {
  ctx.clearRect(0,0,WIDTH,HEIGHT);
  let background=slide.background;
  if (slide.gradient) {
    background=ctx.createLinearGradient(0,0,WIDTH,HEIGHT);
    background.addColorStop(0,slide.background);
    background.addColorStop(1,slide.gradient);
  }
  ctx.fillStyle=background;
  ctx.fillRect(0,0,WIDTH,HEIGHT);
  const richLayer=data.articleBody?.length?articleBodyLayer(slide):null;
  for (const layer of slide.layers) {
    if (layer.hidden) continue;
    const {w,h}=layer;
    const value=interpolate(layer.value||'',data).trim() || layer.fallback || '';
    if (!value && layer.type!=='shape' && layer!==richLayer) continue;
    ctx.save();
    try {
      ctx.translate(layer.x+w/2,layer.y+h/2);
      ctx.rotate((layer.rotation||0)*Math.PI/180);
      ctx.translate(-w/2,-h/2);
      ctx.fillStyle=layer.color;
      if (layer.type==='shape') ctx.fillRect(0,0,w,h);
      if (layer.type==='image') {
        let asset;
        try{asset=await image(value);}
        catch(error){
          if(!/^\{\{(?:article_[a-z_]+|pib_image)\}\}$/.test(layer.value||''))throw error;
          if(layer.fallback&&value!==layer.fallback)asset=await image(layer.fallback);
        }
        if(!asset)continue;
        const mode=layer.fit||'contain';
        const ratio=mode==='cover'?Math.max(w/asset.width,h/asset.height):Math.min(w/asset.width,h/asset.height);
        const width=mode==='fill'?w:asset.width*ratio,height=mode==='fill'?h:asset.height*ratio;
        const radius=Math.max(0,Math.min(Number(layer.radius)||0,w/2,h/2));
        ctx.beginPath();
        if(radius&&typeof ctx.roundRect==='function')ctx.roundRect(0,0,w,h,radius);else ctx.rect(0,0,w,h);
        ctx.clip();
        ctx.globalAlpha=layer.opacity??1;
        ctx.drawImage(asset,(w-width)/2,(h-height)/2,width,height);
      }
      if(layer===richLayer){await paintArticleBody(ctx,data.articleBody,layer,image);continue;}
      if (layer.type==='text') {
        ctx.textBaseline='top';
        ctx.textAlign=layer.align;
        let fitted=false;
        for (let size=layer.size;size>=Math.min(layer.size,16);size--) {
          ctx.font=(layer.bold?'bold ':'')+size+'px '+(layer.font==='serif'?'OnlibrySerif, serif':'OnlibrySans, sans-serif');
          const lines=linesFor(ctx,value,w);
          const leading=size*1.22;
          if (lines.length*leading>h || lines.some(line=>ctx.measureText(line).width>w)) continue;
          const left=layer.align==='right'?w:layer.align==='center'?w/2:0;
          lines.forEach((line,i)=>ctx.fillText(line,left,i*leading));
          fitted=true;
          break;
        }
        if (!fitted && strict) throw Error('Text overflow in layer: '+layer.label);
      }
    } finally {ctx.restore();}
  }
}
