import publicRecruit from '../lib/recruitfetchx-public.js';
const endpoint = 'https://script.google.com/macros/s/AKfycbwo55lsCSoRC2N8bRR64qayvOSbT-trVBHqp3TYfdyBEWV90MprV7z858LU7Y39vLaK/exec?format=json';
export async function readUniversityExamUpdates(){
 const response=await fetch(endpoint,{signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw Error('University exam feed HTTP '+response.status);
 const data=await response.json();
 if(!Array.isArray(data.records))throw Error('Invalid university exam feed');
 return data.records.map(({id,university,title,courses,semester,type,published,examPeriod,sortDate,url,source})=>
  ({id,university,title,courses,semester,type,published,examPeriod,sortDate,url,source}));
}
export default async function handler(req,res){
 if(req.method!=='GET') return res.status(405).json({error:'Method not allowed'});
 if(req.query?.feed==='recruit') return publicRecruit(req,res);
 try {const records=await readUniversityExamUpdates();res.setHeader('Cache-Control','public, s-maxage=300, stale-while-revalidate=600');return res.status(200).json({records});}catch{res.setHeader('Cache-Control','no-store');return res.status(502).json({error:'Exam updates temporarily unavailable'});}
}
