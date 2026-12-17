import {cleanupDeletedAssets,deleteCombinedPost,deletePendingPost} from '../lib/instagram-post-deletion.js';
import {dashboardAttentionCount,dashboardPage,dashboardSettings,invalidateDashboard} from '../lib/instagram-dashboard.js';
import {autoApprovalSettings,configureAutoApproval,autoApproveTick} from '../lib/autoapproval-core.js';
import {publishAction,publishOverview} from "../lib/autopublish-core.js";
import {approvalAction,approvalOverview} from '../lib/approval-core.js';
import {composeAction,composeOverview} from '../lib/autocompose-core.js';
import {configureCurrentAffairs,currentAffairsSettings} from '../lib/currentaffairs-mode.js';
import {currentAffairsOverview,currentAffairsTick,reconcileCombined,reconcileModeSwitch} from '../lib/currentaffairs-combined.js';
import {reconcileIndividualCurrentAffairs} from '../lib/currentaffairs-guard.js';
import {timingSafeEqual} from 'node:crypto';
import {verifyIndexXAdmin} from '../lib/indexx-auth.js';
import {templateLibrary,readTemplate,writeTemplate} from '../lib/instagram-template-store.js';
import {manualTemplateRender,renderPage,renderOne,renderOverview,configureRender,manageRender,overrideRender} from '../lib/autorender-core.js';
const scheduledStages={
  tick:()=>renderOne(),
  'compose-tick':()=>composeAction({action:'compose-generate'},false),
  'approval-tick':autoApproveTick,
  'transfer-tick':()=>publishAction({action:'transfer'},false),
  'combined-tick':currentAffairsTick,
  'combined-reconcile-tick':()=>reconcileCombined(Date.now(),1),
  'individual-reconcile-tick':()=>reconcileIndividualCurrentAffairs({maxChanges:2}),
  'cleanup-tick':cleanupDeletedAssets,
};
export default async function handler(req,res){res.setHeader('Cache-Control','no-store');try{
const action=req.query.action;
if(req.method==='POST'&&Object.hasOwn(scheduledStages,action)){
  const secret=Buffer.from(process.env.SCHEDULERX_SECRET||''),supplied=req.headers['x-scheduler-secret'];
  if(typeof supplied!=='string'||secret.length<32||secret.length!==Buffer.byteLength(supplied)||!timingSafeEqual(secret,Buffer.from(supplied)))
    return res.status(401).json({error:'Unauthorized scheduler'});
  return res.json({data:await scheduledStages[action]()});
}
const admin=await verifyIndexXAdmin(req);if(!admin.allowed)return res.status(admin.status).json({error:'Admin access required'});
// Every admin POST here carries JSON settings. A host that forgets to parse
// the body must fail loudly instead of validating an empty object.
if(req.method==='POST'&&(!req.body||typeof req.body!=='object'))return res.status(400).json({error:'Request body was not received; reload the page and try again'});
if(req.query.action==='templates'){
  if(req.method==='GET')return res.json({data:req.query.id?await readTemplate(req.query.id,true):await templateLibrary()});
  if(req.method==='POST')return res.json({data:req.body?.action==='render-manual'?await manualTemplateRender(req.body):await writeTemplate(req.body||{},admin.uid)});
  return res.status(405).end();
}
if(req.query.action==='attention-count'){
  if(req.method!=='GET')return res.status(405).end();
  return res.json({data:await dashboardAttentionCount()});
}
if(['delete-post','delete-published-record','reconcile-post'].includes(req.query.action)){
  if(req.method!=='POST')return res.status(405).end();
  const reconcile=req.query.action==='reconcile-post';
  const removePublished=req.query.action==='delete-published-record';
  if(reconcile&&req.body?.confirmedUnpublished!==true)return res.status(400).json({error:'Confirm that you checked Instagram and Facebook history'});
  if(removePublished&&req.body?.confirmedInternalDeletion!==true)return res.status(400).json({error:'Confirm permanent deletion of the Onlibry record'});
  const data=removePublished&&req.body?.combined===true ? await deleteCombinedPost(req.body.id,admin.uid,req.body.confirmedUncertain===true) :
    await deletePendingPost(req.body?.id,{reconcile,removePublished,internalAny:removePublished&&req.body?.allStatuses===true,confirmedUncertain:req.body?.confirmedUncertain===true,uid:admin.uid});
  invalidateDashboard();
  return res.json({data});
}
if(req.query.action==='dashboard-settings'){
  if(req.method!=='GET')return res.status(405).end();
  return res.json({data:await dashboardSettings()});
}
if(req.query.action==='posts-page'){
  if(req.method!=='GET')return res.status(405).end();
  if(req.query.tab!==undefined){
    const {tab,filter='active',search='',page='0',fresh}=req.query;
    if(!['Posts','Published history'].includes(tab) ||
      !['active','all','published','archived','review','scheduled','attention','render','compose'].includes(filter) ||
      typeof search!=='string'||typeof page!=='string'||!/^\d+$/.test(page)||!Number.isSafeInteger(Number(page))){
      return res.status(400).json({error:'Invalid dashboard query'});
    }
    return res.json({data:await dashboardPage({tab,filter,search,page:Number(page),fresh:fresh==='1'})});
  }
  const {afterTime,afterId}=req.query;
  let cursor=null;
  if(afterTime!==undefined || afterId!==undefined){
    if(typeof afterTime!=='string' || !/^[0-9]+$/.test(afterTime) || !Number.isSafeInteger(Number(afterTime)) || typeof afterId!=='string' || !/^[a-f0-9]{64}$/.test(afterId)){
      return res.status(400).json({error:'Invalid page cursor'});
    }
    cursor={detectedAt:Number(afterTime),id:afterId};
  }
  return res.json({data:await renderPage(cursor)});
}
if(req.query.action==='autoapproval'){if(req.method==='GET')return res.json({data:await autoApprovalSettings()});if(req.method==='POST')return res.json({data:await configureAutoApproval(req.body||{},admin.uid)});return res.status(405).end();}if(req.query.action==='autopublish'){if(req.method==='GET')return res.json({data:await publishOverview()});if(req.method==='POST')return res.json({data:await publishAction(req.body||{})});return res.status(405).end();}if(req.query.action==='approval'){if(req.method==='GET')return res.json({data:await approvalOverview()});if(req.method==='POST')return res.json({data:await approvalAction(req.body||{},admin.uid)});return res.status(405).end();}if(req.query.action==='compose'){if(req.method==='GET')return res.json({data:await composeOverview()});if(req.method==='POST')return res.json({data:await composeAction(req.body||{})});return res.status(405).end();}if(req.query.action==='current-affairs'){if(req.method==='GET')return res.json({data:await currentAffairsOverview()});if(req.method==='POST'){const saved=await configureCurrentAffairs(req.body||{},admin.uid);if(saved.changed)invalidateDashboard();const switched=saved.changed?await reconcileModeSwitch({to:saved.after}).catch(()=>({cancelled:0})):{cancelled:0};return res.json({data:{...saved,...switched,settings:await currentAffairsSettings()}});}return res.status(405).end();}if(req.method==='GET')return res.json({data:await renderOverview()});if(req.method!=='POST')return res.status(405).end();if(req.body?.action==='source-override')return res.json({data:await overrideRender(req.body,admin.uid)});if(req.body?.action==='configure'){await configureRender(req.body.enabled);return res.json({data:true});}if(['reset','archive','published','restore'].includes(req.body?.action)){await manageRender(req.body.id,req.body.action);return res.json({data:true});}if(req.body?.action==='render')return res.json({data:await renderOne(req.body.id,true)});return res.status(400).json({error:'Unknown action'});}catch(e){return res.status(502).json({error:String(e.message).slice(0,300)});}}
