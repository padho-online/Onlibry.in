export default async function publicRecruit(req,res){
 try {
  const r=await fetch('https://onlibry-recruitfetchx-ai.mdhabibul12212141.workers.dev/public',{redirect:'error',signal:AbortSignal.timeout(12000)});
  const x=await r.json(); if(!r.ok||!x.success||!Array.isArray(x.data))throw Error('Invalid feed');
  const categories={competitive:'Competitive Exam',entrance:'Competitive Exam',banking:'Recruitment',state:'Recruitment',recruitment:'Recruitment'};
  const records=x.data.filter(n=>Object.hasOwn(categories,n.category)).map(n=>({...n,category:categories[n.category]}));
  res.setHeader('Cache-Control','public, s-maxage=300, stale-while-revalidate=600');
  return res.status(200).json({records});
 }catch{res.setHeader('Cache-Control','no-store');return res.status(502).json({error:'Recruitment updates temporarily unavailable'});}
}
