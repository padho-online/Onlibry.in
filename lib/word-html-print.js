export async function printWordHtml(browser,html,dompurify){
  const page=await browser.newPage();
  try {
    await page.setRequestInterception(true);
    page.on('request',r=>{if(r.url().startsWith('data:')||r.url()==='about:blank')r.continue();else r.abort();});
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4 landscape;margin:12mm}body{font:12px Arial,sans-serif;color:#111}table{border-collapse:collapse;width:100%;table-layout:auto;margin:10px 0}td,th{border:1px solid #555;padding:5px;overflow-wrap:break-word;vertical-align:top}tr{break-inside:avoid}thead{display:table-header-group}p{margin:4px 0}img{max-width:100%;height:auto}h1,h2,h3{break-after:avoid}.word-header{text-align:center;font-weight:bold;margin-bottom:12px}.word-footer{margin-top:12px;white-space:pre-wrap;overflow-wrap:anywhere}</style></head><body></body></html>`);
    await page.addScriptTag({content:dompurify});
    await page.evaluate(html=>{document.body.innerHTML=window.DOMPurify.sanitize(html,{FORBID_TAGS:['style','iframe','object','embed','form'],FORBID_ATTR:['style','srcset']});for(const img of document.images){if(!/^data:image\/(png|jpeg|gif|webp);base64,/i.test(img.getAttribute('src')||''))throw Error('Unsupported Word image');}},html);
    await page.evaluate(async()=>{await Promise.all(Array.from(document.images,i=>i.decode()));await document.fonts.ready;});
    const pdf=Buffer.from(await page.pdf({preferCSSPageSize:true,printBackground:true,timeout:30000}));
    if(!pdf.subarray(0,5).equals(Buffer.from('%PDF-')))throw Error('Word conversion failed');
    return pdf;
  } finally {
    await page.close();
  }
}
