import {carouselPlan,sectionId,sectionVisibility,slideForEntry,visibleSlide} from './instagram-section-plan.js';
import {articleBodyLayer,consumeArticleBody} from './instagram-rich-canvas.js';

const headingBlock=heading=>({kind:'text',heading:true,runs:[{text:heading,bold:true}]});
const continuationNote={kind:'text',runs:[{text:'Read the full article on Onlibry for more.',italic:true}]};

function tableWithHeaders(block){
  const headers=[];
  for(const row of block.rows){
    if(!row.header)break;
    headers.push(row);
  }
  return {...block,headers};
}

function paginate(pack,sections,ctx,visibility){
  const pages=[];
  let remaining=sections.slice();
  while(remaining.length){
    const first=remaining[0];
    const role='section:'+first.id;
    const layer=articleBodyLayer(visibleSlide(slideForEntry(pack,{role}),visibility));
    if(!layer){remaining=remaining.slice(1);continue;}
    const articleBody=[];
    let used=0;
    let consumed=0;
    for(const [index,section] of remaining.entries()){
      if(index&&pack.slides['section:'+section.id])break;
      const prefix=index&&section.heading&&!section.continuation?[headingBlock(section.heading)]:[];
      const result=consumeArticleBody(ctx,[...prefix,...section.blocks],layer,layer.h-used);
      if(result.visible.length<=prefix.length)break;
      articleBody.push(...result.visible);
      used+=result.used;
      if(result.remaining.length){
        remaining[index]={...section,blocks:result.remaining,continuation:true};
        break;
      }
      consumed++;
    }
    if(!articleBody.length)throw Error('Increase the template body height to fit the article content.');
    remaining=remaining.slice(consumed);
    pages.push({type:'template',role,heading:first.heading,articleBody});
  }
  return pages;
}

function pageSelection(pages,count){
  if(pages.length<=count)return pages;
  if(!count)return [];
  const selected=new Set();
  if(count>1)selected.add(0);
  const features=[
    block=>block.kind==='table',
    block=>block.kind==='image',
    block=>block.kind==='text'&&!!block.marker
  ];
  for(const feature of features){
    if(selected.size>=count)break;
    if([...selected].some(index=>pages[index].articleBody.some(feature)))continue;
    const page=pages.findIndex(slide=>slide.articleBody.some(feature));
    if(page>=0)selected.add(page);
  }
  while(selected.size<count){
    const boundaries=[-1,...[...selected].sort((a,b)=>a-b),pages.length];
    let widest=0,seat=0;
    for(let i=1;i<boundaries.length;i++){
      const distance=boundaries[i]-boundaries[i-1];
      if(distance>widest){widest=distance;seat=Math.floor((boundaries[i]+boundaries[i-1])/2);}
    }
    selected.add(seat);
  }
  return [...selected].sort((a,b)=>a-b).map(index=>pages[index]);
}

export function richCarouselPlan(pack,sections,record,ctx){
  const visibility=sectionVisibility(pack);
  const source=sections.flatMap(section=>{
    const id=section.sectionId||sectionId(section.heading);
    if(pack.sections?.[id]===false||visibility[id==='article-image'?'article_image':id]===false)return [];
    const heading=visibility.title===false&&record.title===section.heading?'':section.heading;
    const blocks=section.blocks.filter(block=>block.kind!=='image'||visibility.article_image!==false)
      .map(block=>block.kind==='table'?tableWithHeaders(block):block);
    return blocks.length?[{id,heading,blocks}]:[];
  });
  const repeatedImage=source.some(section=>section.blocks.some(block=>block.kind==='image'&&block.src&&block.src===record.article_image));
  const base=carouselPlan(pack,[],[],record,{allowEmpty:true}).filter(item=>
    item.role!=='section:article-image'||!repeatedImage||!!pack.slides['section:article-image']);
  const closing=base.at(-1)?.role==='closing'?base.pop():null;
  const available=Math.max(0,pack.maxSlides-base.length-Number(!!closing));
  const pages=available?paginate(pack,source,ctx,visibility):[];
  const truncated=pages.length>available||(!available&&source.length>0);
  const middle=pageSelection(pages,available);
  if(truncated&&middle.length){
    const last=middle.at(-1);
    const layer=articleBodyLayer(visibleSlide(slideForEntry(pack,last),visibility));
    const fit=consumeArticleBody(ctx,[...last.articleBody,continuationNote],layer);
    if(!fit.remaining.length)last.articleBody=fit.visible;
  }
  const plan=[...base,...middle,...(closing?[closing]:[])];
  if(!plan.length)throw Error('Enable at least one slide or a populated article section.');
  return {plan,truncated};
}
