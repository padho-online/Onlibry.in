import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {printWordHtml} from './word-html-print.js';
const require=createRequire(import.meta.url);

export async function imageToPng(bytes){
 const {createCanvas,loadImage}=await import('@napi-rs/canvas');
 const img=await loadImage(bytes);
 const w=img.width,h=img.height;
 if(!w||!h||w>12000||h>12000||w*h>40000000)throw Error('Image exceeds safe dimension limits');
 const scale=Math.min(1,2600/Math.max(w,h));
 const c=createCanvas(Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale)));
 const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);
 return {png:c.toBuffer('image/png'),width:c.width,height:c.height};
}

export async function printWord(html){
 const {default:puppeteer}=await import('puppeteer-core');
 const {default:chromium}=await import('@sparticuz/chromium');
 const browser=await puppeteer.launch({args:chromium.args,executablePath:await chromium.executablePath(),headless:true});
 try{
  const path=require.resolve('dompurify').replace(/[^/\\]+$/,'purify.min.js');
  return await printWordHtml(browser,html,await readFile(path,'utf8'));
 }finally{await browser.close();}
}
