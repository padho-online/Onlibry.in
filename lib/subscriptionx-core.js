import { validDeliveryKey } from '../file-worker/delivery.js';

// lib/subscriptionx-core.js
// Vercel proxy for SubscriptionX and LoggerX.
//
// Responsibilities:
// 1. Verify the Firebase session (and admin flag for admin_* actions).
// 2. Forward only verified identity to the Cloudflare Worker via X-User-Id /
//    X-Admin-Id. Client-supplied userId values are never trusted.
// 3. After a successful purchase (or manual admin grant), mirror the resulting
//    D1 entitlement into the legacy Firestore user document so already-shipped
//    pages (FileViewer, MockTests, Quizzes) unlock without a separate cutover.

import { createHmac } from 'node:crypto';
import { auth, firestore } from './firebase-admin.js';
import { verifyIndexXAdmin } from './indexx-auth.js';

const WORKER_URL = (process.env.SUBSCRIPTION_WORKER_URL || 'https://onlibry-subscriptionx.mdhabibul12212141.workers.dev').replace(/\/$/, '');
const GATEWAY_SECRET = process.env.SUBSCRIPTION_GATEWAY_SECRET || process.env.EXAM_GATEWAY_SECRET || '';
const freshGatewayReady = true;

const USER_ACTIONS = new Set([
  'cart_quote',
  'cart_get',
  'cart_add',
  'cart_remove',
  'cart_clear',
  'saved_files',
  'save_file',
  'remove_saved_file',
  'my_subscriptions',
  'my_purchases',
  'my_notifications',
  'mark_notification_read',
  'create_order',
  'verify_payment',
  'reconcile_payment',
  'abandon_order',
  'cancel_autorenew',
  'explanation_status',
  'consume_explanation',
  'request_file_access',
  'request_exam_access',
  'evaluate_access_batch',
  'saved_collections',
  'save_collection'
]);

const OPTIONAL_USER_ACTIONS = new Set([
  'plans',
  'packages',
  'benefits',
  'evaluate_access',
  'file_delivery',
  'recommendations',
  'unlock_options',
  'validate_coupon',
  'log_event',
  'algorithm_discover',
  'algorithm_guest_discover',
  'algorithm_progress',
  'algorithm_preferences',
  'algorithm_feedback',
  'submit_feedback',
  'collection_quote',
  'public_top_current_affairs'
]);

function workerHeaders(extra = {}) {
  return {
    'Content-Type': 'application/json',
    ...(GATEWAY_SECRET ? { Authorization: 'Bearer ' + GATEWAY_SECRET } : {}),
    ...extra
  };
}

async function verifyUser(req) {
  const authorization = req.headers?.authorization || '';
  if (!authorization.startsWith('Bearer ')) return null;
  try {
    const decoded = await auth.verifyIdToken(authorization.slice(7), true);
    return decoded?.uid ? decoded : null;
  } catch {
    return null;
  }
}

function verifiedIdentity(decoded) {
  if (!decoded) return { userId: null, userName: null, userEmail: null };
  const email = typeof decoded.email === 'string' ? decoded.email.trim() : '';
  const name = typeof decoded.name === 'string' && decoded.name.trim()
    ? decoded.name.trim()
    : (email ? email.split('@')[0] : '');
  return {
    userId: decoded.uid || null,
    // Only verified token claims are forwarded. The Worker ignores any identity
    // the browser puts in the request body.
    userName: name ? name.slice(0, 120) : null,
    userEmail: email ? email.slice(0, 200) : null
  };
}

function cleanClientHeader(value, max = 320) {
  if (typeof value !== 'string') return '';
  let cleaned = '';
  for (const ch of value) {
    const code = ch.codePointAt(0);
    cleaned += code < 32 || code === 127 ? ' ' : ch;
  }
  return cleaned.trim().slice(0, max);
}

function getRequestHeader(headers, name) {
  if (!headers) return '';
  if (typeof headers.get === 'function') return headers.get(name) || '';
  const lower = name.toLowerCase();
  if (headers[lower] !== undefined) return headers[lower];
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) return Array.isArray(value) ? value[0] : value;
  }
  return '';
}

// Only non-identity browser signals needed to reject bots, prefetches and
// previews from canonical blog analytics. Never forwards identity headers.
function clientTrackingHeaders(req) {
  const pick = (source) => cleanClientHeader(getRequestHeader(req.headers, source));
  const result = {};
  const ua = pick('user-agent');
  if (ua) result['X-Client-User-Agent'] = ua;
  const secPurpose = pick('sec-purpose');
  if (secPurpose) result['X-Client-Sec-Purpose'] = secPurpose;
  const purpose = pick('purpose');
  if (purpose) result['X-Client-Purpose'] = purpose;
  const xPurpose = pick('x-purpose');
  if (xPurpose) result['X-Client-X-Purpose'] = xPurpose;
  const xMoz = pick('x-moz');
  if (xMoz) result['X-Client-X-Moz'] = xMoz;
  return result;
}

async function callWorker(action, { method = 'GET', query = {}, body, userId, adminId, userName, userNameEncoded, userEmail, clientHeaders } = {}) {
  if (!freshGatewayReady) throw Error('Fresh commercial gateway configuration is incomplete');
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query || {})) {
    if (value === undefined || value === null) continue;
    params.set(key, Array.isArray(value) ? String(value[0]) : String(value));
  }
  params.set('action', action);

  const headers = workerHeaders({
    ...(userId ? { 'X-User-Id': userId } : {}),
    ...(adminId ? { 'X-Admin-Id': adminId } : {}),
    ...(userName ? { 'X-User-Name': userName } : {}),
    ...(userNameEncoded ? { 'X-User-Name-Encoded': userNameEncoded } : {}),
    ...(userEmail ? { 'X-User-Email': userEmail } : {}),
    ...(clientHeaders || {})
  });

  const response = await fetch(`${WORKER_URL}?${params.toString()}`, {
    method,
    headers,
    body: ['POST', 'PUT', 'PATCH'].includes(method) ? JSON.stringify(body || {}) : undefined,
    signal: AbortSignal.timeout(20000)
  });

  const contentType = response.headers.get('content-type') || '';
  const disposition = response.headers.get('content-disposition') || '';
  const text = await response.text();

  if (contentType.includes('text/csv')) {
    return { status: response.status, contentType, disposition, text, data: {} };
  }

  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text || 'Invalid backend response' };
  }
  return { status: response.status, data, contentType, text, disposition };
}

export async function verifyBookEntitlement(userId, id) {
  if (!GATEWAY_SECRET) return null;
  const result = await callWorker('evaluate_access', { method: 'POST', userId, body: { resourceType: 'book', resourceId: id } });
  return result.status === 200 ? result.data.decision : null;
}

export async function isLegacyActivityExcluded(userId) {
  const result = await callWorker('internal_activity_excluded', { userId });
  if (result.status !== 200 || typeof result.data.excluded !== 'boolean') throw new Error('Activity exclusion status unavailable');
  return result.data.excluded;
}

export async function verifyExplanationAccess(userId, kind, id) {
  if (!userId || !['mock','quiz'].includes(kind)) return false;
  const result = await callWorker('evaluate_access', {method:'POST',userId,
    body:{resourceType:kind+'_explanation',resourceId:id}});
  return result.status === 200 && result.data?.decision?.allowed === true;
}

export async function checkExplanationAllowance(userId, kind, paperId, questionId) {
  if (!userId || !['mock','quiz'].includes(kind) || !paperId || !questionId) return null;
  const result = await callWorker('explanation_status', {
    method: 'GET', userId,
    query: { kind, paperId, questionId }
  });
  return result.status === 200 ? result.data : null;
}

export async function consumeExplanationAllowance(userId, kind, paperId, questionId) {
  if (!userId || !['mock','quiz'].includes(kind) || !paperId || !questionId) return null;
  const result = await callWorker('consume_explanation', {
    method: 'POST', userId, body: { kind, paperId, questionId }
  });
  return result.status === 200 ? result.data : null;
}

export async function reportExplanationReview(identity, review) {
  const {userId,userName}=verifiedIdentity(identity);
  const result=await callWorker('record_explanation_review',{method:'POST',userId,userNameEncoded:userName?encodeURIComponent(userName):null,body:review});
  return result.status===200&&result.data?.success===true;
}

export async function verifyExamEntitlement(userId,kind,paper) {
  // The caller supplies a verified Firebase UID and the current version's catalog data.
  const types=[...new Set([kind,paper.identityKind])].filter(type=>type==='mock'||type==='quiz');
  const result=await callWorker('evaluate_access',{method:'POST',userId,body:{
    resourceType:kind,resourceId:paper.id,category:paper.metadata?.category||paper.category,
    subject:paper.metadata?.subject||paper.subject,
    subcategory:paper.metadata?.subcategory||paper.metadata?.subCategory||paper.subcategory,
    tags:Array.isArray(paper.metadata?.tags)?paper.metadata.tags:[],
    year:paper.metadata?.year||null,title:paper.title||null,
    identityResourceType:types.find(type=>type!==kind),isFreeResource:paper.free===true
  }});
  return result.status === 200 && result.data?.decision?.allowed === true;
}

async function lookupDeliveryFile(id) {
  const origin = 'https://onlibry.mdhabibul12212141.workers.dev';
  const secret = process.env.FILE_DELIVERY_SECRET;
  if (!secret) return null;
  const metadata = new URL('/internal/file', origin);
  metadata.searchParams.set('id', id);
  const response = await fetch(metadata, {
    headers:{Authorization:'Bearer '+secret}, redirect:'error', signal:AbortSignal.timeout(8000)
  });
  return { response, secret, origin };
}

async function lookupPreviewPdf(id) {
  const secret = process.env.FILE_DELIVERY_SECRET;
  if (!secret) return null;
  const target = new URL('/internal/preview', 'https://onlibry.mdhabibul12212141.workers.dev');
  const response = await fetch(target, {
    method: 'POST',
    headers: {Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json'},
    body: JSON.stringify({id}),
    redirect: 'error',
    signal: AbortSignal.timeout(30_000)
  });
  return response;
}

async function issueFileDelivery(req, res, userId, { id, mode }) {
  if (req.method !== 'POST' || !['view', 'download', 'preview'].includes(mode) ||
      !validDeliveryKey(id)) {
    return res.status(400).json({error:'Invalid file request'});
  }
  const catalog = await lookupDeliveryFile(id);
  if (!catalog) return res.status(503).json({error:'Secure file delivery is unavailable'});
  const { response, secret, origin } = catalog;
  if (response.status === 404) return res.status(404).json({error:'File not found'});
  if (response.status === 403) return res.status(502).json({error:'File server authorization failed. Please retry or contact support.'});
  if (!response.ok) return res.status(502).json({error:'File catalog unavailable'});
  const file = await response.json();
  const catalogFile = {id:file.id, name:file.name, price:file.price, is_premium:file.is_premium, category:file.category};
  if (file.is_premium !== 0 && file.is_premium !== 1) return res.status(409).json({error:'File marking requires administrator review'});
  async function allowGuestPdf() {
    if (userId || !req.guestSample) return true;
    const allowed = await req.guestSample.claim('pdf', file.id);
    if (req.guestSample.cookie) res.setHeader('Set-Cookie', req.guestSample.cookie);
    if (!allowed) res.status(403).json({
      error:'You have used your guest PDF. Sign in to open another PDF.', code:'GUEST_SAMPLE_USED'
    });
    return allowed;
  }
  function signedFileUrl(grantMode, expiry) {
    const signature = createHmac('sha256',secret).update(JSON.stringify([file.id,grantMode,expiry])).digest('hex');
    const signedUrl = new URL('/' + grantMode + '/' + encodeURIComponent(file.objectKey), origin);
    signedUrl.searchParams.set('grant', expiry + '.' + signature);
    return signedUrl.href;
  }
  function freeView(decision) {
    const expiry = Math.floor(Date.now() / 1000) + 600;
    return res.json({url:signedFileUrl('view', expiry),expiresAt:expiry * 1000,decision,file:catalogFile});
  }
  if (file.is_premium === 0 && (mode === 'preview' || (mode === 'view' && !userId))) {
    if (!await allowGuestPdf()) return;
    return freeView();
  }
  if (!userId && mode !== 'preview') return res.status(401).json({error:'Sign in required',file:catalogFile});

  if (mode === 'preview') {
    const [previewResponse, offers] = await Promise.all([
      lookupPreviewPdf(file.id).catch(() => null),
      callWorker('unlock_options', {method:'POST',userId,body:{
        resourceType:'file',resourceId:file.id,category:file.category,folders:file.folders,
        title:file.name,year:file.created_at ? String(file.created_at).slice(0,4) : null,
        tags:typeof file.tags === 'string' ? file.tags.split(',').map(tag => tag.trim()).filter(Boolean) : []
      }}).catch(() => null)
    ]);
    const optionData = offers?.status === 200 ? offers.data : null;
    const optionFields = {
      file: catalogFile,
      options: optionData?.options || [],
      offerMessage: optionData?.message || 'Unlock options are temporarily unavailable.'
    };
    if (!previewResponse) return res.status(503).json({error:'Preview service is unavailable. Please retry.'});
    let preview = {};
    try { preview = await previewResponse.json(); } catch {}
    if (previewResponse.status === 404) return res.status(404).json({error:'This file is missing from storage'});
    if (previewResponse.status === 413)
      return res.status(413).json({error: preview.error || 'This PDF is too large to preview safely.'});
    if (!previewResponse.ok) {
      const status = [409, 422].includes(previewResponse.status) ? previewResponse.status : 502;
      return res.status(status).json({error: status === 409 ? 'This document does not support a sample preview.' :
        (preview.error || 'This document does not support a sample preview.')});
    }
    const totalPages = Number(preview.totalPages);
    if (!Number.isSafeInteger(totalPages) || totalPages < 1)
      return res.status(422).json({error:'This document does not support a sample preview.'});
    // Serve only the cached preview PDF (open pages only) under a short-lived grant.
    const expiry = Math.floor(Date.now() / 1000) + 600;
    if (!await allowGuestPdf()) return;
    return res.json({url:signedFileUrl('preview', expiry),totalPages,previewPattern:'3-open-2-locked',expiresAt:expiry * 1000,
      ...optionFields});
  }

  const result = await callWorker('evaluate_access', {method:'POST',userId,body:{
    resourceType:'file',resourceId:file.id,category:file.category,subcategory:file.subcategory,
    folders:file.folders,isFreeResource:file.is_premium === 0,
    tags:Array.isArray(file.tags) ? file.tags : String(file.tags || '').split(',').map(tag=>tag.trim()).filter(Boolean),
    year:file.created_at?String(file.created_at).slice(0,4):null,title:file.name||null
  }});
  if (result.status !== 200 || !result.data?.decision) {
    if (file.is_premium === 0 && mode === 'view') return freeView();
    return res.status(502).json({error:'File access could not be verified'});
  }
  const decision = result.data.decision;
  const allowed = decision.allowed && (mode === 'view' || decision.downloadAllowed);
  const accessExpiresAt = mode === 'download'
    ? Math.min(decision.expiresAt ?? Infinity, decision.downloadExpiresAt ?? Infinity)
    : decision.expiresAt;
  if (file.is_premium === 0 && mode === 'view') return freeView(decision);
  if (!allowed) return res.status(403).json({error:'Your access does not include this file operation',file:catalogFile});

  const now = Math.floor(Date.now() / 1000);
  const expiry = Math.min(now + 600, accessExpiresAt == null ? Infinity : Math.floor(accessExpiresAt / 1000));
  if (expiry <= now) return res.status(403).json({error:'Your access has expired',file:catalogFile});
  return res.json({url:signedFileUrl(mode, expiry),expiresAt:expiry * 1000,decision,file:catalogFile});
}

async function proposeCommercialForm(req, res, adminId, {kind,prompt,current}) {
  if(req.method!=='POST' || !['plan','package'].includes(kind) ||
     typeof prompt!=='string' || !prompt.trim() || prompt.length>1800) {
    return res.status(400).json({error:'Enter a plan or package instruction of up to 1800 characters'});
  }
  let catalog;
  let packages;
  try {
    [catalog, packages] = await Promise.all([
      callWorker('admin_catalog',{adminId}),
      kind==='plan'?callWorker('admin_packages',{adminId}):null
    ]);
  } catch {
    return res.status(502).json({error:'Could not load the live catalog and packages'});
  }
  if(catalog.status!==200 || (packages && packages.status!==200)) {
    return res.status(502).json({error:'Could not load the live catalog and packages'});
  }
  const source=catalog.data?.catalog || {};
  const categories=source.categories || [];
  const options={
    categories,
    packages:(packages?.data?.packages || []).filter(pkg=>pkg.status==='active'),
    content:[
      ...categories.map(name=>({type:'category',id:name,name})),
      {type:'file',id:'*',name:'All PDFs'},
      {type:'mock',id:'*',name:'All mock tests'},
      {type:'quiz',id:'*',name:'All quizzes'},
      ...(source.files||[]),
      ...(source.mocktests||[]),
      ...(source.quizzes||[])
    ]
  };
  // Only pass a small, known shape of the current editor state to Gemini.
  const safeCurrent = current && typeof current==='object' && !Array.isArray(current) ? {
    id: typeof current.id==='string'?current.id.slice(0,80):undefined,
    name: typeof current.name==='string'?current.name.slice(0,120):undefined,
    description: typeof current.description==='string'?current.description.slice(0,800):undefined,
    category: typeof current.category==='string'?current.category.slice(0,120):undefined,
    plan_type: typeof current.plan_type==='string'?current.plan_type.slice(0,40):undefined,
    inclusion_mode: typeof current.inclusion_mode==='string'?current.inclusion_mode.slice(0,20):undefined,
    selling_price: typeof current.selling_price==='number'||typeof current.selling_price==='string'?Number(current.selling_price):undefined,
    original_price: typeof current.original_price==='number'||typeof current.original_price==='string'?Number(current.original_price):undefined,
    validity_duration: typeof current.validity_duration==='number'||typeof current.validity_duration==='string'?Number(current.validity_duration):undefined,
    validity_unit: typeof current.validity_unit==='string'?current.validity_unit.slice(0,20):undefined,
    status: typeof current.status==='string'?current.status.slice(0,20):undefined,
    visibility: typeof current.visibility==='string'?current.visibility.slice(0,20):undefined,
    included_benefits: Array.isArray(current.included_benefits)?current.included_benefits.slice(0,30).map(x=>String(x).slice(0,120)):undefined,
    excluded_benefits: Array.isArray(current.excluded_benefits)?current.excluded_benefits.slice(0,30).map(x=>String(x).slice(0,120)):undefined,
    packageIds: Array.isArray(current.packageIds)?current.packageIds.slice(0,30).map(x=>String(x).slice(0,80)):undefined,
    included_content: Array.isArray(current.included_content)?current.included_content.slice(0,100).map(item=>({type:String(item?.type||'').slice(0,20),id:String(item?.id||'').slice(0,240)})):undefined,
    ad_free_benefits: typeof current.ad_free_benefits==='boolean'?current.ad_free_benefits:undefined,
    download_permissions: typeof current.download_permissions==='boolean'?current.download_permissions:undefined
  } : null;
  const cleanCurrent = safeCurrent && Object.fromEntries(Object.entries(safeCurrent).filter(([,value])=>value!==undefined && !(typeof value==='number'&&!Number.isFinite(value))));
  const {propose}=await import('./commercial-proposal.js');
  const proposal=await propose(kind,prompt.trim(),options,cleanCurrent && Object.keys(cleanCurrent).length?cleanCurrent:null);
  return res.json({success:true,...proposal});
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  const action = String(req.query?.action || req.body?.action || '');
  if (['internal_algorithm_verified_activity', 'internal_activity_excluded'].includes(action)) return res.status(404).json({error:'Unknown action'});
  if (!action) return res.status(400).json({ error: 'Missing action' });
  if (action === 'create_order' && process.env.ONLIBRY_PUBLIC_CHECKOUT_PAUSED === 'true') {
    return res.status(503).json({error:'Public checkout is paused'});
  }


  if (!freshGatewayReady) {
    return res.status(503).json({error:'Fresh commercial gateway configuration is incomplete'});
  }

  if (GATEWAY_SECRET === '' && process.env.NODE_ENV === 'production') {
    return res.status(503).json({ error: 'SubscriptionX gateway secret is not configured' });
  }

  const query = { ...(req.query || {}) };
  delete query.engine;
  delete query.action;
  delete query.userId;
  delete query.adminId;

  const body = action==='log_event' && Array.isArray(req.body) ? req.body.slice(0,50) :
    req.body && typeof req.body === 'object' ? {...req.body} : {};
  delete body.userId;
  delete body.adminId;
  if (action !== 'admin_update_subscription') delete body.action;

  let userId = null;
  let adminId = null;
  let userName = null;
  let userEmail = null;

  if (action.startsWith('admin_')) {
    const admin = await verifyIndexXAdmin(req);
    if (!admin.allowed) {
      return res.status(admin.status || 403).json({ error: 'SubscriptionX admin authorization required' });
    }
    adminId = admin.uid;
    if (action === 'admin_grant_access') body.userId = req.body?.userId;
    userName = admin.name || null;
    userEmail = admin.email || null;
  } else if (USER_ACTIONS.has(action)) {
    const decoded = await verifyUser(req);
    if (!decoded) return res.status(401).json({ error: 'Sign in required' });
    ({ userId, userName, userEmail } = verifiedIdentity(decoded));
  } else if (OPTIONAL_USER_ACTIONS.has(action)) {
    const decoded = await verifyUser(req);
    if (action === 'log_event' && req.headers.authorization && !decoded) {
      return res.status(401).json({ error: 'Activity user could not be verified' });
    }
    ({ userId, userName, userEmail } = verifiedIdentity(decoded));
  }

  try {
    delete body.legacyOwnedIds;
    delete body.individualCoveredIds;
    delete body.unresolvedHistoricalIds;
    delete body.ownershipVerificationPending;

    if (action === 'create_order' &&
        body.itemType !== undefined &&
        (typeof body.itemType !== 'string' ||
         !['plan','package','benefit','individual','collection','cart'].includes(body.itemType))) {
      return res.status(400).json({error:'Invalid purchase type'});
    }

    if (action === 'collection_quote' || action === 'create_order' && body.itemType === 'collection') {
      if (req.method !== 'POST') return res.status(405).json({ error:'Method not allowed' });
      delete body.legacyOwnedIds;
      delete body.individualCoveredIds;
      delete body.unresolvedHistoricalIds;
      delete body.ownershipVerificationPending;


    }
    if (
      action === 'create_order' &&
      body.itemType === 'cart'
    ) {
      if (!userId) {
        return res.status(401).json({
          error: 'Sign in required'
        });
      }

      if (req.method !== 'POST') {
        return res.status(405).json({
          error: 'Method not allowed'
        });
      }

      if (!Array.isArray(body.items) ||
          body.items.length < 1 ||
          body.items.length > 30 ||
          typeof body.quoteKey !== 'string' ||
          !/^[a-f0-9]{64}$/.test(body.quoteKey)) {
        return res.status(400).json({
          error: 'Invalid Cart checkout request'
        });
      }

      const items = body.items.map(item => ({
        id: item?.id,
        type: item?.type
      }));

      const quoteKey = body.quoteKey;

      // Accept only resource identities and quote key.
      // Never trust client price or ownership metadata.

      for (const key of Object.keys(body)) {
        delete body[key];
      }

      body.itemType = 'cart';
      body.items = items;
      body.quoteKey = quoteKey;
    }

    if (action === 'cart_quote') {
      if (!userId) {
        return res.status(401).json({
          error: 'Sign in required'
        });
      }

      if (req.method !== 'POST') {
        return res.status(405).json({
          error: 'Method not allowed'
        });
      }

      if (!Array.isArray(body.items) ||
          body.items.length < 1 ||
          body.items.length > 30) {
        return res.status(400).json({
          error: 'Invalid Cart items'
        });
      }

      const items = body.items.map(item => ({
        id: item?.id,
        type: item?.type
      }));

      // Discard all client-supplied prices,
      // ownership flags and entitlement metadata.

      for (const key of Object.keys(body)) {
        delete body[key];
      }

      body.items = items;
    }

    if (action === 'evaluate_access_batch') {
      if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
      const resourceType = body.resourceType;
      const resourceIds = Array.isArray(body.resourceIds)
        ? body.resourceIds.filter(id => typeof id === 'string' && id.trim() && id.length <= 160).slice(0, 100)
        : [];
      for (const key of Object.keys(body)) delete body[key];
      Object.assign(body, { resourceType, resourceIds });
    }
    if (action === 'evaluate_access' || action === 'unlock_options') {
      const {resourceType, resourceId, questionId} = body;
      const requestedAction = action === 'unlock_options' ? req.body?.action : undefined;
      for (const key of Object.keys(body)) delete body[key];
      Object.assign(body, {resourceType, resourceId, action:requestedAction, questionId, lookupCatalog:true});
    }
    if (['saved_files', 'save_file', 'remove_saved_file'].includes(action)) {
      if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
      const secret = process.env.CATALOG_ADMIN_SECRET;
      if (!secret) return res.status(503).json({ error: 'Saved files unavailable' });
      const origin = 'https://onlibry-main-api.mdhabibul12212141.workers.dev';
      const headers = { 'X-Admin-Key': secret, 'Content-Type': 'application/json' };
      const options = { headers, redirect: 'error', signal: AbortSignal.timeout(15000) };
      let upstream;
      if (action === 'saved_files') {
        upstream = await fetch(origin + '/api/saved/user/' + encodeURIComponent(userId), options);
      } else {
        const { fileId, fileName } = body;
        if (typeof fileId !== 'string' || !fileId.trim() || fileId.length > 750) {
          return res.status(400).json({ error: 'Invalid file ID' });
        }
        const save = action === 'save_file';
        upstream = await fetch(origin + (save ? '/api/saved/save' : '/api/saved/remove'), {
          ...options,
          method: save ? 'POST' : 'DELETE',
          body: JSON.stringify({ userId, fileId, fileName: String(fileName ?? '').slice(0, 300) }),
        });
      }
      return res.status(upstream.status).json(await upstream.json());
    }
    if (['cart_get','cart_add','cart_remove','cart_clear'].includes(action)) {
      if (!userId) return res.status(401).json({error:'Sign in required'});
      if (req.method !== 'POST')
        return res.status(405).json({error:'Method not allowed'});

      const secret = process.env.CATALOG_ADMIN_SECRET;
      if (!secret)
        return res.status(503).json({error:'Cart service unavailable'});

      const origin = 'https://onlibry-main-api.mdhabibul12212141.workers.dev';
      let path;
      let method;
      let payload;

      if (action === 'cart_get') {
        path = '/api/cart/' + encodeURIComponent(userId);
        method = 'GET';
      } else if (action === 'cart_clear') {
        path = '/api/cart/clear/' + encodeURIComponent(userId);
        method = 'DELETE';
      } else {
        const id = body.fileId;
        if (typeof id !== 'string' || !id.trim() || id.length > 250)
          return res.status(400).json({error:'Invalid item ID'});

        if (action === 'cart_add') {
          const type = body.itemType || 'file';
          if (!['file','subscriptionx-file','mock','mocktest','quiz'].includes(type))
            return res.status(400).json({error:'Invalid item type'});

          path = '/api/cart/add';
          method = 'POST';
          payload = {
            userId,
            fileId: id,
            fileName: String(body.fileName || '').slice(0,300),
            price: Number.isFinite(Number(body.price))
              ? Math.max(0, Number(body.price)) : 0,
            itemType: type
          };
        } else {
          path = '/api/cart/remove';
          method = 'DELETE';
          const type = body.itemType || 'file';

          if (!['file','subscriptionx-file','mock','mocktest','quiz'].includes(type)) {
            return res.status(400).json({
              error:'Invalid item type'
            });
          }

          payload = {
            userId,
            fileId:id,
            itemType:type
          };
        }
      }

      const upstream = await fetch(origin + path, {
        method,
        redirect:'error',
        signal:AbortSignal.timeout(15000),
        headers:{
          'X-Admin-Key':secret,
          'Content-Type':'application/json'
        },
        ...(payload ? {body:JSON.stringify(payload)} : {})
      });

      return res.status(upstream.status).json(await upstream.json());
    }

    if (action==='admin_commercial_proposal') return await proposeCommercialForm(req,res,adminId,body);
    if (action==='file_delivery') return await issueFileDelivery(req,res,userId,body);
    if (action === 'submit_feedback') {
      if (req.method !== 'POST') return res.status(405).json({error:'Method not allowed'});
      if (!userId) {
        const forwarded = String(req.headers?.['x-vercel-forwarded-for'] || '').split(',')[0].trim();
        const address = forwarded || req.socket?.remoteAddress || 'unknown';
        body.guestKey = createHmac('sha256', GATEWAY_SECRET).update(address).digest('hex');
      }
    }
    if (action === 'request_file_access') {
      if (req.method !== 'POST' || !validDeliveryKey(body.fileId))
        return res.status(400).json({error:'Invalid file request'});
      const catalog = await lookupDeliveryFile(body.fileId);
      if (!catalog) return res.status(503).json({error:'File catalog unavailable'});
      if (catalog.response.status === 404) return res.status(404).json({error:'File not found'});
      if (!catalog.response.ok) return res.status(502).json({error:'File catalog unavailable'});
      const file = await catalog.response.json();
      if (file.is_premium !== 1)
        return res.status(409).json({error:'Only published paid files can be requested'});
      body.fileId = file.id;
      body.fileName = file.name;
    }
    if (action === 'create_order' && body.itemType === 'individual' && String(body.resourceType || '').trim().toLowerCase() !== 'book') {
      const access = await callWorker('evaluate_access', {method:'POST', userId, body:{
        resourceType:body.resourceType, resourceId:body.itemId
      }});
      if (access.status !== 200 || !access.data?.decision)
        return res.status(502).json({error:'Existing access could not be checked. Please retry.'});
      if (access.data.decision.allowed)
        return res.status(409).json({error:'You already have access to this item.'});
    }
    if (action==='admin_analytics' && req.method==='GET' && query.section==='exams') {
      const url=new URL('/admin/analytics',process.env.EXAM_ENGINE_URL||'');
      if(url.protocol!=='https:'||url.port||url.username||url.password||
          !/^examenginex(?:-staging)?\.[a-z0-9-]+\.workers\.dev$/.test(url.hostname)||!process.env.EXAM_GATEWAY_SECRET){
        throw Error('Exam analytics gateway is unavailable');
      }
      const response=await fetch(url,{headers:{Authorization:'Bearer '+process.env.EXAM_GATEWAY_SECRET},
        redirect:'error',signal:AbortSignal.timeout(12000)});
      if(!response.ok)return res.status(502).json({error:'Exam analytics could not be loaded'});
      return res.json({success:true,section:'exams',data:await response.json()});
    }
    const result = await callWorker(action, {
      method: req.method === 'GET' ? 'GET' : 'POST',
      query,
      body,
      userId,
      adminId,
      userName,
      userEmail,
      ...(action === 'log_event' ? { clientHeaders: clientTrackingHeaders(req) } : {})
    });

    if (result.contentType?.includes('text/csv')) {
      res.setHeader('Content-Type', result.contentType || 'text/csv; charset=utf-8');
      if (result.disposition) res.setHeader('Content-Disposition', result.disposition);
      return res.status(result.status).send(result.text);
    }

    return res.status(result.status).json(result.data);
  } catch (error) {
    if(action==='admin_commercial_proposal') {
      return res.status(error.status===503 ? 503 : 502).json({error:'Could not generate a plan draft: '+String(error.message||'catalog unavailable').slice(0,200)});
    }
    console.error('SubscriptionX Proxy Error:', error.stack || error.message);
    return res.status(502).json({ error: 'SubscriptionX backend service did not respond' });
  }
}
