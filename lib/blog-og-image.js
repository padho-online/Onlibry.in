import {createCanvas, GlobalFonts, loadImage} from '@napi-rs/canvas';
import {createRequire} from 'node:module';
import {normalizeOgTitle,paintBlogOg} from './blog-og-layout.js';
const require = createRequire(import.meta.url);
let assets;
async function getAssets(){
  if (!assets) assets = (async()=>{
    GlobalFonts.registerFromPath(require.resolve('pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf'),'OnlibryOG');
    GlobalFonts.registerFromPath(require.resolve('pdfjs-dist/standard_fonts/LiberationSans-Bold.ttf'),'OnlibryOG');
    return loadImage(require.resolve('../src/assets/logo.png'));
  })().catch(e=>{assets=null;throw e;});
  return assets;
}
export async function renderBlogOg(req,res){
  const title=normalizeOgTitle(req.query.title);
  if (!title) return res.status(400).send('Invalid title');
  const logo=await getAssets();
  const canvas=createCanvas(1200,630);
  paintBlogOg(canvas.getContext('2d'),logo,title,req.query.category);
  res.setHeader('Content-Type','image/png');res.setHeader('Cache-Control','public, max-age=86400, s-maxage=604800');return res.status(200).send(req.method==='HEAD'?undefined:canvas.toBuffer('image/png'));
}
