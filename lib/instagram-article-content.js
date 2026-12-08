import {load} from 'cheerio/slim';
import {marked} from 'marked';
import {sectionId} from './instagram-section-plan.js';
import {templateImageUrl} from './instagram-template.js';

const containers=new Set(['article','main','section','div','details','header','footer','aside','body','dl']);
const structural=new Set([...containers,'p','ul','ol','li','table','figure','blockquote','pre','hr','dd']);
const unsafe='script,style,noscript,iframe,object,embed,svg,math,form,template';
const text=value=>String(value??'').replace(/\s+/g,' ').trim();
const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
const readJson=value=>{
  if(typeof value!=='string')return value;
  try{return JSON.parse(value);}catch{return null;}
};

function inspect(html){
  const $=load(String(html||''),{},false);
  $(unsafe).remove();
  return $;
}

function inline(nodes,style={}){
  const runs=[];
  for(const node of nodes||[]){
    if(node.type==='text'){
      const value=node.data.replace(/\s+/g,' ');
      if(value)runs.push({...style,text:value});
      continue;
    }
    const tag=node.name;
    if(tag==='br'){
      runs.push({text:'\n'});
      continue;
    }
    const css=node.attribs?.style||'';
    const next={
      bold:style.bold||['strong','b','th'].includes(tag)||/font-weight\s*:\s*(?:bold|[6-9]00)/i.test(css),
      italic:style.italic||['em','i','cite'].includes(tag)||/font-style\s*:\s*italic/i.test(css),
      underline:style.underline||['u','a'].includes(tag)||/text-decoration\s*:\s*underline/i.test(css)
    };
    if(['s','del','strike'].includes(tag)||style.strike)next.strike=true;
    const children=inline(node.children,next);
    if(children.length){
      runs.push(...children);
      if(['p','div','li'].includes(tag))runs.push({text:'\n'});
    }
  }
  return runs;
}

function imageBlock(node,caption=''){
  const attrs=node.attribs||{};
  const src=[attrs['data-src'],attrs['data-lazy-src'],attrs.src].map(templateImageUrl).find(Boolean)||'';
  return {kind:'image',src,caption:text(caption||attrs.alt||attrs.title)};
}

function tableBlocks($,node){
  const rows=[];
  const occupied=[];
  let columns=0;
  for(const tr of $(node).find('tr').toArray().filter(row=>$(row).closest('table')[0]===node)){
    const cells=[];
    let column=0;
    for(const td of $(tr).children('th,td').toArray()){
      while((occupied[column]||0)>rows.length)column++;
      const span=Math.min(50,Math.max(1,Number.parseInt(td.attribs?.colspan,10)||1));
      const height=Math.min(50,Math.max(1,Number.parseInt(td.attribs?.rowspan,10)||1));
      for(let i=column;i<column+span;i++)occupied[i]=rows.length+height;
      cells.push({column,span,header:td.name==='th',runs:inline(td.children)});
      column+=span;
    }
    if(!cells.length)continue;
    columns=Math.max(columns,column,occupied.length);
    rows.push({cells,header:$(tr).parent().is('thead')||(!rows.length&&cells.some(cell=>cell.header))});
  }
  return [
    ...(rows.length?[{kind:'table',rows,columns,caption:text($(node).children('caption').first().text())}]:[]),
    ...$(node).find('img').toArray().map(image=>imageBlock(image))
  ];
}

function flow($,nodes,options={}){
  const blocks=[];
  let pending=[];
  const flush=()=>{
    const runs=inline(pending);
    if(runs.some(run=>run.text.trim()))blocks.push({kind:'text',runs,...options});
    pending=[];
  };
  for(const node of nodes||[]){
    const tag=node.name;
    const nestedImage=tag&&!structural.has(tag)&&tag!=='img'&&$(node).find('img').length>0;
    if(!(structural.has(tag)||tag==='img'||nestedImage)){
      if(node.type==='text'||tag)pending.push(node);
      continue;
    }
    flush();
    if(tag==='img')blocks.push(imageBlock(node));
    else if(tag==='table')blocks.push(...tableBlocks($,node));
    else if(tag==='hr')blocks.push({kind:'rule'});
    else if(tag==='figure'){
      const caption=text($(node).children('figcaption').text());
      const images=$(node).find('img').toArray();
      if(images.length)blocks.push(...images.map((image,index)=>imageBlock(image,index===images.length-1?caption:'')));
      else blocks.push(...flow($,node.children,options));
    }else if(tag==='ul'||tag==='ol'){
      let start=Number.parseInt(node.attribs?.start,10)||1;
      for(const child of $(node).children('li').toArray()){
        const index=Number.parseInt(child.attribs?.value,10);
        if(Number.isFinite(index))start=index;
        const items=flow($,child.children,{...options,indent:(options.indent||0)+1});
        const first=items.find(item=>item.kind==='text');
        if(first)first.marker=tag==='ol'?String(start)+'.':options.indent?'◦':'•';
        blocks.push(...items);
        start++;
      }
    }else if(tag==='blockquote')blocks.push(...flow($,node.children,{...options,quote:true}));
    else if(tag==='pre'){
      const value=$(node).text().trimEnd();
      if(value.trim())blocks.push({kind:'text',runs:[{text:value}],code:true,...options});
    }else{
      blocks.push(...flow($,node.children,options));
    }
  }
  flush();
  return blocks;
}

export function richArticleBody(html){
  const $=inspect(html);
  return flow($,$.root()[0].children);
}

export function richArticleSections(html,initialHeading=''){
  const $=inspect(html);
  const sections=[];
  const parents=[];
  let section={heading:initialHeading,sectionId:sectionId(initialHeading),html:''};
  function save(){
    const blocks=richArticleBody(section.html);
    if(blocks.length)sections.push({...section,blocks});
  }
  function walk(nodes){
    for(const node of nodes||[]){
      const tag=node.name;
      const level=/^h[1-6]$/.test(tag||'')?Number(tag[1]):['summary','dt'].includes(tag)?6:0;
      if(level){
        const heading=text($(node).text());
        if(!heading)continue;
        save();
        const group=parents.at(-1);
        while(parents.length&&parents.at(-1).level>=level)parents.pop();
        const staysInGroup=group?.level===level&&/^(?:q(?:uestion)?\s*\d+|q)\b/i.test(heading)&&
          ['faqs','current-affairs-mock-test'].includes(group.id);
        const id=sectionId(heading,staysInGroup?group.id:parents.at(-1)?.id);
        parents.push({level,id});
        section={heading,sectionId:id,html:''};
      }else if(containers.has(tag)&&$(node).find('h1,h2,h3,h4,h5,h6,summary,dt').length){
        walk(node.children);
      }else if(node.type==='text'||tag) section.html+=$.html(node)||'';
    }
  }
  walk($.root()[0].children);
  save();
  return sections;
}

export function richCurrentAffairsSections(article){
  const markdown=String(article.body||'').replace(/^\s*(\*\*|__)((?:q(?:uestion)?\s*\d+|q)\s*[:.)–-]?.+?)\1\s*$/gim,'###### $2');
  const sections=richArticleSections(marked.parse(markdown,{async:false,gfm:true}),'Current Affairs Content');
  const tables=readJson(article.source_tables);
  if(Array.isArray(tables))tables.forEach((rows,index)=>{
    if(!Array.isArray(rows)||!rows.length||!rows.every(Array.isArray))return;
    const heading='Official source data '+(index+1);
    const html='<table>'+rows.map((row,i)=>{
      const tag=i===0?'th':'td';
      return '<tr>'+row.map(value=>'<'+tag+'>'+escape(value)+'</'+tag+'>').join('')+'</tr>';
    }).join('')+'</table>';
    sections.push({heading,sectionId:'current-affairs',html,blocks:richArticleBody(html)});
  });
  const questions=readJson(article.mcqs);
  if(Array.isArray(questions))for(const item of questions){
    if(typeof item?.question!=='string'||!item.question.trim())continue;
    const options=Array.isArray(item.options)?item.options.filter(value=>typeof value==='string'):[];
    const html=(options.length?'<ol>'+options.map(option=>'<li>'+escape(option)+'</li>').join('')+'</ol>':'')+
      (item.answer?'<p><strong>Answer:</strong> '+escape(item.answer)+'</p>':'')+
      (item.explanation?'<p>'+escape(item.explanation)+'</p>':'');
    if(html)sections.push({heading:item.question,sectionId:'current-affairs-mock-test',html,blocks:richArticleBody(html)});
  }
  return sections;
}
