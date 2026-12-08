const contentField=/\{\{\s*content\s*\}\}/;
export const articleBodyLayer=slide=>slide.layers.find(layer=>
  !layer.hidden&&layer.type==='text'&&contentField.test(layer.value||''));
const gap=10;
const padding=8;
const textSize=layer=>Math.min(34,Math.max(22,Number(layer.size)||30));
const cellSize=(layer,columns)=>Math.min(textSize(layer)-4,Math.max(17,30-Math.max(0,columns-3)*2));
const leading=size=>Math.ceil(size*1.27);
const heightForImage=layer=>Math.max(52,Math.min(300,Math.floor(layer.h*.62)));

function setFont(ctx,run,size,layer,code=false){
  const family=code?'monospace':layer.font==='serif'?'OnlibrySerif, serif':'OnlibrySans, sans-serif';
  ctx.font=(run.italic?'italic ':'')+(run.bold||layer.bold?'bold ':'')+size+'px '+family;
}

function linesFor(ctx,runs,limit,size,layer,code){
  const lines=[[]];
  let width=0;
  let space;
  const next=()=>{lines.push([]);width=0;space=undefined;};
  const append=(run,text,pixels)=>{
    lines.at(-1).push({...run,text,pixels});
    width+=pixels;
  };
  for(const run of runs){
    for(const token of run.text.split(/(\n|[^\S\n]+)/).filter(Boolean)){
      if(token==='\n'){next();continue;}
      setFont(ctx,run,size,layer,code);
      if(/^\s+$/.test(token)){
        if(width)space={...run,text:' ',pixels:ctx.measureText(' ').width};
        continue;
      }
      const pixels=ctx.measureText(token).width;
      if(width+(space?.pixels||0)+pixels>limit&&width)next();
      if(pixels<=limit){
        if(space)append(space,space.text,space.pixels);
        space=undefined;
        append(run,token,pixels);
        continue;
      }
      for(const char of token){
        const charWidth=ctx.measureText(char).width;
        if(width&&width+charWidth>limit)next();
        append(run,char,charWidth);
      }
    }
  }
  while(lines.length>1&&!lines.at(-1).length)lines.pop();
  return lines;
}

function sliceLines(lines){
  return lines.flatMap((line,index)=>[...(index?[{text:'\n'}]:[]),
    ...line.map(({pixels,...run})=>run)]);
}

function textLayout(ctx,block,layer){
  const size=textSize(layer)+(block.heading?2:0);
  const indent=Math.min(Math.max(0,layer.w-95),Math.min(6,block.indent||0)*Math.round(size*1.15)+(block.quote?18:0));
  const lines=linesFor(ctx,block.runs,Math.max(18,layer.w-indent-3),size,layer,block.code);
  const step=leading(size);
  return {size,indent,lines,step,height:lines.length*step+gap};
}

function rowLayout(ctx,row,layer,columns){
  const size=cellSize(layer,columns);
  const grid=layer.w/columns;
  const step=leading(size);
  const cells=row.cells.map(cell=>{
    const width=cell.span*grid;
    const runs=row.header||cell.header?cell.runs.map(run=>({...run,bold:true})):cell.runs;
    return {...cell,x:cell.column*grid,width,lines:linesFor(ctx,runs,Math.max(12,width-padding*2),size,layer)};
  });
  const height=Math.max(1,...cells.map(cell=>cell.lines.length))*step+padding*2;
  return {cells,height,size,step};
}

function tableFragment(ctx,block,layer,available){
  const caption=block.caption?textLayout(ctx,{kind:'text',runs:[{text:block.caption,italic:true}]},layer).height:0;
  const headers=block.headers||[];
  const repeat=block.continuation&&headers.length?headers:[];
  const repeatHeight=repeat.reduce((sum,row)=>sum+rowLayout(ctx,row,layer,block.columns).height,0);
  const nextRow=block.rows[0]&&rowLayout(ctx,block.rows[0],layer,block.columns);
  const repeats=repeatHeight+padding*2+(nextRow?.step||20)+gap<=available?repeat:[];
  const rows=[...repeats];
  let used=caption+gap+(repeats.length?repeatHeight:0);
  let index=0;
  for(;index<block.rows.length;index++){
    const layout=rowLayout(ctx,block.rows[index],layer,block.columns);
    if(used+layout.height<=available){
      rows.push(block.rows[index]);
      used+=layout.height;
      continue;
    }
    if(index===0&&available>=layer.h-gap){
      const count=Math.floor((available-used-padding*2)/layout.step);
      if(count>0){
        const slice=(from,to)=>layout.cells.map(({lines,x,width,...cell})=>
          ({...cell,runs:sliceLines(lines.slice(from,to))}));
        rows.push({...block.rows[index],cells:slice(0,count)});
        return {block:{...block,rows},height:used+count*layout.step+padding*2,
          leftover:{...block,caption:'',continuation:true,rows:[{...block.rows[index],cells:slice(count)},...block.rows.slice(1)]}};
      }
    }
    break;
  }
  if(index===0)return null;
  return {block:{...block,rows},height:used,
    leftover:index<block.rows.length?{...block,caption:'',continuation:true,rows:block.rows.slice(index)}:null};
}

function fragment(ctx,block,layer,available){
  if(block.kind==='table')return tableFragment(ctx,block,layer,available);
  if(block.kind==='text'){
    const layout=textLayout(ctx,block,layer);
    if(layout.height<=available)return {block,height:layout.height};
    const count=Math.floor((available-gap)/layout.step);
    if(count<1)return null;
    return {block:{...block,runs:sliceLines(layout.lines.slice(0,count))},height:count*layout.step+gap,
      leftover:{...block,marker:null,runs:sliceLines(layout.lines.slice(count))}};
  }
  const label=block.kind==='image'&&block.caption?
    textLayout(ctx,{kind:'text',runs:[{text:block.caption.slice(0,180),italic:true}]},layer).height:0;
  const height=block.kind==='rule'?gap*2:heightForImage(layer)+label+gap;
  return height<=available?{block,height}:null;
}

export function consumeArticleBody(ctx,blocks,layer,available=layer.h){
  const visible=[];
  let used=0;
  for(const [index,block] of blocks.entries()){
    const next=fragment(ctx,block,layer,available-used);
    if(!next)return {visible,used,remaining:blocks.slice(index)};
    visible.push(next.block);
    used+=next.height;
    if(next.leftover)return {visible,used,remaining:[next.leftover,...blocks.slice(index+1)]};
  }
  return {visible,used,remaining:[]};
}

function paintLines(ctx,lines,x,y,width,size,layer,align='left',code=false){
  ctx.textAlign='left';
  ctx.textBaseline='top';
  for(const [index,line] of lines.entries()){
    const length=line.reduce((sum,run)=>sum+run.pixels,0);
    let left=x+(align==='center'?(width-length)/2:align==='right'?width-length:0);
    const top=y+index*leading(size);
    for(const run of line){
      setFont(ctx,run,size,layer,code);
      ctx.fillText(run.text,left,top);
      if(run.underline||run.strike){
        ctx.beginPath();
        const rule=top+size*(run.strike ? .52 : 1.01);
        ctx.moveTo(left,rule);ctx.lineTo(left+run.pixels,rule);ctx.stroke();
      }
      left+=run.pixels;
    }
  }
}

function paintText(ctx,block,layer,y){
  const layout=textLayout(ctx,block,layer);
  if(block.quote)ctx.fillRect(0,y,3,layout.height-gap);
  if(block.marker){
    ctx.textAlign='right';ctx.textBaseline='top';
    setFont(ctx,{},layout.size,layer);
    ctx.fillText(block.marker,layout.indent-9,y);
  }
  paintLines(ctx,layout.lines,layout.indent,y,layer.w-layout.indent,layout.size,layer,block.marker?'left':layer.align,block.code);
  return layout.height;
}

export async function paintArticleBody(ctx,blocks,layer,image){
  let y=0;
  ctx.beginPath();ctx.rect(0,0,layer.w,layer.h);ctx.clip();
  ctx.fillStyle=layer.color;
  ctx.strokeStyle=layer.color;
  for(const block of blocks){
    if(block.kind==='text'){y+=paintText(ctx,block,layer,y);continue;}
    if(block.kind==='rule'){ctx.fillRect(0,y+gap,layer.w,1.5);y+=gap*2;continue;}
    if(block.kind==='table'){
      if(block.caption)y+=paintText(ctx,{kind:'text',runs:[{text:block.caption,italic:true}]},layer,y);
      for(const row of block.rows){
        const layout=rowLayout(ctx,row,layer,block.columns);
        for(const cell of layout.cells){
          ctx.save();ctx.globalAlpha=row.header||cell.header ? .13 : .05;
          ctx.fillRect(cell.x,y,cell.width,layout.height);ctx.restore();
          ctx.save();ctx.globalAlpha=.4;
          ctx.strokeRect(cell.x+.5,y+.5,cell.width-1,layout.height-1);ctx.restore();
          paintLines(ctx,cell.lines,cell.x+padding,y+padding,cell.width-padding*2,layout.size,layer);
        }
        y+=layout.height;
      }
      y+=gap;
      continue;
    }
    let asset;
    if(block.src)try{asset=await image(block.src);}catch{/* Keep the caption if the original image is unavailable. */}
    const imageHeight=heightForImage(layer);
    if(asset?.width&&asset.height){
      const scale=Math.min(layer.w/asset.width,imageHeight/asset.height);
      const width=asset.width*scale,height=asset.height*scale;
      ctx.drawImage(asset,(layer.w-width)/2,y+(imageHeight-height)/2,width,height);
    }else{
      ctx.save();ctx.globalAlpha=.18;ctx.strokeRect(1,y+1,layer.w-2,imageHeight-2);ctx.restore();
      paintText(ctx,{kind:'text',runs:[{text:'Image unavailable',italic:true}]},layer,y+padding);
    }
    y+=imageHeight;
    if(block.caption)y+=paintText(ctx,{kind:'text',runs:[{text:block.caption.slice(0,180),italic:true}]},layer,y);
    y+=gap;
  }
}
