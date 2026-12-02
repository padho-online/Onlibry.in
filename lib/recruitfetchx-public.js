export default async function publicRecruit(req,res){
  try {
    const url=new URL(process.env.RFX17_GAS_URL);
    if(url.origin!=='https://script.google.com'||!/^\/macros\/s\/[\w-]+\/exec$/.test(url.pathname)||url.search||url.hash||url.username||url.password) throw Error('Invalid endpoint');
    url.searchParams.set('action','public-recruit-notices');
    url.searchParams.set('limit','100');
    const records=[]; const signal=AbortSignal.timeout(20000);
    for(let offset=0;offset<10000;offset+=100){
      url.searchParams.set('offset',String(offset));
      const response=await fetch(url,{signal,redirect:'follow'});
      if(!response.ok)throw Error('Upstream error');
      const x=await response.json();
      if(x.success!==true||!Array.isArray(x.data)||!Number.isSafeInteger(x.total)||x.total<0||x.total>10000)throw Error('Invalid feed');
      records.push(...x.data.map(({id,sourceId,title,category,officialUrl,pdfUrl,published})=>({id,sourceId,title,category,officialUrl,pdfUrl,published})));
      if(records.length>=x.total)break;
      if(x.data.length!==100)throw Error('Incomplete feed');
    }
    res.setHeader('Cache-Control','public, s-maxage=300, stale-while-revalidate=600');
    return res.status(200).json({records});
  }catch{res.setHeader('Cache-Control','no-store');return res.status(502).json({error:'Recruitment updates temporarily unavailable'});}
}
