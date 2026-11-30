export function createNoticeTemplate(logo){
const W=2160,H=2700;
function canvas(){const c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,W,H);return [c,x];}
function text(x,value,y,size,color,maxLines=8){x.font=`bold ${size}px Arial`;x.fillStyle=color;x.textAlign='center';const lines=[];let line='';for(const word of String(value||'').split(/\s+/)){if(x.measureText(line+' '+word).width>1900&&line){lines.push(line);line=word;}else line+=(line?' ':'')+word;}if(line)lines.push(line);if(lines.length>maxLines)throw Error('Cover text too long; shorten the heading or title');for(const l of lines){x.fillText(l,W/2,y,1900);y+=size*1.3;}return y;}
function blob(c){return new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('Image conversion failed')),'image/jpeg',.92));}
async function brand(x){const img=new Image();img.src=logo;await img.decode();x.drawImage(img,100,100,180,180);text(x,'ONLIBRY',220,95,'#102a43');}
async function cover(f,part,total,follow=false){const [c,x]=canvas();x.fillStyle='#102a43';x.fillRect(0,0,W,36);await brand(x);if(follow){text(x,'Follow @onlibry.in',950,120,'#102a43');text(x,'University updates • Study resources',1250,85,'#087f5b');text(x,'Visit onlibry.in',1650,100,'#102a43');}else{let y=text(x,f.university,520,100,'#102a43',3);y=text(x,f.label,y+130,100,'#087f5b',3);y=text(x,f.course,y+100,80,'#334155',3);y=text(x,f.title,y+100,95,'#102a43',7);if(y>2350)throw Error('Cover text does not fit; shorten it');text(x,f.session,2420,65,'#334155',1);}text(x,`onlibry.in  •  ${part}/${total}`,2600,60,'#087f5b');return blob(c);}

return {W,H,canvas,blob,cover};
}
