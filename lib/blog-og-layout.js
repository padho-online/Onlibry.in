export function normalizeOgTitle(raw) {
  if (typeof raw !== 'string' || !raw.trim() || Array.from(raw).length > 300) return null;
  return raw.replace(/\s+/g, ' ').trim();
}

export function paintBlogOg(x, logo, title, kind) {
  function wrap(ctx,text,width){
    const lines=[]; let line='';
    for(const word of text.split(/\s+/)){
      if(line && ctx.measureText(line+' '+word).width>width){lines.push(line);line='';}
      if(ctx.measureText(word).width>width){for(const char of word){if(ctx.measureText(line+char).width>width){lines.push(line);line='';}line+=char;}}
      else line+=(line?' ':'')+word;
    }
    if(line)lines.push(line);return lines;
  }
  const bg=x.createLinearGradient(0,0,1200,630);bg.addColorStop(0,'#081b35');bg.addColorStop(1,'#174d86');x.fillStyle=bg;x.fillRect(0,0,1200,630);
  x.fillStyle='#ffffff0c';for(const r of [300,220]){x.beginPath();x.arc(1140,560,r,0,Math.PI*2);x.fill();}
  x.drawImage(logo,60,36,84,84);x.fillStyle='#fff';x.font='bold 54px OnlibryOG';x.fillText('Onlibry',160,96);
  const category=kind==='currentaffairs'?'CURRENT AFFAIRS':kind==='recruitment'?'RECRUITMENT & COMPETITIVE EXAMS':'ONLIBRY ARTICLES';
  x.font='bold 24px OnlibryOG';x.fillStyle='#eab308';x.fillRect(60,150,x.measureText(category).width+40,46);x.fillStyle='#14253c';x.fillText(category,80,181);
  let size=64,lines;for(;size>=36;size-=2){x.font=`bold ${size}px OnlibryOG`;lines=wrap(x,title,1080);if(lines.length<=4&&lines.length*size*1.16<=285)break;}
  size=Math.max(size,36);x.font=`bold ${size}px OnlibryOG`;lines=wrap(x,title,1080);if(lines.length>4){lines=lines.slice(0,4);while(x.measureText(lines[3]+'…').width>1080)lines[3]=lines[3].slice(0,-1);lines[3]+='…';}
  x.fillStyle='#fff';const step=size*1.16;const top=235+(285-lines.length*step)/2;lines.forEach((line,i)=>x.fillText(line,60,top+size+i*step));
  x.fillStyle='#ffffff55';x.fillRect(60,552,1080,2);x.fillStyle='#dbeafe';x.font='30px OnlibryOG';x.fillText('www.onlibry.in',60,600);x.textAlign='right';x.font='24px OnlibryOG';x.fillText('LATEST UPDATES',1140,600);
}
