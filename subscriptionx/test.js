// subscriptionx/test.js
// Unit + integration tests for the SubscriptionX worker core.

import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import worker, {
  expiryFrom,
  evaluateAccess,
  filePackageCovers,
  grantExplanationPermission,
  generateRecommendations,
  computeCouponDiscount,
  validateCoupon,
  hmacSha256Hex,
  verifyRazorpaySignature,
  scopeMetadata
} from './worker.js';

const sql = new DatabaseSync(':memory:');
for (const file of readdirSync(new URL('./migrations/', import.meta.url)).filter(name => /^\d{4}_.+\.sql$/.test(name)).sort()) {
  sql.exec(readFileSync(new URL(`./migrations/${file}`, import.meta.url), 'utf8'));
}

const prepare = (query) => {
  const bind = (...params) => ({
    first: async () => sql.prepare(query).get(...params) || null,
    all: async () => ({ results: sql.prepare(query).all(...params) }),
    run: () => ({ meta: { changes: sql.prepare(query).run(...params).changes } })
  });
  return { ...bind(), bind };
};

const db = {
  prepare,
  batch: async (statements) => statements.map((s) => s.run())
};

const env = { DB: db };

function workerRequest(action, { method = 'GET', body, headers = {}, query = '' } = {}) {
  return new Request(`https://sub.test/api?action=${action}${query}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

async function callWorker(action, options) {
  const response = await worker.fetch(workerRequest(action, options), env);
  return { status: response.status, data: await response.json() };
}

async function runTests() {
  for (const [label, scope, expected] of [
    ['mock', ['mock:all'], [true,false,false,true]],
    ['quiz', ['quiz:*'], [false,true,true,false]],
    ['item', ['quiz:paper'], [false,true,false,false]],
    ['both', ['mock:*','quiz:*'], [true,true,true,true]],
    ['absent', [], [false,false,false,false]],
    ['unknown', ['other:*'], [false,false,false,false]]
  ]) {
    const userId = 'scope-fixture-' + label;
    await grantExplanationPermission(db,{userId,sourceId:label,orderId:label,scope,startsAt:1,expiresAt:null});
    const decisions = [];
    for (const [kind,resourceId] of [['mock','paper'],['quiz','paper'],['quiz','another'],['mock','another']]) {
      const query = {userId, resourceId, resourceType:kind + '_explanation'};
      decisions.push((await evaluateAccess(db,query)).allowed);
      assert.equal((await evaluateAccess(db,{...query,userId:'another-account'})).allowed,false);
      assert.equal((await evaluateAccess(db,{...query,resourceType:kind})).allowed,false);
    }
    assert.deepEqual(decisions,expected,label);
  }
  console.log('Testing SubscriptionX Engine...');

  assert.equal(expiryFrom(1, 'months', Date.UTC(2024,0,31)), Date.UTC(2024,1,29));
  assert.equal(expiryFrom(1, 'years', Date.UTC(2024,1,29)), Date.UTC(2025,1,28));
  assert.equal(expiryFrom(2, 'weeks', 0), 14 * 86400000);
  assert.equal(expiryFrom(null, 'lifetime'), null);
  assert.throws(() => expiryFrom(0, 'days'));
  assert.throws(() => expiryFrom(1, 'unknown'));

  // ExamEngineX metadata uses subCategory; the catalog snapshot must keep it.
  assert.deepEqual(
    scopeMetadata({metadata:{subCategory:'Mathematics',year:2026}}),
    {tags:[],subcategory:'Mathematics',year:2026,folders:[]}
  );
  assert.deepEqual(
    scopeMetadata({metadata:{subcategory:'Physics',tags:['Mechanics'],folders:['folder-1']}}),
    {tags:['Mechanics'],subcategory:'Physics',year:null,folders:['folder-1']}
  );

  // 1. Free content access
  const freeAccess = await evaluateAccess(db, {
    userId: null,
    resourceType: 'file',
    resourceId: 'f1',
    category: 'CPGET',
    isFreeResource: true
  });
  assert.equal(freeAccess.allowed, true);
  assert.equal(freeAccess.reason, 'free_content');

  // 2. Unauthenticated premium access
  const unauthAccess = await evaluateAccess(db, {
    userId: null,
    resourceType: 'file',
    resourceId: 'f1',
    category: 'CPGET',
    isFreeResource: false
  });
  assert.equal(unauthAccess.allowed, false);
  assert.equal(unauthAccess.reason, 'login_required');

  // 3. Direct entitlement grant
  const now = Date.now();
  // Fixture rows carry the active commercial generation explicitly: the
  // migration default is `legacy`, which never grants fresh access.
  const GENERATION = 'fresh-1';
  const scoped=sql.prepare(`INSERT INTO sub_entitlements
    (id,user_id,source_type,source_id,resource_type,resource_id,starts_at,expires_at,status,created_at,updated_at,download_allowed,ad_free,generation)
    VALUES (?,?, 'admin_grant', ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, '${GENERATION}')`);
  scoped.run('overlap-read','overlap-user','reading','file','overlap-file',now-1000,now+20000,now,now,0,0);
  scoped.run('overlap-download','overlap-user','download','file','overlap-file',now-1000,now+10000,now,now,1,0);
  scoped.run('overlap-ads','overlap-user','no-ads','ad_free','*',now-1000,now+15000,now,now,0,1);
  scoped.run('folder-read','overlap-user','folder-benefit','folder','selected-folder',now-1000,now+10000,now,now,1,0);
  const explainGrant=await callWorker('admin_grant_access',{method:'POST',headers:{'X-Admin-Id':'fixture-admin'},
    body:{userId:'explain-user',resourceType:'mock_explanation',resourceId:'selected-mock',days:1}});
  assert.equal(explainGrant.status,200,JSON.stringify(explainGrant.data));
  const explain = (userId,resourceType,resourceId)=>evaluateAccess(db,{userId,resourceType,resourceId});
  assert.equal((await explain('explain-user','mock_explanation','selected-mock')).allowed,true);
  for (const type of ['quiz_explanation','mock','quiz','file','ad_free'])
    assert.equal((await explain('explain-user',type,'selected-mock')).allowed,false);
  assert.equal((await explain('explain-user','mock_explanation','other')).allowed,false);
  assert.equal((await explain('overlap-user','mock_explanation','overlap-file')).allowed,false);
  sql.prepare("UPDATE sub_explanation_permissions SET expires_at=? WHERE id=?").run(now-1,explainGrant.data.entitlementId);
  assert.equal((await explain('explain-user','mock_explanation','selected-mock')).allowed,false);
  const inFolder=await evaluateAccess(db,{userId:'overlap-user',resourceType:'file',resourceId:'another-file',folderId:'selected-folder'});
  assert.equal(inFolder.allowed,true);
  assert.equal(inFolder.downloadAllowed,true);
  const outsideFolder=await evaluateAccess(db,{userId:'overlap-user',resourceType:'file',resourceId:'another-file',folderId:'different-folder'});
  assert.equal(outsideFolder.allowed,false);
  sql.prepare("UPDATE sub_entitlements SET excluded_content=? WHERE id='folder-read'").run(JSON.stringify(['folder:excluded']));
  for (const folders of [['selected-folder','excluded'],['excluded','selected-folder']]) {
    const denied = await evaluateAccess(db,{userId:'overlap-user',resourceType:'file',resourceId:'another-file',folders});
    assert.equal(denied.allowed,false);
    assert.equal(denied.downloadAllowed,false);
  }
  const combined=await evaluateAccess(db,{userId:'overlap-user',resourceType:'file',resourceId:'overlap-file'});
  assert.equal(combined.allowed,true);
  assert.equal(combined.downloadAllowed,true);
  assert.equal(combined.adFree,true);
  const other=await evaluateAccess(db,{userId:'overlap-user',resourceType:'file',resourceId:'different-file'});
  assert.equal(other.allowed,false);
  assert.equal(other.adFree,true);
  const forged=await callWorker('evaluate_access',{method:'POST',body:{userId:'overlap-user',resourceType:'file',resourceId:'overlap-file'}});
  assert.equal(forged.data.decision.allowed,false);

  sql.prepare(
    `INSERT INTO sub_entitlements (id, user_id, source_type, source_id, resource_type, resource_id, starts_at, expires_at, status, created_at, updated_at, generation)
     VALUES (?, ?, 'admin_grant', 'manual', 'file', 'f1', ?, ?, 'active', ?, ?, '${GENERATION}')`
  ).run('ent_1', 'user_123', now - 1000, now + 86400000, now, now);

  const directAccess = await evaluateAccess(db, {
    userId: 'user_123',
    resourceType: 'file',
    resourceId: 'f1',
    category: 'CPGET',
    isFreeResource: false
  });
  assert.equal(directAccess.allowed, true);
  assert.equal(directAccess.reason, 'active_entitlement');

  // 4. LoggerX ingestion + profile creation
  const logResult = await callWorker('log_event', {
    method: 'POST',
    body: {
      user_id: 'user_123',
      user_email: 'user@example.com',
      event_type: 'mock_start',
      module: 'exams',
      category: 'CPGET',
      resource_id: 'm1'
    }
  });
  assert.equal(logResult.status, 200);
  assert.equal(logResult.data.success, true);
  assert.equal(logResult.data.ingested, 1);
  const profile = sql.prepare('SELECT * FROM sub_customer_profiles WHERE user_id=?').get('user_123');
  assert.equal(profile.email, 'user@example.com');

  // Idempotent event key
  const duplicate = await callWorker('log_event', {
    method: 'POST',
    body: {
      user_id: 'user_123',
      event_id: 'client-event-1',
      event_type: 'file_view',
      module: 'files',
      resource_type: 'file',
      resource_id: 'f1'
    }
  });
  assert.equal(duplicate.data.ingested, 1);
  const duplicateAgain = await callWorker('log_event', {
    method: 'POST',
    body: {
      user_id: 'user_123',
      event_id: 'client-event-1',
      event_type: 'file_view',
      module: 'files',
      resource_type: 'file',
      resource_id: 'f1'
    }
  });
  assert.equal(duplicateAgain.data.ingested, 0);

  // Reading checkpoints and close events share a single activity row per reader opening.
  const openedAt = now - 120000;
  const readingEnv = { ...env, SUBSCRIPTION_GATEWAY_SECRET: 'reading_fixture_gateway' };
  async function readingRequest(action, options) {
    const response = await worker.fetch(workerRequest(action, { ...options,
      headers: { Authorization: 'Bearer reading_fixture_gateway', ...options.headers } }), readingEnv);
    assert.equal(response.status, 200);
    return response.json();
  }
  const readingLog = (event, duration, elapsed, closed, overrides = {}, userId = 'reading-account') => readingRequest('log_event', {
    method: 'POST', headers: { 'X-User-Id': userId }, body: { schema_version: 'reading_v1', module: 'files',
      session_id: 'fixture-reading-tab', event_type: 'file_read', event_id: 'reading_' + event,
      resource_type: 'file', resource_id: 'reading-pdf', resource_name: 'Sample PDF',
      metadata: { opened_at_ms: openedAt, updated_at_ms: openedAt + elapsed, duration_ms: duration,
        closed_at_ms: closed ? openedAt + elapsed : null, page_path: '/viewer/reading-pdf' }, ...overrides }
  });
  const pdfSession = 'pdf-session-0000000001';
  const readActivity = kind => readingRequest('admin_user_activity', {
    headers: { 'X-Admin-Id': 'fixture-admin' }, query: '&kind=' + kind + '&uid=reading-account'
  });
  assert.equal((await readingLog(pdfSession, 30000, 40000, false)).ingested, 1);
  const inProgress = (await readActivity('file_read')).items[0];
  assert.deepEqual(inProgress.reading, { openedAt, closedAt: null, durationMs: 30000,
    updatedAt: openedAt + 40000, mode: 'full' });
  assert.equal((await readingLog(pdfSession, 79000, 80000, true, { user_id: 'reading-account' }, 'other-account')).ingested, 0);
  assert.equal((await readingLog(pdfSession, 64025, 81950, true)).ingested, 1);
  assert.equal((await readingLog(pdfSession, 54000, 75000, false)).ingested, 0);
  assert.equal((await readingLog(pdfSession, 64025, 81950, true)).ingested, 0);
  const finished = await readActivity('file_read');
  assert.equal(finished.total, 1);
  assert.equal(finished.items[0].id, inProgress.id);
  assert.deepEqual(finished.items[0].reading, { openedAt, closedAt: openedAt + 81950, durationMs: 64025,
    updatedAt: openedAt + 81950, mode: 'full' });
  assert.equal((await readingLog('invalid-duration-000001', 2000, 1500, true)).ingested, 0);

  const bookSession = 'book-session-000000001';
  const bookFields = { event_type: 'book_read', module: 'books', resource_type: 'book', resource_id: 'sample-book' };
  assert.equal((await readingLog(bookSession, 1330, 1500, true, bookFields)).ingested, 1);
  const bookActivity = (await readActivity('book_read')).items[0];
  assert.equal(bookActivity.reading.durationMs, 1330);
  assert.equal(bookActivity.reading.closedAt, openedAt + 1500);

  const testUid = 'reading-account';
  const exclusion = { uid: testUid, excluded: true };
  const action = 'admin_activity_exclusions';
  const adminRequest = { method: 'POST', headers: { 'X-Admin-Id': 'fixture-admin' } };
  const unauthorized = await worker.fetch(workerRequest(action, {
    method: 'POST', headers: { Authorization: 'Bearer reading_fixture_gateway', 'X-User-Id': testUid }, body: exclusion
  }), readingEnv);
  assert.equal(unauthorized.status, 403);
  const active = await readingRequest(action, { ...adminRequest, body: exclusion });
  assert.deepEqual(active.items.map(item => item.uid), [testUid]);
  sql.prepare('UPDATE sub_activity_exclusions SET excluded_at=? WHERE user_id=?').run(now - 10000, testUid);

  const openReading = 'overlap-session-000001';
  assert.equal((await readingLog(openReading, 7000, 12000, false)).ingested, 0);
  assert.equal((await readingRequest('log_event', { method: 'POST', headers: { 'X-User-Id': testUid },
    body: { event_type: 'page_view', module: 'engagement', event_id: 'fixture-excluded-view', timestamp: Date.now() } })).ingested, 0);
  assert.equal((await readActivity('book_read')).items[0].id, bookActivity.id);
  assert.equal((await readingRequest('internal_activity_excluded', { headers: { 'X-User-Id': testUid } })).excluded, true);

  const resumed = await readingRequest(action, { ...adminRequest, body: { ...exclusion, excluded: false } });
  assert.deepEqual(resumed.items, []);
  assert.equal((await readingRequest('internal_activity_excluded', { headers: { 'X-User-Id': testUid } })).excluded, false);
  assert.equal((await readingLog(openReading, 110000, 115000, true)).ingested, 0);
  assert.equal((await readingRequest('log_event', { method: 'POST', headers: { 'X-User-Id': testUid },
    body: { event_type: 'page_view', module: 'engagement', event_id: 'fixture-resumed-view', timestamp: Date.now() } })).ingested, 1);

  // 5. Recommendations
  const recs = await generateRecommendations(db, { userId: 'user_123' });
  assert.ok(recs.reason.includes('CPGET'));

  // 6. Coupon math and validation
  assert.equal(computeCouponDiscount({ discount_type: 'percentage', discount_value: 20, max_discount: 50 }, 499), 50);
  assert.equal(computeCouponDiscount({ discount_type: 'fixed', discount_value: 100 }, 499), 100);
  assert.equal(computeCouponDiscount({ discount_type: 'fixed', discount_value: 700 }, 499), 499);
  sql.prepare(
    `INSERT INTO sub_coupons (id, code, discount_type, discount_value, min_order_amount, max_discount, user_limit, applicable_plans, applicable_packages, status, created_at)
     VALUES ('coupon_1', 'SAVE10', 'percentage', 10, 100, 50, 1, '["*"]', '["*"]', 'active', ?)`
  ).run(now);
  const coupon = await validateCoupon(db, { code: 'save10', itemType: 'plan', itemId: 'plan_x', price: 499, userId: 'user_123' });
  assert.equal(coupon.valid, true);
  assert.equal(coupon.discount, 49.9);

  // 7. Razorpay HMAC verification
  const signature = await hmacSha256Hex('secret_test', 'order_123|pay_123');
  assert.equal(await verifyRazorpaySignature({
    orderId: 'order_123',
    paymentId: 'pay_123',
    signature,
    secret: 'secret_test'
  }), true);
  assert.equal(await verifyRazorpaySignature({
    orderId: 'order_123',
    paymentId: 'pay_123',
    signature: 'deadbeef',
    secret: 'secret_test'
  }), false);

  // 8. Admin catalog management
  const adminHeaders = { 'X-Admin-Id': 'admin_1' };
  const packageResult = await callWorker('admin_save_package', {
    method: 'POST',
    headers: adminHeaders,
    body: {
      name: 'CPGET Complete Package',
      selling_price: 299,
      original_price: 499,
      validity_duration: 30,
      validity_unit: 'days',
      included_content: [
        { type: 'category', id: 'CPGET' },
        { type: 'file', id: 'file_1' }
      ],
      ad_free_benefits: true,
      download_permissions: true
    }
  });
  assert.equal(packageResult.status, 200);
  assert.ok(packageResult.data.packageId);

  const planResult = await callWorker('admin_save_plan', {
    method: 'POST',
    headers: adminHeaders,
    body: {
      name: 'CPGET Monthly',
      category: 'CPGET',
      plan_type: 'category',
      selling_price: 99,
      original_price: 149,
      validity_duration: 30,
      validity_unit: 'days',
      packageIds: [packageResult.data.packageId],
      included_benefits: ['All CPGET files']
    }
  });
  assert.equal(planResult.status, 200);
  const planId = planResult.data.planId;

  const plans = await callWorker('plans');
  assert.equal(plans.status, 200);
  assert.equal(plans.data.plans.length, 1);

  const folderPackage=await callWorker('admin_save_package',{
    method:'POST',headers:adminHeaders,body:{
      name:'Unverified folder package',validity_duration:1,validity_unit:'weeks',selling_price:0,included_content:[{type:'folder',id:'folder_pending'}]
    }
  });
  const folderPlan=await callWorker('admin_save_plan',{
    method:'POST',headers:adminHeaders,body:{
      name:'Unverified folder plan',validity_duration:1,validity_unit:'weeks',selling_price:0,packageIds:[folderPackage.data.packageId]
    }
  });
  for (const [itemType,itemId] of [['plan',folderPlan.data.planId],['package',folderPackage.data.packageId]]) {
    const blocked=await callWorker('create_order',{
      method:'POST',headers:{'X-User-Id':'buyer_1'},body:{itemType,itemId}
    });
    assert.equal(blocked.status,409);
  }

  const verifiedEnv={...env,REQUIRE_VERIFIED_BENEFITS:'true'};
  const typedPackage=await callWorker('admin_save_package',{
    method:'POST',headers:adminHeaders,body:{
      name:'File access without advertisements',validity_duration:1,validity_unit:'weeks',selling_price:0,
      included_content:[{type:'file',id:'*'}],ad_free_benefits:true,download_permissions:false
    }
  });
  const typedCheckout=await worker.fetch(workerRequest('create_order',{
    method:'POST',headers:{'X-User-Id':'buyer_typed'},body:{itemType:'package',itemId:typedPackage.data.packageId}
  }),verifiedEnv);
  assert.equal(typedCheckout.status,200);
  const typedAccess=await evaluateAccess(db,{userId:'buyer_typed',resourceType:'file',resourceId:'file_1'});
  assert.equal(typedAccess.allowed,true);
  assert.equal(typedAccess.downloadAllowed,false);
  const unrelated=await evaluateAccess(db,{userId:'buyer_typed',resourceType:'quiz',resourceId:'quiz_1'});
  assert.equal(unrelated.allowed,false);
  assert.equal(typedAccess.adFree,true);
  assert.equal(typedAccess.adFreeExpiresAt,typedAccess.expiresAt);
  assert.equal(unrelated.adFree,false);
  sql.prepare('UPDATE sub_entitlements SET expires_at=? WHERE user_id=?').run(now-1,'buyer_typed');
  const expired=await evaluateAccess(db,{userId:'buyer_typed',resourceType:'file',resourceId:'file_1'});
  assert.equal(expired.allowed,false);
  assert.equal(expired.adFree,false);
  const packagePortal = await callWorker('my_subscriptions',{headers:{'X-User-Id':'buyer_typed'}});
  assert.equal(packagePortal.data.orders[0].accessActive,false);
  assert.equal(packagePortal.data.entitlements.length,0);
  const unsupported=await callWorker('admin_save_package',{
    method:'POST',headers:adminHeaders,body:{
      name:'Unsupported exclusion',validity_duration:1,validity_unit:'weeks',selling_price:0,included_content:[{type:'file',id:'*'}],
      excluded_content:[{type:'file',id:'file_1'}]
    }
  });
  const blockedUnsupported=await worker.fetch(workerRequest('create_order',{
    method:'POST',headers:{'X-User-Id':'excluded_buyer'},body:{itemType:'package',itemId:unsupported.data.packageId}
  }),verifiedEnv);
  assert.equal(blockedUnsupported.status,200);
  assert.equal((await evaluateAccess(db,{userId:'excluded_buyer',resourceType:'file',resourceId:'file_1'})).allowed,false);
  assert.equal((await evaluateAccess(db,{userId:'excluded_buyer',resourceType:'file',resourceId:'file_2'})).allowed,true);

  // 9. Free plan checkout -> subscription + entitlement grant
  const freePlan = await callWorker('admin_save_plan', {
    method: 'POST',
    headers: adminHeaders,
    body: {
      name: 'Free Trial',
      category: 'CPGET',
      plan_type: 'complete',
      selling_price: 0,
      validity_duration: 7,
      validity_unit: 'days'
    }
  });
  const freeOrder = await callWorker('create_order', {
    method: 'POST',
    headers: { 'X-User-Id': 'buyer_1' },
    body: { itemType: 'plan', itemId: freePlan.data.planId }
  });
  assert.equal(freeOrder.status, 200);
  assert.equal(freeOrder.data.order.free, true);

  const subscription = sql.prepare('SELECT * FROM sub_subscriptions WHERE user_id=?').get('buyer_1');
  assert.ok(subscription);
  assert.equal(subscription.status, 'active');
  const access = await evaluateAccess(db, {
    userId: 'buyer_1',
    resourceType: 'file',
    resourceId: 'anything',
    category: 'ANYTHING'
  });
  assert.equal(access.allowed, true);
  assert.equal(access.reason, 'active_subscription');

  // 10. Package purchase fulfillment is idempotent
  const paidOrder = {
    id: 'subord_test_paid',
    user_id: 'buyer_2',
    item_type: 'package',
    item_id: packageResult.data.packageId,
    amount: 299,
    discount_amount: 0,
    coupon_code: null,
    snapshot: JSON.stringify({ name: 'CPGET Complete Package', product: sql.prepare('SELECT * FROM sub_packages WHERE id=?').get(packageResult.data.packageId) }),
    status: 'created'
  };
  sql.prepare(
    `INSERT INTO sub_orders (id, user_id, item_type, item_id, amount, currency, status, snapshot, created_at, updated_at, generation)
     VALUES (?, ?, ?, ?, ?, 'INR', 'created', ?, ?, ?, '${GENERATION}')`
  ).run(paidOrder.id, paidOrder.user_id, paidOrder.item_type, paidOrder.item_id, paidOrder.amount, paidOrder.snapshot, now, now);

  const { fulfillOrder } = await import('./worker.js');
  await fulfillOrder(db, env, paidOrder, { paymentId: 'pay_test_1' });
  await fulfillOrder(db, env, { ...paidOrder, status: 'paid' }, { paymentId: 'pay_test_1' });
  const payments = sql.prepare('SELECT COUNT(*) AS count FROM sub_payments WHERE order_id=?').get(paidOrder.id);
  assert.equal(payments.count, 1);
  const packageAccess = await evaluateAccess(db, {
    userId: 'buyer_2',
    resourceType: 'file',
    resourceId: 'file_1',
    category: 'CPGET'
  });
  assert.equal(packageAccess.allowed, true);

  // 11. Dynamic packages only unlock content matched by their selectors
  const dynamicPackage = await callWorker('admin_save_package', {
    method: 'POST',
    headers: adminHeaders,
    body: {
      name: 'Dynamic Selector Package',
      selling_price: 199,
      validity_duration: 30,
      validity_unit: 'days',
      inclusion_mode: 'dynamic',
      included_content: []
    }
  });
  assert.equal(dynamicPackage.status, 200);

  const dynamicPlan = await callWorker('admin_save_plan', {
    method: 'POST',
    headers: adminHeaders,
    body: {
      name: 'Dynamic Selector Plan',
      category: 'WEBSITE',
      plan_type: 'custom',
      selling_price: 199,
      validity_duration: 30,
      validity_unit: 'days',
      packageIds: [dynamicPackage.data.packageId]
    }
  });
  assert.equal(dynamicPlan.status, 200);
  sql.prepare(
    `INSERT INTO sub_subscriptions
     (id, user_id, plan_id, status, starts_at, expires_at, is_lifetime, auto_renew, created_at, updated_at, generation)
     VALUES ('sub_dynamic', 'buyer_dynamic', ?, 'active', ?, ?, 0, 0, ?, ?, '${GENERATION}')`
  ).run(dynamicPlan.data.planId, now, now + 86400000, now, now);

  const dynamicDenied = await evaluateAccess(db, {
    userId: 'buyer_dynamic',
    resourceType: 'file',
    resourceId: 'unrelated_file',
    category: 'OTHER'
  });
  assert.equal(dynamicDenied.allowed, false);

  await callWorker('admin_save_package', {
    method: 'POST',
    headers: adminHeaders,
    body: {
      id: dynamicPackage.data.packageId,
      name: 'Dynamic Selector Package',
      selling_price: 199,
      validity_duration: 30,
      validity_unit: 'days',
      inclusion_mode: 'dynamic',
      included_content: [{ type: 'category', id: 'WEBSITE' }]
    }
  });
  const dynamicAllowed = await evaluateAccess(db, {
    userId: 'buyer_dynamic',
    resourceType: 'file',
    resourceId: 'website_file',
    category: 'WEBSITE'
  });
  assert.equal(dynamicAllowed.allowed, false);

  // 12. Scheduled plans cannot be purchased before their start date
  const futurePlan = await callWorker('admin_save_plan', {
    method: 'POST',
    headers: adminHeaders,
    body: {
      name: 'Future Launch Plan',
      category: 'CPGET',
      plan_type: 'complete',
      selling_price: 0,
      validity_duration: 30,
      validity_unit: 'days',
      start_date: new Date(now + 86400000).toISOString()
    }
  });
  const futureOrder = await callWorker('create_order', {
    method: 'POST',
    headers: { 'X-User-Id': 'buyer_future' },
    body: { itemType: 'plan', itemId: futurePlan.data.planId }
  });
  assert.equal(futureOrder.status, 404);

  // 13. Razorpay webhook bypasses the internal gateway secret and is verified
  //     by its own signature instead of being rejected as an unauthorized call.
  const secureEnv = {
    ...env,
    SUBSCRIPTION_GATEWAY_SECRET: 'gateway_secret_test',
    RAZORPAY_WEBHOOK_SECRET: 'webhook_secret_test'
  };
  const webhookResponse = await worker.fetch(
    new Request('https://sub.test/api?action=razorpay_webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    }),
    secureEnv
  );
  assert.equal(webhookResponse.status, 401);
  assert.equal((await webhookResponse.json()).error, 'Invalid webhook signature');

  const protectedResponse = await worker.fetch(workerRequest('plans'), secureEnv);
  assert.equal(protectedResponse.status, 401);
  assert.equal((await protectedResponse.json()).error, 'Unauthorized gateway');

  const recoveryId='subord_capture_guard';
  sql.prepare(`INSERT INTO sub_orders
    (id,user_id,razorpay_order_id,item_type,item_id,amount,currency,status,snapshot,created_at,updated_at,generation)
    VALUES (?, 'capture_buyer', 'order_expected', 'plan', ?, 99, 'INR', 'created', ?, ?, ?, '${GENERATION}')`)
    .run(recoveryId,planId,JSON.stringify({ product: sql.prepare('SELECT * FROM sub_plans WHERE id=?').get(planId), packages: [] }),now,now);
  const paymentEnv={...secureEnv,RAZORPAY_KEY_ID:'test_key',RAZORPAY_KEY_SECRET:'test_secret'};
  const recoveryRequest=()=>workerRequest('reconcile_payment',{
    method:'POST',headers:{Authorization:'Bearer gateway_secret_test','X-User-Id':'capture_buyer'},
    body:{orderId:recoveryId,paymentId:'pay_probe'}
  });
  const originalFetch=globalThis.fetch;
  try {
    for (const [orderId,currency,expectedCapture] of [['order_other','INR',false],['order_expected','USD',false],['order_expected','INR',true]]) {
      let captureCalled=false;
      globalThis.fetch=async url=>{
        if(String(url).endsWith('/capture')) captureCalled=true;
        return Response.json({id:'pay_probe',order_id:orderId,amount:9900,currency,status:'authorized'});
      };
      assert.equal((await worker.fetch(recoveryRequest(),paymentEnv)).status,409);
      assert.equal(captureCalled,expectedCapture);
    }
    globalThis.fetch=async()=>Response.json({
      id:'pay_probe',order_id:'order_expected',amount:9900,currency:'INR',status:'captured'
    });
    assert.equal((await worker.fetch(recoveryRequest(),paymentEnv)).status,200);
    assert.equal((await worker.fetch(recoveryRequest(),paymentEnv)).status,200);
    assert.equal(sql.prepare('SELECT COUNT(*) AS count FROM sub_subscriptions WHERE order_id=?').get(recoveryId).count,1);
  } finally {
    globalThis.fetch=originalFetch;
  }

  const liveCheckPlan=await callWorker('admin_save_plan',{method:'POST',headers:adminHeaders,body:{
    name:'Controlled verification',validity_duration:1,validity_unit:'weeks',selling_price:1,status:'active',visibility:'hidden',plan_type:'complete'
  }});
  const liveCheckEnv={...secureEnv,VERIFICATION_PLAN_ID:liveCheckPlan.data.planId,
    VERIFICATION_USER_UID:'verification_buyer',COMMERCIAL_CHECKOUT_PAUSED:'true',
    VERIFICATION_PAYMENT_MODE:'live',RAZORPAY_KEY_ID:'rzp_live_stub',RAZORPAY_KEY_SECRET:'mock-only'};
  const checkOrder=uid=>worker.fetch(workerRequest('create_order',{
    method:'POST',headers:{Authorization:'Bearer gateway_secret_test','X-User-Id':uid},
    body:{itemType:'plan',itemId:liveCheckPlan.data.planId}
  }),liveCheckEnv);
  const realFetch=globalThis.fetch;
  try {
    let gatewayCalls=0;
    globalThis.fetch=async (url,input)=>{
      assert.ok(String(url).endsWith('/orders'));
      assert.equal(JSON.parse(input.body).amount,100);
      gatewayCalls++;
      return Response.json({id:'order_reused'});
    };
    assert.equal(
      (await checkOrder('wrong_buyer')).status, 503
    );

    assert.equal(
      (await checkOrder('verification_buyer')).status, 503
    );

    assert.equal(gatewayCalls, 0);

    console.log(
      'PASS: Strict maintenance blocks all new orders'
    );
  } finally {
    globalThis.fetch=realFetch;
  }

  // 14. Admin analytics
  const analytics = await callWorker('admin_analytics', { headers: adminHeaders, query: '&section=overview' });
  assert.equal(analytics.status, 200);
  assert.ok(analytics.data.data.totalRevenue >= 299);

  // 15. Trusted identity: with the gateway secret configured, the Worker must
  //     use the proxy-forwarded name/email and ignore spoofed body identity.
  const identityEnv = { ...env, SUBSCRIPTION_GATEWAY_SECRET: 'gateway_secret_test' };
  const identityResponse = await worker.fetch(workerRequest('log_event', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer gateway_secret_test',
      'X-User-Id': 'real_user_1',
      'X-User-Name': 'Real Name',
      'X-User-Email': 'real@example.com'
    },
    body: {
      user_id: 'spoofed_user',
      user_name: 'Spoofed Name',
      user_email: 'spoof@example.com',
      event_type: 'file_saved',
      module: 'files',
      resource_type: 'file',
      resource_id: 'file_9',
      resource_name: 'Trusted Save'
    }
  }), identityEnv);
  assert.equal(identityResponse.status, 200);
  const trustedRow = sql.prepare("SELECT * FROM sub_activity_events WHERE user_id='real_user_1'").get();
  assert.ok(trustedRow);
  assert.equal(trustedRow.user_name, 'Real Name');
  assert.equal(trustedRow.user_email, 'real@example.com');
  assert.equal(sql.prepare("SELECT COUNT(*) AS c FROM sub_activity_events WHERE user_id='spoofed_user'").get().c, 0);

  // 16. Current saved-file snapshot + full CRM profile endpoint
  await callWorker('sync_saved_file', {
    method: 'POST',
    headers: { 'X-User-Id': 'real_user_1' },
    body: { fileId: 'file_9', fileName: 'Trusted Save', category: 'CPGET', isSaved: true }
  });
  const savedState = sql.prepare("SELECT * FROM sub_customer_saved_files WHERE user_id='real_user_1' AND file_id='file_9'").get();
  assert.ok(savedState);
  assert.equal(savedState.is_saved, 1);

  const customerProfile = await callWorker('admin_customer_profile', {
    headers: { ...adminHeaders, 'X-User-Id': 'real_user_1' },
    query: '&userId=real_user_1'
  });
  assert.equal(customerProfile.status, 200);
  assert.equal(customerProfile.data.saved_files.length, 1);
  assert.equal(customerProfile.data.saved_files[0].file_name, 'Trusted Save');
  assert.ok(Array.isArray(customerProfile.data.timeline));
  assert.ok(customerProfile.data.recommendations);

  // 17. Event filters used by the LoggerX admin table
  const filteredEvents = await callWorker('admin_events', {
    headers: adminHeaders,
    query: '&q=real_user_1&auth=authenticated&status=ok&limit=50'
  });
  assert.equal(filteredEvents.status, 200);
  assert.ok(filteredEvents.data.events.every((event) => event.user_id));

  // 18. Independent benefit purchase grants a download permission but does
  //     not unlock paid viewing or other resources.
  const benefit = await callWorker('admin_save_benefit', {
    method: 'POST', headers: adminHeaders,
    body: {
      name: 'Download Access', benefit_type: 'download', price: 0,
      validity_duration: 30, validity_unit: 'days', scope: [{ type: 'file', id: '*' }],
      status: 'active', visibility: 'public'
    }
  });
  assert.equal(benefit.status, 200, JSON.stringify(benefit.data));
  const benefitOrder = await callWorker('create_order', {
    method: 'POST', headers: { 'X-User-Id': 'benefit_buyer' },
    body: { itemType: 'benefit', itemId: benefit.data.benefitId }
  });
  assert.equal(benefitOrder.status, 200, JSON.stringify(benefitOrder.data));
  assert.equal(benefitOrder.data.order.free, true);
  const downloadAccess = await evaluateAccess(db, {
    userId: 'benefit_buyer', resourceType: 'file', resourceId: 'free-file', isFreeResource: true
  });
  assert.equal(downloadAccess.allowed, true);
  assert.equal(downloadAccess.downloadAllowed, true);
  const paidStillBlocked = await evaluateAccess(db, {
    userId: 'benefit_buyer', resourceType: 'file', resourceId: 'paid-file', isFreeResource: false
  });
  assert.equal(paidStillBlocked.allowed, false);

  // 19. Explanation allowance is five unique unlocks, idempotent per question.
  const allowedQuestions = ['q1', 'q2', 'q3', 'q4', 'q5'];
  for (const questionId of allowedQuestions) {
    const result = await callWorker('consume_explanation', {
      method: 'POST', headers: { 'X-User-Id': 'allowance_user' },
      body: { kind: 'mock', paperId: 'paper_allow', questionId }
    });
    assert.equal(result.status, 200, JSON.stringify(result.data));
    assert.equal(result.data.consumed, true);
  }
  const repeatQuestion = await callWorker('consume_explanation', {
    method: 'POST', headers: { 'X-User-Id': 'allowance_user' },
    body: { kind: 'mock', paperId: 'paper_allow', questionId: 'q1' }
  });
  assert.equal(repeatQuestion.data.consumed, false);
  assert.equal(repeatQuestion.data.used, 5);
  const overAllowance = await callWorker('consume_explanation', {
    method: 'POST', headers: { 'X-User-Id': 'allowance_user' },
    body: { kind: 'mock', paperId: 'paper_allow', questionId: 'q6' }
  });
  assert.equal(overAllowance.data.allowed, false);
  assert.equal(overAllowance.data.remaining, 0);

  const concurrent=await Promise.all(Array.from({length:12},(_,index)=>callWorker('consume_explanation',{
    method:'POST',headers:{'X-User-Id':'allowance-race'},body:{kind:index%2?'mock':'quiz',paperId:'shared',questionId:'q'+index}
  })));
  assert.equal(concurrent.filter(row=>row.data.consumed).length,5);
  assert.equal(concurrent.filter(row=>row.data.allowed).length,5);
  const downloadReceipt=(await callWorker('my_subscriptions',{headers:{'X-User-Id':'benefit_buyer'}})).data.orders[0];
  assert.equal(downloadReceipt.snapshot.productType,'benefit');
  assert.equal(downloadReceipt.validity.duration,30);
  assert.equal(downloadReceipt.validity.unit,'days');
  assert.ok(downloadReceipt.validity.expiresAt>downloadReceipt.validity.purchasedAt);

  // 20. Dynamic package rules match live content conditions at request time.
  const dynamicConditionPackage = await callWorker('admin_save_package', {
    method: 'POST', headers: adminHeaders,
    body: {
      name: 'Dynamic Condition Package', selling_price: 149, validity_duration: 30,
      validity_unit: 'days', inclusion_mode: 'dynamic', included_content: [],
      conditions: [{ field: 'category', operator: 'in', values: ['WEBSITE'] }],
      condition_operator: 'AND'
    }
  });
  assert.equal(dynamicConditionPackage.status, 200);
  const dynamicRow = sql.prepare('SELECT * FROM sub_packages WHERE id=?').get(dynamicConditionPackage.data.packageId);
  const dynamicOrder = {
    id: 'subord_dynamic_rule', user_id: 'dynamic_rule_buyer', item_type: 'package',
    item_id: dynamicRow.id, amount: 149, discount_amount: 0, coupon_code: null,
    snapshot: JSON.stringify({ name: dynamicRow.name, product: dynamicRow }), status: 'created'
  };
  sql.prepare(`INSERT INTO sub_orders (id, user_id, item_type, item_id, amount, currency, status, snapshot, created_at, updated_at, generation)
    VALUES (?, ?, 'package', ?, 149, 'INR', 'created', ?, ?, ?, '${GENERATION}')`)
    .run(dynamicOrder.id, dynamicOrder.user_id, dynamicOrder.item_id, dynamicOrder.snapshot, now, now);
  await fulfillOrder(db, env, dynamicOrder, { paymentId: 'pay_dynamic_rule' });
  const ruleAllowed = await evaluateAccess(db, {
    userId: 'dynamic_rule_buyer', resourceType: 'file', resourceId: 'new-website-file', category: 'WEBSITE'
  });
  assert.equal(ruleAllowed.allowed, true);
  const ruleDenied = await evaluateAccess(db, {
    userId: 'dynamic_rule_buyer', resourceType: 'file', resourceId: 'other-file', category: 'OTHER'
  });
  assert.equal(ruleDenied.allowed, false);

  // 21. Individual product fulfillment grants only the purchased item.
  const individualOrder = {
    id: 'subord_individual_file', user_id: 'individual_buyer', item_type: 'individual',
    item_id: 'file:paid-file', amount: 49, discount_amount: 0, coupon_code: null,
    snapshot: JSON.stringify({
      productType: 'individual', resourceType: 'file', resourceId: 'paid-file', name: 'Paid file'
    }), status: 'created'
  };
  sql.prepare(`INSERT INTO sub_orders (id, user_id, item_type, item_id, amount, currency, status, snapshot, created_at, updated_at, generation)
    VALUES (?, ?, 'individual', ?, 49, 'INR', 'created', ?, ?, ?, '${GENERATION}')`)
    .run(individualOrder.id, individualOrder.user_id, individualOrder.item_id, individualOrder.snapshot, now, now);
  await fulfillOrder(db, env, individualOrder, { paymentId: 'pay_individual' });
  const individualAccess = await evaluateAccess(db, {
    userId: 'individual_buyer', resourceType: 'file', resourceId: 'paid-file'
  });
  assert.equal(individualAccess.allowed, true);
  assert.equal(individualAccess.downloadAllowed, false);
  const individualOther = await evaluateAccess(db, {
    userId: 'individual_buyer', resourceType: 'file', resourceId: 'another-paid-file'
  });
  assert.equal(individualOther.allowed, false);

  const readingOrder = {...individualOrder, id:'subord_reading_file', user_id:'reading_buyer',
    snapshot:JSON.stringify({...JSON.parse(individualOrder.snapshot),product:{downloadAllowed:false}})};
  sql.prepare(`INSERT INTO sub_orders (id, user_id, item_type, item_id, amount, currency, status, snapshot, created_at, updated_at, generation)
    VALUES (?, ?, 'individual', ?, 49, 'INR', 'created', ?, ?, ?, '${GENERATION}')`)
    .run(readingOrder.id, readingOrder.user_id, readingOrder.item_id, readingOrder.snapshot, now, now);
  await fulfillOrder(db, env, readingOrder, {paymentId:'pay_reading_fixture'});
  const readingOnly = await evaluateAccess(db, {userId:'reading_buyer',resourceType:'file',resourceId:'paid-file'});
  assert.equal(readingOnly.allowed,true);
  assert.equal(readingOnly.downloadAllowed,false);
  assert.equal(readingOnly.adFree,false);

  sql.prepare(`INSERT INTO sub_content_prices
    (content_type,content_id,name,free_mark,individual_price,sellable,synced_at,updated_at)
    VALUES ('file','offer-fixture','Fixture PDF',0,17.5,1,?,?)`).run(now, now);
  const addPackage = sql.prepare(`INSERT INTO sub_packages
    (id,name,original_price,selling_price,validity_duration,validity_unit,download_permissions,
     inclusion_mode,included_content,excluded_content,conditions,created_at,updated_at)
    VALUES (?,?,10,10,7,'days',0,?,?,?,?,?,?)`);
  addPackage.run('fixture_static','Static science','static','[{"type":"category","id":"Fixture science"}]','[]','[]',now,now);
  addPackage.run('fixture_dynamic','Dynamics','dynamic','[]','[]','[{"field":"tag","values":["fixture mechanics"]}]',now,now);
  addPackage.run('fixture_excluded','Excluded','static','[{"type":"all_website","id":"*"}]',
    '[{"type":"file","id":"offer-fixture"}]','[]',now,now);
  addPackage.run('fixture_ad_free','Ad free only','static','[{"type":"ad_free","id":"*"}]','[]','[]',now,now);
  const addPlan = sql.prepare(`INSERT INTO sub_plans
    (id,name,category,plan_type,original_price,selling_price,validity_duration,validity_unit,end_date,created_at,updated_at)
    VALUES (?,?,'Fixture science','category',25,25,14,'days',?,?,?)`);
  addPlan.run('fixture_current','Current science',null,now,now);
  addPlan.run('fixture_expired','Expired science','2000-01-01',now,now);
  const offers = await callWorker('unlock_options', {method:'POST',body:{
    resourceType:'file',resourceId:'offer-fixture',category:'Fixture science',tags:['fixture mechanics']
  }});
  assert.equal(offers.status,200);
  const offered = new Map(offers.data.options.map(offer => [offer.id,offer]));
  assert.equal(offered.get('file:offer-fixture')?.price,17.5);
  for (const id of ['fixture_static','fixture_dynamic','fixture_current']) assert.ok(offered.has(id),id);
  for (const id of ['fixture_excluded','fixture_ad_free','fixture_expired']) assert.ok(!offered.has(id),id);

  sql.prepare("UPDATE sub_packages SET explanation_benefits=1 WHERE id='fixture_static'").run();
  sql.prepare("INSERT INTO sub_plan_packages (plan_id,package_id) VALUES ('fixture_current','fixture_static'),('fixture_expired','fixture_static')").run();
  const explanationBenefit=await callWorker('admin_save_benefit',{method:'POST',headers:adminHeaders,
    body:{name:'Explanation Pass',benefit_type:'explanation',scope:[{type:'mock',id:'*'}],price:11,validity_duration:1,validity_unit:'months',status:'active',visibility:'public'}});
  assert.equal(explanationBenefit.status,200,JSON.stringify(explanationBenefit.data));
  for(const resourceType of ['mock','quiz']){
    const suggestions=await callWorker('unlock_options',{method:'POST',body:{action:'explanation',resourceType,resourceId:'paper_allow'}});
    const ids=new Set(suggestions.data.options.map(option=>option.id));
    assert.equal(ids.has(explanationBenefit.data.benefitId), resourceType === 'mock');
    for(const id of ['fixture_static','fixture_current'])assert.ok(!ids.has(id),id);
    for(const id of ['fixture_dynamic','fixture_expired','fixture_ad_free',benefit.data.benefitId])assert.ok(!ids.has(id),id);
  }
  const lifetime=(await callWorker('my_subscriptions',{headers:{'X-User-Id':'reading_buyer'}})).data.orders[0];
  assert.deepEqual(lifetime.validity,{lifetime:true});

  const requestEnv = {...env, SUBSCRIPTION_GATEWAY_SECRET:'request-fixture-gateway'};
  const gatewayHeaders = {Authorization:'Bearer request-fixture-gateway'};
  const requestBody = {fileId:'paid-file',fileName:'Paid PDF',userId:'forged-user'};
  const sendFileRequest = (userHeaders = {}, body = requestBody) =>
    worker.fetch(workerRequest('request_file_access',{method:'POST',body,headers:{...gatewayHeaders,...userHeaders}}),requestEnv);
  assert.equal((await sendFileRequest()).status, 401);
  const readerHeaders = {'X-User-Id':'fixture-reader','X-User-Name':'Test reader','X-User-Email':'reader@example.test'};
  assert.equal((await sendFileRequest(readerHeaders)).status, 201);
  const duplicateFileRequest = await sendFileRequest(readerHeaders);
  assert.equal(duplicateFileRequest.status, 200);
  assert.equal((await duplicateFileRequest.json()).alreadyRequested,true);
  const inbox = (headers) => worker.fetch(workerRequest('admin_file_access_requests',{headers}),requestEnv);
  assert.equal((await inbox({})).status,401);
  assert.equal((await inbox({...gatewayHeaders,...readerHeaders})).status,403);
  const savedRequests = await inbox({...gatewayHeaders,'X-Admin-Id':'fixture-admin'});
  assert.equal(savedRequests.status,200);
  const saved = (await savedRequests.json()).requests;
  assert.deepEqual(saved.map(row => [row.file_name,row.user_id,row.requester_email]),
    [['Paid PDF','fixture-reader','reader@example.test']]);
  for (let number = 1; number < 10; number++)
    assert.equal((await sendFileRequest(readerHeaders,{...requestBody,fileId:'paid-file-'+number})).status,201);
  assert.equal((await sendFileRequest(readerHeaders,{...requestBody,fileId:'too-many'})).status,429);

  const noticeHeaders = {...gatewayHeaders,'X-Admin-Id':'fixture-admin'};
  const newRequester = {...gatewayHeaders,'X-User-Id':'fixture-exam-reader'};
  const post = (action, body, headers) => worker.fetch(workerRequest(action,{method:'POST',body,headers}),requestEnv);
  for (const kind of ['mock','quiz']) {
    sql.prepare(`INSERT INTO sub_content_prices (content_type,content_id,name,free_mark,synced_at,updated_at)
      VALUES (?,?,?,0,?,?)`).run(kind,kind+'-inbox-fixture',kind+' title',now,now);
    assert.equal((await post('request_exam_access',{resourceType:kind,resourceId:kind+'-inbox-fixture'},newRequester)).status,201);
  }

  const feedback = { name:'Guest reader', email:'guest@example.test', feedback:'The sample was easy to read.',
    userType:'student', feedbackType:'suggestion', rating:5,
    submissionId:'cb13e373-7f91-4ce9-a291-aa5ad0603925',guestKey:'a'.repeat(64) };
  assert.equal((await post('submit_feedback',{...feedback,rating:6},gatewayHeaders)).status,400);
  assert.equal((await post('submit_feedback',feedback,gatewayHeaders)).status,201);
  assert.equal((await post('submit_feedback',feedback,gatewayHeaders)).status,200);
  const getNotice = (action,headers = noticeHeaders,query = '') =>
    worker.fetch(workerRequest(action,{headers,query}),requestEnv);
  const unreadCount = async () => (await (await getNotice('admin_inbox_count')).json()).unread;
  assert.equal(await unreadCount(),13);
  assert.equal((await getNotice('admin_inbox',newRequester)).status,403);
  const feedbackOnly = await (await getNotice('admin_inbox',noticeHeaders,'&kind=feedback&unread=1')).json();
  assert.equal(feedbackOnly.items.length,1);
  assert.equal(feedbackOnly.items[0].message,feedback.feedback);
  assert.equal((await post('admin_inbox_read',{id:feedbackOnly.items[0].id},newRequester)).status,403);
  assert.equal((await post('admin_inbox_read',{id:feedbackOnly.items[0].id},noticeHeaders)).status,200);
  assert.equal(await unreadCount(),12);
  assert.equal((await (await getNotice('admin_inbox',noticeHeaders,'&kind=feedback&unread=1')).json()).items.length,0);


  const review={examKind:'quiz',examId:'paper-review',examName:'Review quiz',questionId:'q3',questionNumber:3,
    userId:'forged',requesterName:'forged'};
  assert.equal((await post('record_explanation_review',review,readerHeaders)).status,401);
  assert.equal((await post('record_explanation_review',review,gatewayHeaders)).status,401);
  const reviewHeaders={...gatewayHeaders,'X-User-Id':'review-reader','X-User-Name-Encoded':encodeURIComponent('रीडर')};
  for(let index=0;index<2;index++)assert.equal((await post('record_explanation_review',review,reviewHeaders)).status,200);
  assert.equal(await unreadCount(),13);
  const reviewList=await (await getNotice('admin_inbox',noticeHeaders,'&kind=explanation_review')).json();
  assert.equal(reviewList.items.length,1);
  assert.equal(reviewList.items[0].kind,'explanation_review');
  assert.equal(reviewList.items[0].user_id,'review-reader');
  assert.equal(reviewList.items[0].requester_name,'रीडर');
  assert.deepEqual(reviewList.items[0].review,{examKind:'quiz',examId:'paper-review',questionNumber:3});
  assert.equal((await (await getNotice('admin_inbox',noticeHeaders,'&kind=feedback')).json()).items.length,1);

  // A subscription cancellation must be repeatable and leave an unrelated purchase intact.
  await grantExplanationPermission(db,{userId:'buyer_dynamic',scope:['mock:*'],sourceId:'sub_dynamic',
    orderId:null,startsAt:now-1,expiresAt:null});
  await grantExplanationPermission(db,{userId:'buyer_dynamic',scope:['quiz:*'],sourceId:'other-source',
    orderId:'unrelated-order',startsAt:now-1,expiresAt:null});
  for(let replay=0;replay<2;replay++){
    const response=await callWorker('admin_update_subscription',{method:'POST',headers:adminHeaders,
      body:{id:'sub_dynamic',action:'cancel'}});
    assert.equal(response.status,200);
    assert.equal((await explain('buyer_dynamic','mock_explanation','paper')).allowed,false);
    assert.equal((await explain('buyer_dynamic','quiz_explanation','paper')).allowed,true);
  }
  const refundPayload=JSON.stringify({event:'refund.processed',payload:{refund:{entity:{
    id:'rfnd_fixture',payment_id:'pay_test_1',currency:'INR',amount:Math.round(paidOrder.amount*100),status:'processed'
  }}}});
  const refundSignature=await hmacSha256Hex(secureEnv.RAZORPAY_WEBHOOK_SECRET,refundPayload);
  for(let replay=0;replay<2;replay++){
    const response=await worker.fetch(new Request('https://fixture/?action=razorpay_webhook',{method:'POST',
      headers:{'X-Razorpay-Signature':refundSignature},body:refundPayload}),secureEnv);
    assert.equal(response.status,200);
    assert.equal((await evaluateAccess(db,{userId:'buyer_2',resourceType:'file',resourceId:'file_1',category:'CPGET'})).allowed,false);
  }
  assert.equal(sql.prepare('SELECT count(*) AS n FROM sub_refunds WHERE razorpay_refund_id=?').get('rfnd_fixture').n,1);
  await assert.rejects(fulfillOrder(db,env,sql.prepare('SELECT * FROM sub_orders WHERE id=?').get(paidOrder.id),
    {paymentId:'pay_test_1'}),/refunded/);

  const collectionFiles = ['collection-a','collection-b','collection-c','collection-d'];
  const prices = [11.25,20,37,8];
  for (let i=0; i<collectionFiles.length; i++) {
    sql.prepare(`INSERT INTO sub_content_prices
      (content_type,content_id,name,free_mark,source_price,sellable,updated_at,synced_at)
      VALUES ('file',?,?,0,?,1,?,?)`).run(collectionFiles[i],collectionFiles[i],prices[i],now,now);
  }
  scoped.run('collection-covered','collection-owner','read','file',collectionFiles[1],now-1000,now+600000,now,now,0,0);
  scoped.run('collection-owned','collection-owner','read','file',collectionFiles[2],now-1000,null,now,now,0,0);
  let changedPrice = false;
  let failFulfillment = false;
  const collectionEnv = { ...env, SUBSCRIPTION_GATEWAY_SECRET:'fixture-collection-gateway',
    RAZORPAY_KEY_ID:'rzp_test_collection',RAZORPAY_KEY_SECRET:'fixture-payment-secret',
    RAZORPAY_WEBHOOK_SECRET:'fixture-collection-webhook',RAZORPAY_DISABLE_MANUAL_CAPTURE:'true',
    DB:{...db,prepare(query){
      const statement=db.prepare(query);
      if(!query.includes('INSERT INTO sub_entitlements') || !query.includes('json_each')) return statement;
      return {bind(...args){
        const bound=statement.bind(...args);
        return {...bound,run(){
          if(failFulfillment) throw Error('Simulated interruption before file grants');
          return bound.run();
        }};
      }};
    }},
    CATALOG_SERVICE:{fetch: async request => {
      assert.equal(new URL(request.url).pathname,'/api/collections/fixture');
      return Response.json({eligible:true,collection:{id:'fixture-id',name:'Fixture',free:2},
        files:collectionFiles.map((id,i) => ({ id,name:id,price:prices[i]+(i===0 && changedPrice ? 1 : 0),
          folders:[],category:i<2?'Fixture science':'Another subject' }))});
    }}
  };
  async function collectionCall(action, body, uid = 'collection-owner') {
    const response = await worker.fetch(workerRequest(action,{method:'POST',body,headers:{
      Authorization:'Bearer '+collectionEnv.SUBSCRIPTION_GATEWAY_SECRET,'X-User-Id':uid
    }}),collectionEnv);
    return {status:response.status,data:await response.json()};
  }

  // ==========================================
  // FRESH CART QUOTATION TESTS
  // ==========================================

  let cartPrice = 49;
  let cartCatalogUnavailable = false;

  const cartEnv = {
    ...collectionEnv,

    COMMERCIAL_CHECKOUT_PAUSED: 'false',

    CATALOG_SERVICE: {
      fetch: async request => {
        if (cartCatalogUnavailable) {
          return new Response('Unavailable', {
            status: 503
          });
        }

        assert.equal(
          new URL(request.url).pathname,
          '/api/files'
        );

        return Response.json({
          success: true,
          pagination: {totalPages: 1},
          files: [
            {
              id: 'cart-paid',
              name: 'Paid PDF',
              is_premium: 1,
              price: cartPrice
            },
            {
              id: 'cart-free',
              name: 'Free PDF',
              is_premium: 0,
              price: 99
            },
            {
              id: collectionFiles[1],
              name: 'Covered PDF',
              is_premium: 1,
              price: 20
            },
            {
              id: collectionFiles[2],
              name: 'Purchased PDF',
              is_premium: 1,
              price: 37
            }
          ]
        });
      }
    }
  };

  async function cartCall(
    body,
    uid = 'collection-owner',
    authorized = true
  ) {
    const headers = authorized
      ? {
          Authorization:
            'Bearer ' +
            cartEnv.SUBSCRIPTION_GATEWAY_SECRET,
          'X-User-Id': uid
        }
      : {};

    const response = await worker.fetch(
      workerRequest('cart_quote', {
        method: 'POST',
        body,
        headers
      }),
      cartEnv
    );

    return {
      status: response.status,
      data: await response.json()
    };
  }

  const cartInput = {
    items: [
      {
        type: 'file',
        id: 'cart-paid',
        price: 0,
        owned: true
      },
      {
        type: 'subscriptionx-file',
        id: 'cart-paid'
      },
      {
        type: 'file',
        id: 'cart-free'
      },
      {
        type: 'file',
        id: collectionFiles[1]
      },
      {
        type: 'file',
        id: collectionFiles[2]
      }
    ]
  };

  // Correct price, deduplication and ownership.

  const cartResult = await cartCall(cartInput);

  assert.equal(
    cartResult.status,
    200,
    JSON.stringify(cartResult.data)
  );

  assert.equal(cartResult.data.totalItems, 4);
  assert.equal(cartResult.data.payableCount, 1);
  assert.equal(cartResult.data.freeCount, 1);
  assert.equal(cartResult.data.ownedCount, 1);
  assert.equal(cartResult.data.coveredCount, 1);
  assert.equal(cartResult.data.amountPaise, 4900);

  assert.equal(
    cartResult.data.payable[0].id,
    'cart-paid'
  );

  // Admin price change must affect next quote.

  cartPrice = 59;

  const changedCart = await cartCall(cartInput);

  assert.equal(changedCart.status, 200);
  assert.equal(changedCart.data.amountPaise, 5900);

  assert.notEqual(
    changedCart.data.quoteKey,
    cartResult.data.quoteKey
  );

  // Another account must not inherit ownership.

  const otherCart = await cartCall(
    cartInput,
    'cart-other-account'
  );

  assert.equal(otherCart.status, 200);
  assert.equal(otherCart.data.ownedCount, 0);
  assert.equal(otherCart.data.coveredCount, 0);
  assert.equal(otherCart.data.amountPaise, 11600);

  // Missing item must block checkout.

  const missingCart = await cartCall({
    items: [
      {type:'file', id:'cart-paid'},
      {type:'file', id:'missing-file'}
    ]
  });

  assert.equal(missingCart.status, 200);
  assert.equal(missingCart.data.available, false);
  assert.equal(missingCart.data.unavailableCount, 1);

  // Invalid item type must be rejected.

  const invalidCart = await cartCall({
    items: [
      {type:'unsupported', id:'cart-paid'}
    ]
  });

  assert.equal(invalidCart.status, 400);

  // Anonymous requests must be rejected.

  const anonymousCart = await cartCall(
    cartInput,
    '',
    false
  );

  assert.ok(
    [401, 403].includes(anonymousCart.status)
  );

  // Never fall back to stale prices
  // when the catalog is unavailable.

  cartCatalogUnavailable = true;

  const unavailableCart = await cartCall(cartInput);

  assert.ok(
    unavailableCart.status >= 500
  );

  cartCatalogUnavailable = false;

  console.log(
    'PASS: Fresh Cart quotation tests'
  );


  // ==========================================
  // CART PAYMENT SETTLEMENT TESTS
  // ==========================================

  for (const type of ['mock','quiz']) {
    sql.prepare(`INSERT INTO sub_content_prices
      (content_type,content_id,name,free_mark,source_price,sellable,synced_at,updated_at)
      VALUES (?,?,?,0,25,1,?,?)`)
      .run(type,'mixed-'+type,type,now,now);
  }

  cartEnv.EXAM_GATEWAY_SECRET = 'fixture-exam';

  cartEnv.EXAM_SERVICE = {
    fetch: async request => {
      const type = new URL(request.url).searchParams.get('kind');

      return Response.json({
        items: [{
          id:'mixed-'+type,
          title:type,
          free:false,
          metadata:{price:25}
        }]
      });
    }
  };

  const cartPaymentUser = 'cart-payment-owner';

  const cartPaymentInput = {
    items: [
      {type:'file', id:'cart-paid'},
      {type:'file', id:'cart-free'},
      {type:'mock', id:'mixed-mock'},
      {type:'quiz', id:'mixed-quiz'}
    ]
  };

  const cartPaymentQuote = await cartCall(
    cartPaymentInput,
    cartPaymentUser
  );

  assert.equal(cartPaymentQuote.status, 200);
  assert.equal(cartPaymentQuote.data.payableCount, 3);

  const cartPaymentAmount =
    cartPaymentQuote.data.amountPaise;

  assert.ok(cartPaymentAmount > 0);

  async function cartPaymentCall(
    action,
    body,
    uid = cartPaymentUser
  ) {
    const response = await worker.fetch(
      workerRequest(action, {
        method:'POST',
        body,
        headers:{
          Authorization:
            'Bearer ' +
            cartEnv.SUBSCRIPTION_GATEWAY_SECRET,
          'X-User-Id':uid
        }
      }),
      cartEnv
    );

    return {
      status:response.status,
      data:await response.json()
    };
  }

  const cartOrderOptions = {
    itemType:'cart',
    items:cartPaymentInput.items,
    quoteKey:cartPaymentQuote.data.quoteKey
  };

  const originalCartFetch = globalThis.fetch;

  let cartGatewayOrders = 0;
  let cartCapturedAmount = cartPaymentAmount;
  let cartPaymentStatus = 'captured';

  globalThis.fetch = async (url, init) => {
    const pathname = new URL(url).pathname;

    if (pathname === '/v1/orders') {
      cartGatewayOrders++;

      assert.equal(
        JSON.parse(init.body).amount,
        cartPaymentAmount
      );

      return Response.json({
        id:'order_cart_fixture'
      });
    }

    assert.equal(
      pathname,
      '/v1/payments/pay_cart_fixture'
    );

    return Response.json({
      id:'pay_cart_fixture',
      order_id:'order_cart_fixture',
      amount:cartCapturedAmount,
      currency:'INR',
      status:cartPaymentStatus
    });
  };

  try {
    // Reject invalid quote before contacting Razorpay.

    const staleOrder = await cartPaymentCall(
      'create_order',
      {
        ...cartOrderOptions,
        quoteKey:'0'.repeat(64)
      }
    );

    assert.equal(staleOrder.status, 409);
    assert.equal(cartGatewayOrders, 0);

    // Create one server-priced order.

    const cartOrder = await cartPaymentCall(
      'create_order',
      cartOrderOptions
    );

    assert.equal(
      cartOrder.status,
      200,
      JSON.stringify(cartOrder.data)
    );

    const cartOrderId = cartOrder.data.order.id;

    assert.ok(cartOrderId.startsWith('submix_'));

    assert.equal(
      cartOrder.data.order.amountPaise,
      cartPaymentAmount
    );

    // Identical checkout retry must reuse order.

    const repeatedCartOrder = await cartPaymentCall(
      'create_order',
      cartOrderOptions
    );

    assert.equal(repeatedCartOrder.status, 200);

    assert.equal(
      repeatedCartOrder.data.order.id,
      cartOrderId
    );

    assert.equal(cartGatewayOrders, 1);

    const cartVerification = {
      orderId:cartOrderId,
      razorpayOrderId:'order_cart_fixture',
      razorpayPaymentId:'pay_cart_fixture',
      razorpaySignature:await hmacSha256Hex(
        cartEnv.RAZORPAY_KEY_SECRET,
        'order_cart_fixture|pay_cart_fixture'
      )
    };

    const countCartGrants = () =>
      sql.prepare(
        'SELECT COUNT(*) AS n FROM sub_entitlements WHERE order_id=?'
      ).get(cartOrderId).n;

    assert.equal(countCartGrants(), 0);

    // Different user cannot verify this order.

    assert.equal(
      (await cartPaymentCall(
        'verify_payment',
        cartVerification,
        'wrong-cart-owner'
      )).status,
      403
    );

    // Invalid payment signature.

    assert.equal(
      (await cartPaymentCall(
        'verify_payment',
        {
          ...cartVerification,
          razorpaySignature:'0'.repeat(64)
        }
      )).status,
      400
    );

    // Authorized but not captured.

    cartPaymentStatus = 'authorized';

    assert.equal(
      (await cartPaymentCall(
        'verify_payment',
        cartVerification
      )).status,
      409
    );

    assert.equal(countCartGrants(), 0);

    cartPaymentStatus = 'captured';

    // Incorrect payment amount.

    cartCapturedAmount++;

    assert.equal(
      (await cartPaymentCall(
        'verify_payment',
        cartVerification
      )).status,
      409
    );

    assert.equal(countCartGrants(), 0);

    cartCapturedAmount--;

    // Successful captured payment.

    const cartSettlement = await cartPaymentCall(
      'verify_payment',
      cartVerification
    );

    assert.equal(
      cartSettlement.status,
      200,
      JSON.stringify(cartSettlement.data)
    );

    assert.equal(countCartGrants(), 3);

    // Repeated verification must not duplicate access.

    assert.equal(
      (await cartPaymentCall(
        'verify_payment',
        cartVerification
      )).status,
      200
    );

    assert.equal(countCartGrants(), 3);

    // Verify actual purchased access.

    const cartAccess = await evaluateAccess(db, {
      userId:cartPaymentUser,
      resourceType:'file',
      resourceId:'cart-paid'
    });

    assert.equal(cartAccess.allowed, true);
    assert.equal(cartAccess.expiresAt, null);
    assert.equal(cartAccess.downloadAllowed, false);

    // Access must remain isolated.

    const wrongCartAccess = await evaluateAccess(db, {
      userId:'wrong-cart-owner',
      resourceType:'file',
      resourceId:'cart-paid'
    });

    assert.equal(wrongCartAccess.allowed, false);

    // Purchased item must no longer be payable.

    const settledCartQuote = await cartCall(
      cartPaymentInput,
      cartPaymentUser
    );

    assert.equal(settledCartQuote.status, 200);
    assert.equal(settledCartQuote.data.amountPaise, 0);
    assert.equal(settledCartQuote.data.ownedCount, 3);
    assert.equal(settledCartQuote.data.available, false);

    for (const type of ['mock','quiz']) {
      assert.equal((await evaluateAccess(db,{
        userId:cartPaymentUser,
        resourceType:type,
        resourceId:'mixed-'+type
      })).allowed,true);

      assert.equal((await evaluateAccess(db,{
        userId:'wrong-cart-owner',
        resourceType:type,
        resourceId:'mixed-'+type
      })).allowed,false);
    }

    const refundBody = JSON.stringify({
      event:'refund.processed',
      payload:{
        refund:{
          entity:{
            id:'rfnd_mixed_cart',
            payment_id:'pay_cart_fixture',
            currency:'INR',
            amount:cartPaymentAmount,
            status:'processed'
          }
        }
      }
    });

    const refundSig = await hmacSha256Hex(
      cartEnv.RAZORPAY_WEBHOOK_SECRET,
      refundBody
    );

    for (let i=0;i<2;i++) {
      const refunded = await worker.fetch(
        new Request(
          'https://fixture/?action=razorpay_webhook',
          {
            method:'POST',
            headers:{
              'X-Razorpay-Signature':refundSig
            },
            body:refundBody
          }
        ),
        cartEnv
      );

      assert.equal(refunded.status,200);
    }

    for (const [type,id] of [
      ['file','cart-paid'],
      ['mock','mixed-mock'],
      ['quiz','mixed-quiz']
    ]) {
      assert.equal((await evaluateAccess(db,{
        userId:cartPaymentUser,
        resourceType:type,
        resourceId:id
      })).allowed,false);
    }

    assert.equal(sql.prepare(
      'SELECT COUNT(*) AS n FROM sub_refunds WHERE razorpay_refund_id=?'
    ).get('rfnd_mixed_cart').n,1);

    console.log(
      'PASS: Cart payment settlement tests'
    );

  } finally {
    globalThis.fetch = originalCartFetch;
  }

  const collectionInput = {slug:'fixture',legacyOwnedIds:[collectionFiles[3]]};
  const quote = await collectionCall('collection_quote',collectionInput);
  assert.equal(quote.status,200,JSON.stringify(quote.data));
  assert.deepEqual(quote.data.files.map(file => file.state),['locked','covered','owned','locked']);
  assert.equal(quote.data.amountPaise,1925);
  assert.deepEqual(quote.data.plans.filter(plan => plan.id.startsWith('fixture_')).map(plan => [plan.id,plan.covered,plan.paid]),
    [['fixture_current',2,4]]);

  // External ownership claims must never grant access.
  const cleanQuote = await collectionCall(
    'collection_quote',
    {slug:'fixture'}
  );

  assert.equal(cleanQuote.status,200);
  assert.equal(cleanQuote.data.amountPaise,1925);

  const injectedQuote = await collectionCall(
    'collection_quote',
    {
      slug:'fixture',
      legacyOwnedIds:collectionFiles,
      individualCoveredIds:collectionFiles,
      unresolvedHistoricalIds:collectionFiles
    }
  );

  assert.equal(injectedQuote.status,200);

  assert.deepEqual(
    injectedQuote.data.files.map(file => file.state),
    ['locked','covered','owned','locked']
  );

  assert.equal(injectedQuote.data.amountPaise,1925);
  assert.equal(injectedQuote.data.ownershipVerificationPending,false);

  assert.equal(
    injectedQuote.data.quoteKey,
    cleanQuote.data.quoteKey
  );

  assert.deepEqual(
    injectedQuote.data.items,
    cleanQuote.data.items
  );

  assert.equal(
    injectedQuote.data.available,
    cleanQuote.data.available
  );

  // Another account must not inherit D1 ownership.
  const isolatedQuote = await collectionCall(
    'collection_quote',
    collectionInput,
    'other-owner'
  );

  assert.equal(isolatedQuote.status,200);
  assert.deepEqual(
    isolatedQuote.data.files.map(file => file.state),
    ['locked','locked','locked','locked']
  );

  assert.equal(isolatedQuote.data.amountPaise,7625);

  // Unauthenticated requests must not inject ownership.
  const unauthorizedQuote = await worker.fetch(
    workerRequest('collection_quote',{
      method:'POST',
      body:{
        ...collectionInput,
        legacyOwnedIds:collectionFiles
      }
    }),
    collectionEnv
  );

  assert.equal(unauthorizedQuote.status,401);

  console.log('PASS: Collection ownership and checkout safety tests');

  const permanentQuote = await collectionCall('collection_quote',{...collectionInput,permanentAccess:true});
  assert.equal(permanentQuote.data.amountPaise,3925);
  const options = {itemType:'collection',itemId:'fixture',quoteKey:permanentQuote.data.quoteKey,permanentAccess:true,legacyOwnedIds:collectionInput.legacyOwnedIds};
  changedPrice = true;
  assert.equal((await collectionCall('create_order',options)).status,409);
  changedPrice = false;
  const restoreFetch = globalThis.fetch;
  let gatewayOrders = 0;
  let paidAmount = 3925;
  let paymentStatus = 'captured';
  globalThis.fetch = async (url,init) => {
    const pathname = new URL(url).pathname;
    if (pathname === '/v1/orders') {
      gatewayOrders++;
      assert.equal(JSON.parse(init.body).amount,3925);
      return Response.json({id:'order_collection_fixture'});
    }
    assert.equal(pathname,'/v1/payments/pay_collection_fixture');
    return Response.json({id:'pay_collection_fixture',order_id:'order_collection_fixture',amount:paidAmount,currency:'INR',status:paymentStatus});
  };
  const collectionWebhook=async (event,entity)=>{
    const body=JSON.stringify({event,payload:{payment:{entity}}});
    return worker.fetch(new Request('https://fixture/?action=razorpay_webhook',{method:'POST',
      headers:{'X-Razorpay-Signature':await hmacSha256Hex(collectionEnv.RAZORPAY_WEBHOOK_SECRET,body)},body}),collectionEnv);
  };
  try {
    const order = await collectionCall('create_order',options);
    assert.equal(order.status,200,JSON.stringify(order.data));
    const repeated = await collectionCall('create_order',options);
    assert.equal(repeated.data.order.id,order.data.order.id);
    assert.equal(gatewayOrders,1);
    const verification = {orderId:order.data.order.id,razorpayOrderId:'order_collection_fixture',
      razorpayPaymentId:'pay_collection_fixture',
      razorpaySignature:await hmacSha256Hex(collectionEnv.RAZORPAY_KEY_SECRET,'order_collection_fixture|pay_collection_fixture')};
    assert.equal((await collectionCall('verify_payment',verification,'other-owner')).status,403);
    assert.equal((await collectionCall('verify_payment',{...verification,razorpaySignature:'0'.repeat(64)})).status,400);
    paymentStatus='authorized';
    assert.equal((await collectionCall('verify_payment',verification)).status,409);
    paymentStatus='captured';
    const failed={id:'pay_collection_failed',order_id:'order_collection_fixture',amount:3925,currency:'INR',status:'failed'};
    assert.equal((await collectionWebhook('payment.failed',failed)).status,200);
    assert.equal((await collectionWebhook('payment.failed',failed)).status,200);
    assert.equal(sql.prepare('SELECT status FROM sub_orders WHERE id=?').get(order.data.order.id).status,'failed');
    assert.equal((await collectionCall('create_order',options)).data.order.id,order.data.order.id);
    assert.equal(gatewayOrders,1);
    paidAmount++;
    assert.equal((await collectionCall('verify_payment',verification)).status,409);
    assert.equal((await evaluateAccess(db,{userId:'collection-owner',resourceType:'file',resourceId:collectionFiles[0]})).allowed,false);
    paidAmount--;
    failFulfillment=true;
    assert.equal((await collectionCall('verify_payment',verification)).status,500);
    assert.equal(sql.prepare('SELECT status FROM sub_orders WHERE id=?').get(order.data.order.id).status,'failed');
    assert.equal((await evaluateAccess(db,{userId:'collection-owner',resourceType:'file',resourceId:collectionFiles[0]})).allowed,false);
    failFulfillment=false;
    const captured={...failed,id:'pay_collection_fixture',status:'captured'};
    const [callback,webhook]=await Promise.all([collectionCall('verify_payment',verification),collectionWebhook('payment.captured',captured)]);
    assert.equal(callback.status,200);
    assert.equal(webhook.status,200);
    assert.equal((await collectionWebhook('payment.captured',captured)).status,200);
    assert.equal((await collectionCall('verify_payment',verification)).status,200);
    assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM sub_payments WHERE razorpay_payment_id='pay_collection_fixture'").get().n,1);
    assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM sub_entitlements WHERE order_id=?').get(order.data.order.id).n,3);
    assert.equal((await collectionCall('collection_quote',collectionInput)).data.amountPaise,0);
    assert.equal((await collectionCall('collection_quote',collectionInput)).data.files.find(file=>file.id===collectionFiles[3]).state,'owned');
    const entitlement = await evaluateAccess(db,{userId:'collection-owner',resourceType:'file',resourceId:collectionFiles[0]});
    assert.equal(entitlement.allowed,true);
    assert.equal(entitlement.expiresAt,null);
    assert.equal(entitlement.downloadAllowed,false);
    assert.equal((await evaluateAccess(db,{userId:'collection-owner',resourceType:'file',resourceId:collectionFiles[1]})).expiresAt,null);
    const fourthEntitlement = await evaluateAccess(db,{
      userId:'collection-owner',
      resourceType:'file',
      resourceId:collectionFiles[3]
    });

    assert.equal(fourthEntitlement.allowed,true);
    assert.equal(fourthEntitlement.expiresAt,null);
    assert.equal(fourthEntitlement.downloadAllowed,false);

    assert.equal((await evaluateAccess(db,{userId:'other-owner',resourceType:'file',resourceId:collectionFiles[0]})).allowed,false);
  } finally {
    globalThis.fetch = restoreFetch;
  }
  // ==========================================
  // FRESH COMMERCIAL GENERATION ISOLATION
  // ==========================================

  // Historical (pre-cutover) records must never grant fresh access, even when
  // they are active, unexpired and marked admin_grant.
  sql.prepare(`INSERT INTO sub_entitlements
    (id,user_id,source_type,source_id,resource_type,resource_id,starts_at,expires_at,status,created_at,updated_at,download_allowed,ad_free)
    VALUES ('legacy-ent','legacy-user','admin_grant','legacy','file','legacy-file',?,NULL,'active',?,?,1,1)`)
    .run(now - 1000, now, now);
  const legacyAccess = await evaluateAccess(db, {
    userId:'legacy-user', resourceType:'file', resourceId:'legacy-file'
  });
  assert.equal(legacyAccess.allowed, false);
  assert.equal(legacyAccess.adFree, false);

  // A late-settled pre-cutover order is preserved financially but grants no
  // fresh access and raises an operator alert instead.
  const legacyOrderId = 'subord_legacy_late';
  sql.prepare(`INSERT INTO sub_orders
    (id,user_id,razorpay_order_id,item_type,item_id,amount,currency,status,snapshot,created_at,updated_at)
    VALUES (?, 'legacy-user', 'order_legacy_checkout', 'plan', 'legacy_plan', 199, 'INR', 'created', ?, ?, ?)`)
    .run(legacyOrderId, JSON.stringify({ name:'Legacy plan' }), now, now);
  const legacySettlement = await fulfillOrder(db, env,
    sql.prepare('SELECT * FROM sub_orders WHERE id=?').get(legacyOrderId),
    { paymentId:'pay_legacy_late', paymentStatus:'captured' });
  assert.equal(legacySettlement.access, 'legacy_settlement_review');
  const settledLegacyOrder = sql.prepare('SELECT * FROM sub_orders WHERE id=?').get(legacyOrderId);
  assert.equal(settledLegacyOrder.status, 'paid');
  assert.equal(settledLegacyOrder.legacy_settlement, 1);
  assert.equal(settledLegacyOrder.generation, 'legacy');
  assert.equal(sql.prepare("SELECT generation FROM sub_payments WHERE razorpay_payment_id='pay_legacy_late'").get().generation, 'legacy');
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM sub_ops_alerts WHERE kind=? AND reference=?')
    .get('late_legacy_settlement', legacyOrderId).n, 1);
  assert.equal((await evaluateAccess(db, {
    userId:'legacy-user', resourceType:'file', resourceId:'legacy-file'
  })).allowed, false);

  // Purchase history stays visible but is explicitly marked inactive.
  const historyResponse = await worker.fetch(workerRequest('my_subscriptions', {
    headers:{ Authorization:'Bearer ' + collectionEnv.SUBSCRIPTION_GATEWAY_SECRET, 'X-User-Id':'legacy-user' }
  }), collectionEnv);
  assert.equal(historyResponse.status, 200);
  const history = await historyResponse.json();
  const legacyReceipt = history.orders.find(receipt => receipt.id === legacyOrderId);
  assert.ok(legacyReceipt);
  assert.equal(legacyReceipt.accessActive, false);
  assert.equal(legacyReceipt.commercialGeneration, 'legacy');

  // The current generation still grants access normally.
  assert.equal((await evaluateAccess(db, {
    userId:'collection-owner', resourceType:'file', resourceId:collectionFiles[0]
  })).allowed, true);

  console.log('PASS: Fresh commercial generation isolation');

  // ==========================================
  // ATOMIC PURCHASE RESERVATIONS
  // ==========================================

  const reservationFiles = [
    { id:'res-a', name:'Reservation A', is_premium:1, price:25, category:'Reserved', folders:[] },
    { id:'res-b', name:'Reservation B', is_premium:1, price:30, category:'Reserved', folders:[] }
  ];
  for (const file of reservationFiles) {
    sql.prepare(`INSERT INTO sub_content_prices
      (content_type,content_id,name,free_mark,individual_price,source_price,sellable,synced_at,updated_at)
      VALUES ('file',?,?,0,?,?,1,?,?)`)
      .run(file.id, file.name, file.price, file.price, now, now);
  }
  const reservationEnv = {
    ...env,
    COMMERCIAL_CHECKOUT_PAUSED: 'false',
    SUBSCRIPTION_GATEWAY_SECRET: 'reservation-gateway',
    RAZORPAY_KEY_ID: 'rzp_test_reservation',
    RAZORPAY_KEY_SECRET: 'reservation-secret',
    RAZORPAY_WEBHOOK_SECRET: 'reservation-webhook',
    CATALOG_SERVICE: {
      fetch: async () => Response.json({ success:true, pagination:{ totalPages:1 }, files:reservationFiles })
    }
  };
  async function reservationCall(action, body, uid = 'res-user') {
    const response = await worker.fetch(workerRequest(action, {
      method:'POST', body,
      headers:{ Authorization:'Bearer reservation-gateway', 'X-User-Id':uid }
    }), reservationEnv);
    return { status:response.status, data:await response.json() };
  }

  const reservationInput = { items:[{type:'file',id:'res-a'},{type:'file',id:'res-b'}] };
  const reservationQuote = await reservationCall('cart_quote', reservationInput);
  assert.equal(reservationQuote.status, 200, JSON.stringify(reservationQuote.data));
  assert.equal(reservationQuote.data.amountPaise, 5500);
  const reservationCartOptions = {
    itemType:'cart', items:reservationInput.items, quoteKey:reservationQuote.data.quoteKey
  };

  const restoreReservationFetch = globalThis.fetch;
  let reservationGatewayOrders = 0;
  let reservationAuthorized = false;
  globalThis.fetch = async (url, init = {}) => {
    const pathname = new URL(url).pathname;
    if (pathname === '/v1/orders' && (init.method || 'GET') === 'POST') {
      reservationGatewayOrders++;
      return Response.json({ id:'order_reservation_' + reservationGatewayOrders });
    }
    const paymentsMatch = pathname.match(/^\/v1\/orders\/([^/]+)\/payments$/);
    if (paymentsMatch) {
      return Response.json({ items: reservationAuthorized
        ? [{ id:'pay_authorized', order_id:paymentsMatch[1], status:'authorized' }]
        : [] });
    }
    throw new Error('Unexpected gateway call in reservation test: ' + pathname);
  };

  try {
    // Tab A: buy one file individually.
    const individualOrder = await reservationCall('create_order', {
      itemType:'individual', itemId:'res-a', resourceType:'file'
    });
    assert.equal(individualOrder.status, 200, JSON.stringify(individualOrder.data));
    assert.equal(reservationGatewayOrders, 1);

    // Tab B: a Cart that contains the same file must not start a second payment.
    const overlappingCart = await reservationCall('create_order', reservationCartOptions);
    assert.equal(overlappingCart.status, 409);
    assert.match(overlappingCart.data.error, /still pending/i);
    assert.equal(reservationGatewayOrders, 1);
    assert.equal(sql.prepare(`SELECT COUNT(*) AS n FROM sub_orders
      WHERE user_id='res-user' AND status='created' AND razorpay_order_id IS NULL`).get().n, 0);

    // Reservations are per user: another account is unaffected.
    const otherBuyer = await reservationCall('create_order', {
      itemType:'individual', itemId:'res-a', resourceType:'file'
    }, 'res-user-2');
    assert.equal(otherBuyer.status, 200, JSON.stringify(otherBuyer.data));

    // Abandoning is only allowed when the gateway confirms no payment exists;
    // then the held resources are released and the Cart can proceed.
    const blockedAbandon = await (async () => {
      reservationAuthorized = true;
      const result = await reservationCall('abandon_order', { orderId:individualOrder.data.order.id });
      reservationAuthorized = false;
      return result;
    })();
    assert.equal(blockedAbandon.status, 409);
    assert.equal(sql.prepare(`SELECT COUNT(*) AS n FROM sub_purchase_reservations
      WHERE user_id='res-user' AND status='held'`).get().n, 1);

    const abandoned = await reservationCall('abandon_order', { orderId:individualOrder.data.order.id });
    assert.equal(abandoned.status, 200, JSON.stringify(abandoned.data));
    assert.equal(sql.prepare(`SELECT COUNT(*) AS n FROM sub_purchase_reservations
      WHERE user_id='res-user' AND status='held'`).get().n, 0);

    const cartOrder = await reservationCall('create_order', reservationCartOptions);
    assert.equal(cartOrder.status, 200, JSON.stringify(cartOrder.data));
    const cartOrderId = cartOrder.data.order.id;
    assert.deepEqual(
      sql.prepare(`SELECT resource_id,status FROM sub_purchase_reservations
        WHERE user_id='res-user' ORDER BY resource_id`).all().map(row => [row.resource_id, row.status]),
      [['res-a','held'],['res-b','held']]
    );
    assert.equal(sql.prepare(`SELECT COUNT(*) AS n FROM sub_purchase_reservations
      WHERE order_id=?`).get(cartOrderId).n, 2);

    // An identical retry reuses the same pending order instead of charging twice.
    const gatewayBeforeRetry = reservationGatewayOrders;
    const repeatedCart = await reservationCall('create_order', reservationCartOptions);
    assert.equal(repeatedCart.status, 200, JSON.stringify(repeatedCart.data));
    assert.equal(repeatedCart.data.order.id, cartOrderId);
    assert.equal(reservationGatewayOrders, gatewayBeforeRetry);

    console.log('PASS: Atomic purchase reservations');
  } finally {
    globalThis.fetch = restoreReservationFetch;
  }

  const bookId = 'f1234567-0000-4000-8000-000000000001';
  const anotherBook = 'f1234567-0000-4000-8000-000000000002';
  const addBook = (id, slug) => {
    sql.prepare(`INSERT INTO books_catalog (id,slug,title,category,draft,updated_by,status,published_version,
      reading_access,sale_price_paise,purchase_permissions) VALUES (?,?,?,'Science','{}','admin','published',1,'restricted',4200,5)`)
      .run(id, slug, slug);
    sql.prepare(`INSERT INTO books_versions (book_id,version,title,description,category,content,published_by)
      VALUES (?,1,?,'','Science','{}','admin')`).run(id, slug);
  };
  addBook(bookId, 'fixture-physics');
  addBook(anotherBook, 'fixture-chemistry');
  const bookEnv = { ...secureEnv, BOOKS_ENGINE_ENABLED: 'true', BOOKS_CHECKOUT_ENABLED: 'true', COMMERCIAL_CHECKOUT_PAUSED: 'false',
    RAZORPAY_KEY_ID: 'rzp_test_book_fixture', RAZORPAY_KEY_SECRET: 'book-payment-fixture' };
  const bookCall = async (action, body, uid = 'book-buyer', config = bookEnv) => {
    const response = await worker.fetch(workerRequest(action, { method: 'POST', body, headers: {
      Authorization: 'Bearer ' + bookEnv.SUBSCRIPTION_GATEWAY_SECRET, 'X-User-Id': uid, 'X-Admin-Id': 'admin-fixture',
    } }), config);
    return { status: response.status, data: await response.json() };
  };
  const bookDecision = async (uid, resourceId = bookId) => (await bookCall('evaluate_access',
    { resourceType: 'book', resourceId, category: 'UNTRUSTED', isFreeResource: true }, uid)).data.decision;
  const capabilities = decision => [decision.read.allowed, decision.pdf.allowed, decision.offline.allowed, decision.ads.allowed];
  assert.deepEqual(capabilities(await bookDecision('book-buyer')), [false,false,false,false]);
  const bookBenefit = await bookCall('admin_save_benefit', {
    name: 'Read fixture physics', benefit_type: 'book_read', price: 0, status: 'active',
    visibility: 'public', validity_duration: 1, validity_unit: 'days', scope: [{ type: 'book', id: bookId }],
  });
  assert.equal(bookBenefit.status, 200, JSON.stringify(bookBenefit.data));
  const bookBenefitOrder = { itemType: 'benefit', itemId: bookBenefit.data.benefitId };
  assert.equal((await bookCall('create_order', bookBenefitOrder, 'benefit-reader', { ...bookEnv, BOOKS_CHECKOUT_ENABLED: 'false' })).status, 404);
  const benefitPurchase = await bookCall('create_order', bookBenefitOrder, 'benefit-reader');
  assert.equal(benefitPurchase.status, 200, JSON.stringify(benefitPurchase.data));
  assert.deepEqual(capabilities(await bookDecision('benefit-reader')), [true,false,false,false]);
  assert.deepEqual(capabilities(await bookDecision('benefit-reader', anotherBook)), [false,false,false,false]);

  const staticPackage = await bookCall('admin_save_package', {
    name: 'Book PDF and ad-free', selling_price: 0, validity_duration: 1, validity_unit: 'days', status: 'active',
    inclusion_mode: 'static', included_content: [{ type: 'book', id: bookId }],
    book_permissions: 2, ad_free_benefits: true, visibility: 'public',
  });
  assert.equal(staticPackage.status, 200, JSON.stringify(staticPackage.data));
  const packageCheckout = { itemType: 'package', itemId: staticPackage.data.packageId };
  assert.equal((await bookCall('create_order', packageCheckout, 'book-buyer',
    { ...bookEnv, BOOKS_CHECKOUT_ENABLED: 'false' })).status, 409);
  assert.equal((await bookCall('create_order', packageCheckout)).status, 200);
  assert.deepEqual(capabilities(await bookDecision('book-buyer')), [false,true,false,true]);
  assert.deepEqual(capabilities(await bookDecision('someone-else')), [false,false,false,false]);
  assert.deepEqual(capabilities(await bookDecision('book-buyer', anotherBook)), [false,false,false,false]);
  const dynamicBooks = await bookCall('admin_save_package', {
    name: 'Science book offline', selling_price: 0, validity_duration: 1, validity_unit: 'days', status: 'active',
    inclusion_mode: 'dynamic', conditions: [{ field: 'type', values: ['book'] }, { field: 'category', values: ['Science'] }],
    excluded_content: [{ type: 'book', id: anotherBook }], book_permissions: 4, visibility: 'public',
  });
  assert.equal(dynamicBooks.status, 200, JSON.stringify(dynamicBooks.data));
  assert.equal((await bookCall('create_order', { itemType: 'package', itemId: dynamicBooks.data.packageId })).status, 200);
  assert.deepEqual(capabilities(await bookDecision('book-buyer')), [false,true,true,true]);
  assert.deepEqual(capabilities(await bookDecision('book-buyer', anotherBook)), [false,false,false,false]);
  sql.prepare('UPDATE sub_entitlement_rules SET expires_at=? WHERE source_id=?').run(Date.now() - 1, staticPackage.data.packageId);
  assert.deepEqual(capabilities(await bookDecision('book-buyer')), [false,false,true,false]);

  const expiryPlan = await bookCall('admin_save_plan', {
    name: 'Expiry regression plan', plan_type: 'complete', selling_price: 0,
    validity_duration: 1, validity_unit: 'days',
    packageIds: [staticPackage.data.packageId, dynamicBooks.data.packageId],
  });
  assert.equal(expiryPlan.status, 200);
  const expiryUser = 'expiry-plan-buyer';
  const expiryCheckout = await bookCall('create_order', {
    itemType: 'plan', itemId: expiryPlan.data.planId
  }, expiryUser);
  assert.equal(expiryCheckout.status, 200);
  const expirySub = sql.prepare('SELECT * FROM sub_subscriptions WHERE user_id=?').get(expiryUser);
  // Existing rows may have an older expiry after the plan's expiry was edited.
  sql.prepare('UPDATE sub_entitlements SET expires_at=NULL, ad_free=1 WHERE source_id=?').run(expirySub.id);
  sql.prepare('UPDATE sub_entitlement_rules SET expires_at=NULL WHERE source_id=?').run(expirySub.id);
  sql.prepare(`INSERT INTO sub_download_permissions
    (id,user_id,source_type,source_id,scope,starts_at,created_at,updated_at,generation)
    VALUES ('expiry-download',?,'subscription',?,'["file:*"]',?,?,?,?)`)
    .run(expiryUser, expirySub.id, expirySub.starts_at, expirySub.starts_at, expirySub.starts_at, GENERATION);
  await grantExplanationPermission(db, {userId:expiryUser, sourceId:expirySub.id, scope:['mock:*'],
    startsAt:expirySub.starts_at, expiresAt:null});

  const fileDecision = (userId, isFreeResource = false) => evaluateAccess(db,
    {userId, resourceType:'file', resourceId:'file_1', isFreeResource});
  const originalNow = Date.now;
  try {
    Date.now = () => expirySub.expires_at - 1;
    const paidFile = await fileDecision(expiryUser);
    const freeFile = await fileDecision(expiryUser, true);
    assert.equal(paidFile.expiresAt, expirySub.expires_at);
    assert.equal(paidFile.downloadExpiresAt, expirySub.expires_at);
    assert.equal(freeFile.expiresAt, null);
    assert.equal(freeFile.downloadExpiresAt, expirySub.expires_at);
    assert.equal(freeFile.adFreeExpiresAt, expirySub.expires_at);
    assert.deepEqual(freeFile.activePlanExpiries, {[expiryPlan.data.planId]:expirySub.expires_at});
    assert.deepEqual(freeFile.activePlanIds, [expiryPlan.data.planId]);
    assert.equal((await explain(expiryUser, 'mock_explanation', 'paper')).expiresAt, expirySub.expires_at);
    const book = await bookDecision(expiryUser);
    assert.deepEqual(capabilities(book), [false,true,true,true]);
    assert.equal(book.pdf.expiresAt, expirySub.expires_at);
    assert.equal(book.offline.expiresAt, expirySub.expires_at);

    Date.now = () => expirySub.expires_at;
    assert.equal((await fileDecision(expiryUser)).allowed, false);
    const publicFile = await fileDecision(expiryUser, true);
    assert.equal(publicFile.allowed, true);
    assert.equal(publicFile.downloadAllowed, false);
    assert.equal(publicFile.adFree, false);
    assert.deepEqual(publicFile.activePlanIds, []);
    assert.equal((await explain(expiryUser, 'mock_explanation', 'paper')).allowed, false);
    assert.deepEqual(capabilities(await bookDecision(expiryUser)), [false,false,false,false]);
    assert.equal(sql.prepare('SELECT status FROM sub_subscriptions WHERE id=?').get(expirySub.id).status, 'active');
  } finally {
    Date.now = originalNow;
  }
  const revisedExpiry = Date.now() + 3600000;
  const changed = await bookCall('admin_update_subscription',
    {id:expirySub.id, action:'extend', expiresAt:revisedExpiry}, expiryUser);
  assert.equal(changed.status, 200);
  assert.equal((await bookDecision(expiryUser)).offline.expiresAt, revisedExpiry);
  assert.equal((await explain(expiryUser, 'mock_explanation', 'paper')).expiresAt, revisedExpiry);
  assert.equal((await fileDecision(expiryUser, true)).downloadExpiresAt, revisedExpiry);

  const metadataPackage = await bookCall('admin_save_package', {
    name: 'Physics reading', selling_price: 0, validity_duration: 1, validity_unit: 'days', status: 'active',
    inclusion_mode: 'dynamic',
    conditions: [{ field: 'type', values: ['book'] }, { field: 'course', values: ['BSc'] },
      { field: 'language', values: ['English'] }, { field: 'tag', operator: 'contains', values: ['Mechanics'] }],
    book_permissions: 1, visibility: 'public',
  });
  assert.equal(metadataPackage.status, 200, JSON.stringify(metadataPackage.data));
  assert.equal((await bookCall('create_order', { itemType: 'package', itemId: metadataPackage.data.packageId }, 'metadata-reader')).status, 200);
  const futureBook = 'f1234567-0000-4000-8000-000000000003';
  sql.prepare(`INSERT INTO books_catalog (id,slug,title,draft,updated_by,reading_access) VALUES (?,?,?,'{}','admin','restricted')`)
    .run(futureBook, 'fixture-mechanics', 'Fixture mechanics');
  const publishMetadata = (version, tag) => {
    sql.prepare(`INSERT INTO books_versions (book_id,version,title,description,category,content,published_by,metadata)
      VALUES (?,?,?,'','Science','{}','admin',?)`).run(futureBook, version, 'Fixture mechanics',
      JSON.stringify({ course: 'bsc', language: 'English', tags: [tag] }));
    sql.prepare("UPDATE books_catalog SET status='published',published_version=? WHERE id=?").run(version, futureBook);
  };
  assert.equal((await bookDecision('metadata-reader', futureBook)).allowed, false);
  publishMetadata(1, 'Biomechanics');
  assert.deepEqual(capabilities(await bookDecision('metadata-reader', futureBook)), [false,false,false,false]);
  publishMetadata(2, 'mechanics');
  assert.deepEqual(capabilities(await bookDecision('metadata-reader', futureBook)), [true,false,false,false]);

  const originalBookFetch = globalThis.fetch;
  let bookCharges = 0;
  globalThis.fetch = async (input, options) => {
    const url = new URL(input);
    if (url.hostname === 'api.razorpay.com' && url.pathname === '/v1/orders' && options?.method === 'POST') {
      bookCharges++;
      const order = JSON.parse(options.body);
      assert.equal(order.amount, 4200);
      return Response.json({ id: 'order_book_fixture' });
    }
    if (url.hostname === 'api.razorpay.com' && url.pathname === '/v1/payments/pay_book_fixture') {
      return Response.json({ id: 'pay_book_fixture', order_id: 'order_book_fixture', amount: 4200, currency: 'INR', status: 'captured' });
    }
    throw Error('Unexpected network request in Books checkout fixture');
  };
  try {
    const request = { itemType: 'individual', resourceType: 'book', itemId: bookId, amount: 1, bookPermissions: 7 };
    const sale = await bookCall('create_order', request);
    assert.equal(sale.status, 200, JSON.stringify(sale.data));
    const { order } = sale.data;
    assert.equal((await bookCall('create_order', request)).data.order.id, order.id);
    assert.equal(bookCharges, 1);
    const verify = {
      orderId: order.id, razorpayPaymentId: 'pay_book_fixture', razorpayOrderId: 'order_book_fixture',
      razorpaySignature: await hmacSha256Hex(bookEnv.RAZORPAY_KEY_SECRET, 'order_book_fixture|pay_book_fixture'),
    };
    assert.equal((await bookCall('verify_payment', { ...verify, razorpaySignature: '0'.repeat(64) })).status, 400);
    assert.equal((await bookCall('verify_payment', verify)).status, 200);
    assert.equal((await bookCall('verify_payment', verify)).status, 200);
    assert.equal((await bookCall('create_order', request)).status, 409);
    const access = await bookDecision('book-buyer');
    assert.deepEqual(capabilities(access), [true,false,true,false]);
    assert.equal(access.read.expiresAt, null);
    assert.equal(access.offline.expiresAt, null);
    const body = JSON.stringify({ event: 'refund.processed', payload: { refund: { entity: {
      id: 'refund_book_fixture', payment_id: 'pay_book_fixture', amount: 4200, currency: 'INR', status: 'processed',
    } } } });
    const signature = await hmacSha256Hex(bookEnv.RAZORPAY_WEBHOOK_SECRET, body);
    const refund = await worker.fetch(workerRequest('razorpay_webhook', { method: 'POST',
      headers: { 'X-Razorpay-Signature': signature }, body: JSON.parse(body) }), bookEnv);
    assert.equal(refund.status, 200);
    assert.deepEqual(capabilities(await bookDecision('book-buyer')), [false,false,true,false]);
  } finally {
    globalThis.fetch = originalBookFetch;
  }
  console.log('PASS: Books package and individual entitlement isolation');
  console.log('✅ SubscriptionX Unit Tests Passed Successfully!');
}

runTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});

const fileOffer = {type:'file',id:'file-offer',category:'Science',title:'Physics 2025',tags:['Mechanics']};
assert.equal(filePackageCovers({included_content:[{type:'folder',id:'science'}]}, fileOffer, ['science']), true);
assert.equal(filePackageCovers({included_content:[{type:'category',id:'SCIENCE'}]}, fileOffer), true);
assert.equal(filePackageCovers({included_content:[{type:'ad_free',id:'*'}]}, fileOffer), false);
assert.equal(filePackageCovers({included_content:[{type:'all_website',id:'*'}],
  excluded_content:[{type:'file',id:'file-offer'}]}, fileOffer), false);
assert.equal(filePackageCovers({inclusion_mode:'dynamic',conditions:[{field:'tag',values:['Mechanics']}]},fileOffer), true);
assert.equal(filePackageCovers({inclusion_mode:'dynamic',conditions:[{field:'tag',values:['Unrelated']}]},fileOffer), false);

const contextualPackage={inclusion_mode:'dynamic',conditions:[
  {field:'subcategory',values:['Physics']},{field:'tag',values:['Mechanics']}
]};
for(const [operator,subcategory,tag,expected] of [
  ['AND','Physics','Mechanics',true],['AND','Biology','Mechanics',false],
  ['OR','Biology','Mechanics',true],['OR','Biology','Cells',false]
]){
  assert.equal(filePackageCovers({...contextualPackage,condition_operator:operator},
    {type:'quiz',id:'new-paper',subcategory,tags:[tag]}),expected);
}
