const hashPattern=/^[a-f0-9]{64}$/;
const assetPattern=/^crop\/([a-f0-9]{64})\/([a-f0-9]{64})$/;
const make=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const checksum=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');

export async function uploadCrop(sourceId,input,env){
  if(!hashPattern.test(sourceId)||!env.EXAM_ASSETS)return make({error:'Invalid source'},400);
  if(!await env.EXAM_ASSETS.head('source/'+sourceId))return make({error:'Original source not found'},404);
  const {page,box,base64}=input||{};
  if(!Number.isInteger(page)||page<1||page>1000||!Array.isArray(box)||box.length!==4||
    box.some(value=>!Number.isFinite(value)||value<0||value>1)||box[2]<=0||box[3]<=0||box[0]+box[2]>1||box[1]+box[3]>1||
    typeof base64!=='string'||base64.length>1_300_000||!/^([A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64)){
    return make({error:'Invalid PNG crop or page coordinates'},400);
  }
  const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
  if(bytes.length<32||![137,80,78,71,13,10,26,10].every((byte,i)=>bytes[i]===byte)||
    String.fromCharCode(...bytes.slice(12,16))!=='IHDR')return make({error:'Expected a PNG crop'},415);
  const dimensions=new DataView(bytes.buffer);
  const width=dimensions.getUint32(16),height=dimensions.getUint32(20);
  if(width<1||height<1||width>2400||height>2400)return make({error:'Invalid crop dimensions'},400);
  const id=await checksum(new TextEncoder().encode(JSON.stringify({page,box,image:await checksum(bytes)})));
  const asset='crop/'+sourceId+'/'+id;
  await env.EXAM_ASSETS.put(asset,bytes,{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'image/png'},
    customMetadata:{page:String(page),box:JSON.stringify(box)}});
  return make({asset,page,box,width,height},201);
}

export async function readCrop(key,env){
  if(!assetPattern.test(key)||!env.EXAM_ASSETS)return make({error:'Crop not found'},404);
  const object=await env.EXAM_ASSETS.get(key);
  if(!object)return make({error:'Crop not found'},404);
  const bytes=new Uint8Array(await object.arrayBuffer());
  let base64='';
  for(let i=0;i<bytes.length;i+=12288)base64+=btoa(String.fromCharCode(...bytes.subarray(i,i+12288)));
  return make({base64,page:Number(object.customMetadata?.page),box:JSON.parse(object.customMetadata?.box||'[]')});
}

export async function missingSourceCrop(sourceKey,questions,assets){
  const sourceId=sourceKey?.slice(7);
  const keys=new Set(questions.flatMap(q=>[q.sourceAsset,...q.options.map(option=>option.sourceAsset)]).filter(key=>typeof key==='string'&&key.startsWith('crop/')));
  for(const key of keys){
    const match=assetPattern.exec(key);
    if(!match||match[1]!==sourceId||!await assets.head(key))return key;
  }
  return null;
}
