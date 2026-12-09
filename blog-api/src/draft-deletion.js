export async function deleteBlogDraft(request,env){
  if(request.method!=='POST'||!env.INSTAGRAM_CLEANUP_SECRET)
    return Response.json({error:'Unavailable'},{status:403});
  const signature=request.headers.get('X-Cleanup-Signature')||'';
  if(!/^[a-f0-9]{64}$/.test(signature))return Response.json({error:'Access denied'},{status:403});
  const body=await request.text();
  if(body.length>1000)return Response.json({error:'Invalid request'},{status:400});
  const bytes=new TextEncoder();
  const key=await crypto.subtle.importKey('raw',bytes.encode(env.INSTAGRAM_CLEANUP_SECRET.trim()),
    {name:'HMAC',hash:'SHA-256'},false,['verify']);
  const mac=Uint8Array.from(signature.match(/../g),byte=>parseInt(byte,16));
  if(!await crypto.subtle.verify('HMAC',key,mac,bytes.encode(body)))
    return Response.json({error:'Access denied'},{status:403});
  const {operation,id,uid,at}=JSON.parse(body);
  if(operation!=='delete-blog-draft'||typeof id!=='string'||!/^[A-Za-z0-9_-]{1,160}$/.test(id)||id.startsWith('rfx_')||
     typeof uid!=='string'||!uid.length||uid.length>128||
     !Number.isSafeInteger(at)||Math.abs(Date.now()-at)>60000)
    return Response.json({error:'Invalid request'},{status:400});

  const result=await env.DB.prepare(`DELETE FROM posts
    WHERE id=? AND author_id=? AND status='draft' AND published_at IS NULL AND scheduled_for IS NULL
      AND COALESCE(og_image,'')='' AND instr(content,'res.cloudinary.com')=0
      AND NOT EXISTS (SELECT 1 FROM images WHERE post_id=posts.id)`).bind(id,uid).run();
  if(!result.meta.changes&&(await env.DB.prepare('SELECT 1 FROM posts WHERE id=?').bind(id).first()))
    return Response.json({error:'This post is outside your unpublished drafts or needs media review'},{status:409});
  return Response.json({success:true},{headers:{'Cache-Control':'no-store'}});
}
