import {issueUploadGrant,MAX_SOURCE_BYTES,SOURCE_TYPES,uploadOrigin} from '../examenginex/source-upload.js';
import {verifyIndexXAdmin} from './indexx-auth.js';
import {auth, firestore} from './firebase-admin.js';
import {importExamSheet} from './exam-sheet-import.js';
import {createHash} from 'node:crypto';

const WORKER_HOST = /^examenginex(?:-staging)?\.[a-z0-9-]+\.workers\.dev$/;

const ownerForUid = uid => 'firebase:' + createHash('sha256').update(uid).digest('hex');
const identityCacheTtl = 5 * 60 * 1000;
let identityDirectory;

async function activityIdentities(items) {
  const owners = new Set(items.map(item => item.owner).filter(owner => typeof owner === 'string' && /^firebase:[a-f0-9]{64}$/.test(owner)));
  if (!owners.size) return new Map();

  if (!identityDirectory || identityDirectory.expiresAt <= Date.now()) {
    identityDirectory = { accounts: new Map(), expiresAt: Date.now() + identityCacheTtl };
  }
  const directory = identityDirectory;
  const missingOwners = () => [...owners].some(owner => !directory.accounts.has(owner));

  // Historical exam and activity rows store only hashed owners. Resolve them inside the admin gateway.
  try {
    while (directory.cursor !== null && missingOwners()) {
      directory.loading ??= auth.listUsers(1000, directory.cursor).then(page => {
        for (const account of page.users) {
          directory.accounts.set(ownerForUid(account.uid), {
            userId: account.uid,
            name: account.displayName?.trim() || null
          });
        }
        directory.cursor = page.pageToken || null;
      }).finally(() => { directory.loading = null; });
      await directory.loading;
    }
  } catch (error) {
    console.warn('ExamEngineX activity account lookup failed', error.code);
  }

  const accounts = new Map([...owners].flatMap(owner => {
    const account = directory.accounts.get(owner);
    return account ? [[owner, account]] : [];
  }));
  const unnamed = [...accounts].filter(([, account]) => !account.name);
  if (unnamed.length) {
    try {
      const users = firestore.collection('users');
      const profiles = await firestore.getAll(
        ...unnamed.map(([, account]) => users.doc(account.userId)),
        { fieldMask: ['displayName'] }
      );
      for (const profile of profiles) {
        const name = profile.get('displayName');
        const owner = ownerForUid(profile.id);
        if (accounts.has(owner) && typeof name === 'string' && name.trim()) {
          const account = { ...accounts.get(owner), name: name.trim() };
          directory.accounts.set(owner, account);
          accounts.set(owner, account);
        }
      }
    } catch (error) {
      console.warn('ExamEngineX activity profile lookup failed', error.code);
    }
  }
  return accounts;
}

function engineUrl() {
  const {EXAM_ADMIN_URL,EXAM_ENGINE_URL}=process.env;
  // The staging Worker is retired. Admin operations use the explicit admin
  // endpoint when configured, otherwise the single production engine.
  return EXAM_ADMIN_URL||EXAM_ENGINE_URL;
}

export default async function handler(req,res){
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
  const {EXAM_GATEWAY_SECRET}=process.env;
  const endpoint=engineUrl();
  if(!endpoint||!EXAM_GATEWAY_SECRET)return res.status(503).json({error:'ExamEngineX connection is disabled'});
  const admin=await verifyIndexXAdmin(req);
  if(!admin.allowed)return res.status(admin.status).json({error:'ExamEngineX admin access required'});
  const input=req.body||{};
  if(input.action==='importSheet'){
    try{return res.json(await importExamSheet(input.sheet));}
    catch(error){return res.status(422).json({error:error.message});}
  }
  if(input.action==='sourceGrant'){
    const origin=uploadOrigin(req.headers.origin);
    if(!origin)return res.status(403).json({error:'Use the Onlibry admin page to upload'});
    if(!SOURCE_TYPES.has(input.mime)||!Number.isSafeInteger(input.size)||input.size<1||!/^[a-f0-9]{64}$/.test(input.hash||'')){
      return res.status(400).json({error:'Invalid PDF, image or text source'});
    }
    if(input.size>MAX_SOURCE_BYTES)return res.status(413).json({error:'This processing route supports a 14 MiB source. Split larger papers into smaller PDFs.'});
    try{
      const target=new URL(endpoint);
      if(target.protocol!=='https:'||target.username||target.password||target.port||!WORKER_HOST.test(target.hostname))throw Error('Invalid Worker');
      const grant=await issueUploadGrant(EXAM_GATEWAY_SECRET,{origin,mime:input.mime,size:input.size,hash:input.hash,examHint:input.examHint});
      return res.json({url:new URL('/source-upload',target).href,grant});
    }catch{return res.status(503).json({error:'ExamEngineX upload connection is unavailable'});}
  }
  const versionOk=/^[a-f0-9]{64}$/.test(input.id||'');
  const pathFor={
    activity:()=>'/admin/activity',
    legacyActivity:()=>'/admin/activity/legacy',
    crop:()=>/^crop\/[a-f0-9]{64}\/[a-f0-9]{64}$/.test(input.id)?'/admin/assets/'+input.id:null,
    explanation:()=>'/admin/explanations',
    attemptExplanation:()=>/^[a-f0-9-]{36}$/i.test(input.id)?'/attempts/'+input.id+'/explanations':null,
    attemptExplanationStatus:()=>/^[a-f0-9-]{36}$/i.test(input.id)?'/attempts/'+input.id+'/explanations?'+new URLSearchParams({questionId:String(input.data?.questionId||''),language:String(input.data?.language||'en')}):null,
    explanationList:()=>'/admin/explanations?'+new URLSearchParams({version:String(input.version||input.id||'')}),
    bank:()=>'/admin/bank?'+new URLSearchParams({version:String(input.version||''),after:String(input.after||''),q:String(input.q||''),kind:String(input.kind||''),state:String(input.state||'')}),
    audit:()=>versionOk?'/admin/audit?'+new URLSearchParams({version:input.id}):null,
    finalKey:()=>versionOk?'/admin/jobs/'+input.id+'/official-key':null,
    sourceAudit:()=>versionOk?'/admin/jobs/'+input.id+'/source-audit':null,
    job:()=>versionOk?'/admin/jobs/'+input.id:null,
    exams:()=>'/admin/exams',
    archive:()=>'/admin/archive',
    unpublish:()=>'/admin/unpublish',
    jobs:()=>'/admin/jobs',
    retryJob:()=>versionOk?'/admin/jobs/'+input.id+'/retry':null,
    draft:()=>'/admin/drafts',
    loadDraft:()=>versionOk?'/admin/drafts/'+input.id:null,
    deleteDraft:()=>versionOk?'/admin/drafts/'+input.id:null,
    publish:()=>'/admin/publish',
    bulkExport:()=>'/admin/bulk/export',
    bulkPreview:()=>'/admin/bulk/preview',
    bulkApply:()=>'/admin/bulk/apply',
    bulkRollback:()=>'/admin/bulk/rollback',
    bulkHistory:()=>'/admin/bulk/history',
    bulkSettings:()=>'/admin/bulk/settings',
    bulkSettingsSave:()=>'/admin/bulk/settings',
    bulkTaxonomy:()=>'/admin/bulk/taxonomy',
    bulkTaxonomySave:()=>'/admin/bulk/taxonomy',
    bulkTaxonomyDelete:()=>'/admin/bulk/taxonomy/delete',
    bulkGas:()=>'/admin/bulk/gas',
    start:()=>'/attempts',
    attempt:()=>/^[a-f0-9-]{36}$/i.test(input.id)?'/attempts/'+input.id:null,
    save:()=>/^[a-f0-9-]{36}$/i.test(input.id)?'/attempts/'+input.id+'/answers':null,
    submit:()=>/^[a-f0-9-]{36}$/i.test(input.id)?'/attempts/'+input.id+'/submit':null
  };
  if(!Object.hasOwn(pathFor,input.action))return res.status(400).json({error:'Unsupported operation'});
  const path=pathFor[input.action]();
  if(!path)return res.status(400).json({error:'Invalid ID'});
  const method=['exams','jobs','job','attempt','loadDraft','bank','explanationList','attemptExplanationStatus','crop','audit','bulkExport','bulkHistory','bulkSettings','bulkTaxonomy'].includes(input.action)?'GET':['save','finalKey','sourceAudit'].includes(input.action)?'PUT':'POST';
  let data=input.data||{};
  if(input.action==='activity'){
    const {uid='',kind='',before}=data;
    if(typeof uid!=='string'||uid.length>128)return res.status(400).json({error:'Invalid user ID'});
    data={kind,before,owner:uid?ownerForUid(uid):''};
  }
  if(input.action==='legacyActivity'){
    const filters = data.delete === true ? data.filters : data;
    if (filters) {
      const {uid='',kind='',q='',auth='',from='',to=''} = filters;
      if (typeof uid !== 'string' || uid.length > 128) return res.status(400).json({error:'Invalid user ID'});
      const selection = {kind,q,auth,from,to,owner:uid?ownerForUid(uid):''};
      data = data.delete === true ? {delete:true,confirm:data.confirm,snapshot:data.snapshot,filters:selection} :
        {...selection,before:data.before,snapshot:data.snapshot};
    }
  }
  const body=method==='GET'?undefined:JSON.stringify(data);
  try{
    const target=new URL(endpoint);
    if(target.protocol!=='https:'||target.username||target.password||target.port||!WORKER_HOST.test(target.hostname)){
      return res.status(503).json({error:'Invalid ExamEngineX endpoint'});
    }
    const response=await fetch(new URL(path,target),{
      method,body,redirect:'error',signal:AbortSignal.timeout(18000),
      headers:{Authorization:'Bearer '+EXAM_GATEWAY_SECRET,'Content-Type':'application/json',
        'X-Exam-Owner':ownerForUid(admin.uid)}
    });
    const payload = await response.json();
    if (['activity','legacyActivity'].includes(input.action) && response.ok && Array.isArray(payload.items)) {
      const identities = await activityIdentities(payload.items);
      payload.items = payload.items.map(({owner, ...item}) => ({
        ...item,
        userId: identities.get(owner)?.userId ?? null,
        name: identities.get(owner)?.name ?? null,
        guest: typeof owner === 'string' && owner.startsWith('guest:')
      }));
    }
    return res.status(response.status).json(payload);
  }catch{
    return res.status(502).json({error:'ExamEngineX did not respond'});
  }
}
