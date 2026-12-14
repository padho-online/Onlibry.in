const pageId=/^\d{5,30}$/;
const postId=/^\d{5,30}_\d{5,30}$/;
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const cloudImage=value=>{
  try{
    const url=new URL(value);
    return url.protocol==='https:'&&url.hostname==='res.cloudinary.com'&&!url.port&&!url.username&&!url.password;
  }catch{return false;}
};
function signed(given,expected) {
  if(typeof given!=='string'||typeof expected!=='string'||expected.length<32||given.length!==expected.length)return false;
  let diff=0;
  for(let index=0;index<expected.length;index++)diff|=given.charCodeAt(index)^expected.charCodeAt(index);
  return diff===0;
}

export async function facebookRequest(request,env,send=(url,options)=>globalThis.fetch(url,options)) {
  const bridgeSecret=env.FACEBOOK_BRIDGE_SECRET||env.SCHEDULERX_SECRET;
  if(request.method!=='POST'||!signed(request.headers.get('x-scheduler-secret'),bridgeSecret))
    return json({error:'Unauthorized scheduler'},401);
  const input=await request.json().catch(()=>null);
  const id=env.FACEBOOK_PAGE_ID,token=env.FACEBOOK_PAGE_ACCESS_TOKEN;
  if(!pageId.test(id||'')||!token)return json({error:'Facebook credentials are unavailable',blocked:true},503);
  let verificationStep='';
  async function graph(path,body,{safeRetry=false}={}) {
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),25000);
    let response;
    try {
      response=await send(new URL(path,'https://graph.facebook.com/v27.0/').href,{
        headers:{Authorization:'Bearer '+token},...(body?{method:'POST',body:new URLSearchParams(body)}:{}),
        signal:controller.signal,redirect:'manual'
      });
    } catch(error) {
      const message=String(error?.message||'');
      const timedOut=controller.signal.aborted||/abort|timeout/i.test(message);
      const cause=message.includes('Illegal invocation')?'invalid fetch binding':
        /network|internal|connect|DNS/i.test(message)?'upstream network failure':
        timedOut?'upstream timeout':'request initialization failed';
      console.warn('Facebook Graph transport error',verificationStep||'publishing',cause);
      const wrapped=Error(timedOut?'Facebook Graph request timed out':'Facebook network error');
      wrapped.graphError=true;
      wrapped.uncertain=!safeRetry;
      throw wrapped;
    } finally {
      clearTimeout(timeout);
    }
    const result=await response.json().catch(()=>({}));
    if(!response.ok||result.error){
      const code=Number(result.error?.code||response.status);
      const detail={
        10:'Facebook Page permissions were denied by Meta',
        190:'Facebook Page token is invalid or expired',
        200:'Facebook Page publishing permission is missing',
        283:'Facebook Page read permission is missing'
      };
      const error=Error(detail[code]||'Facebook Graph API error '+code);
      error.graphError=true;
      error.blocked=[10,190,200,283].includes(code);
      error.uncertain=response.status>=500;
      throw error;
    }
    return result;
  }
  try {
    if(input?.action==='verify'){
      verificationStep='Page identity';
      const profile=await graph('me?fields=id,name');
      if(profile.id!==id) return json({error:'Facebook token does not identify the configured Page',blocked:true},409);
      verificationStep='Page posting permissions';
      const capability=await graph(id+'?fields=can_post');
      if(capability.can_post!==true)return json({error:'Facebook Page credential lacks permission to publish',blocked:true},403);
      verificationStep='Page published posts';
      const posts=await graph(id+'/published_posts?fields=id&limit=1');
      if(!Array.isArray(posts.data))throw Error('Invalid Graph response');
      return json({verified:true});
    }
    if(input?.action==='upload'&&cloudImage(input.url)){
      const photo=await graph(id+'/photos',{url:input.url,published:'false'},{safeRetry:true});
      if(!pageId.test(photo.id||''))throw Error('Facebook did not return a photo ID');
      return json({id:photo.id});
    }
    const media=input?.media;
    if(!Array.isArray(media)||media.length<1||media.length>10||new Set(media).size!==media.length||
       media.some(value=>typeof value!=='string'||!pageId.test(value)))return json({error:'Invalid Facebook publishing request'},400);
    if(input.action==='publish'&&typeof input.caption==='string'&&input.caption.length<=2200){
      const result=await graph(id+'/feed',{message:input.caption,
        ...Object.fromEntries(media.map((photo,index)=>['attached_media['+index+']',JSON.stringify({media_fbid:photo})]))});
      if(!postId.test(result.id||'')&&!pageId.test(result.id||''))return json({error:'Facebook did not return a post ID',uncertain:true},502);
      return json({id:result.id,permalink:'https://www.facebook.com/'+result.id});
    }
    if(input.action==='reconcile'){
      const rows=await graph(id+'/published_posts?fields=id,permalink_url,attachments{target,subattachments{target}}&limit=30');
      const match=(rows.data||[]).filter(row=>{
        const ids=(row.attachments?.data||[]).flatMap(item=>item.subattachments?.data?.map(part=>part.target?.id)||[item.target?.id]);
        return JSON.stringify(ids)===JSON.stringify(media);
      });
      if(match.length===1 && (postId.test(match[0].id)||pageId.test(match[0].id)))
        return json({id:match[0].id,permalink:'https://www.facebook.com/'+match[0].id});
      return json({reconciled:false});
    }
    return json({error:'Unknown Facebook publishing action'},400);
  } catch(error) {
    return json({error:error.graphError===true?error.message:verificationStep?'Facebook could not verify '+verificationStep:'Facebook request failed',
      blocked:error.blocked===true, uncertain:error.uncertain===true||error.graphError!==true},502);
  }
}
