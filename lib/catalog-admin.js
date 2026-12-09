import {verifyIndexXAdmin} from './indexx-auth.js';

const worker='https://onlibry-main-api.mdhabibul12212141.workers.dev';
const adminResource=/^\/api\/admin\/(?:notifications|quick-access|slider-cards|categories)(?:\/[A-Za-z0-9_-]{1,120})?$/;
const otherAdminPath=/^\/api\/admin\/(?:users|payment-logs|health|files\/[^/]{1,250}|folders\/[^/]{1,250})$/;
const collectionsPath=/^\/api\/admin\/collections(?:\/[a-z0-9-]{1,120})?$/;

export default async function catalogAdmin(req,res){
  res.setHeader('Cache-Control','private, no-store');
  if(!['GET','POST','PUT','DELETE'].includes(req.method))return res.status(405).json({error:'Method not allowed'});
  const admin=await verifyIndexXAdmin(req);
  if(!admin.allowed)return res.status(admin.status).json({error:'Admin access required'});
  const raw=req.query?.route;
  if(typeof raw!=='string'||raw.length>1000)return res.status(400).json({error:'Invalid catalog route'});
  const [pathname,search]=raw.split('?');
  if(!adminResource.test(pathname)&&!otherAdminPath.test(pathname)&&!collectionsPath.test(pathname)&&!/^\/api\/sync\/(files|users)$/.test(pathname))
    return res.status(404).json({error:'Unknown catalog route'});
  const secret=process.env.CATALOG_ADMIN_SECRET;
  if(!secret)return res.status(503).json({error:'Catalog administration is unavailable'});
  const target=new URL(pathname,worker);
  target.search=search||'';
  try{
    const upstream=await fetch(target,{method:req.method,redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{'X-Admin-Key':secret,'Content-Type':'application/json'},
      ...(['POST','PUT'].includes(req.method)?{body:JSON.stringify(req.body??{})}:{})});
    const payload=await upstream.json();
    return res.status(upstream.status).json(payload);
  }catch{
    return res.status(502).json({error:'Catalog service unavailable'});
  }
}
