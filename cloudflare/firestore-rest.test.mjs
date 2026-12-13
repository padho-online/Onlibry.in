// Workers-native Firestore transport fixtures.
//
// firebase-admin's REST fallback compiles protobuf descriptors with
// `new Function`, which Workers forbids. These fixtures pin the behaviour of the
// replacement transport: value encoding, write masks and transforms, queries and
// cursors, batches, transactions (including ABORTED retries) and token minting.
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { RestFirestore, Timestamp, restFirestore } from '../lib/firestore-rest.js';
import { FieldPath } from '../lib/firestore-sentinels.js';
import { FieldValue } from '../lib/firestore-sentinels.js';

const PROJECT = 'demo-project';
const DOCS = `projects/${PROJECT}/databases/(default)/documents`;
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: { 'Content-Type': 'application/json' },
});

function harness(handler) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const target = String(url);
    const call = {
      url: target,
      method: init.method || 'GET',
      headers: init.headers || {},
      body: init.body ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    if (target === TOKEN_URL) return handler.token ? handler.token(call) : json({ access_token: 'test-token', expires_in: 3600 });
    return handler.firestore(call);
  };
  const client = new RestFirestore({
    projectId: PROJECT,
    clientEmail: 'fixture@demo-project.iam.gserviceaccount.com',
    privateKey: 'unused',
    accessToken: async () => 'test-token',
    fetch: fetchImpl,
  });
  return { client, calls };
}

// 1. Documents are written with the admin SDK's field shape and merge masks.
{
  const { client, calls } = harness({ firestore: () => json({ writeResults: [{}] }) });
  await client.collection('users').doc('u1').set(
    { name: 'Ada', profile: { city: 'Kolkata' }, tags: ['a', 'b'], score: 4.5, active: true, cleared: null },
    { merge: true },
  );
  const write = calls[0].body.writes[0];
  assert.equal(write.update.name, `${DOCS}/users/u1`);
  assert.deepEqual(write.updateMask.fieldPaths, ['name', 'profile.city', 'tags', 'score', 'active', 'cleared']);
  assert.deepEqual(write.update.fields.name, { stringValue: 'Ada' });
  assert.deepEqual(write.update.fields.profile, { mapValue: { fields: { city: { stringValue: 'Kolkata' } } } });
  assert.deepEqual(write.update.fields.tags, { arrayValue: { values: [{ stringValue: 'a' }, { stringValue: 'b' }] } });
  assert.deepEqual(write.update.fields.score, { doubleValue: 4.5 });
  assert.deepEqual(write.update.fields.active, { booleanValue: true });
  assert.deepEqual(write.update.fields.cleared, { nullValue: null });
}

// 2. Replace writes carry no mask, creates require absence, deletes target names.
{
  const { client, calls } = harness({ firestore: () => json({}) });
  await client.collection('a').doc('b').set({ one: 1 });
  await client.collection('a').doc('c').create({ one: 1 });
  await client.collection('a').doc('d').delete();
  assert.equal(Object.hasOwn(calls[0].body.writes[0], 'updateMask'), false);
  assert.deepEqual(calls[1].body.writes[0].currentDocument, { exists: false });
  assert.deepEqual(calls[2].body.writes[0], { delete: `${DOCS}/a/d` });
}

// 3. Updates split plain fields, deletions and transforms into a mask plus a
//    field-transform write, matching the admin SDK's request semantics.
{
  const { client, calls } = harness({ firestore: () => json({}) });
  await client.collection('users').doc('u1').update({
    'profile.name': 'Ada',
    gone: FieldValue.delete(),
    seenAt: FieldValue.serverTimestamp(),
    tags: FieldValue.arrayUnion('x', 'y'),
    attempts: FieldValue.increment(2),
  });
  const [update, transform] = calls[0].body.writes;
  assert.deepEqual(update.updateMask.fieldPaths, ['profile.name', 'gone']);
  assert.deepEqual(update.update.fields.profile, { mapValue: { fields: { name: { stringValue: 'Ada' } } } });
  assert.equal(transform.transform.document, `${DOCS}/users/u1`);
  assert.deepEqual(transform.transform.fieldTransforms, [
    { fieldPath: 'seenAt', setToServerValue: 'REQUEST_TIME' },
    { fieldPath: 'tags', appendMissingElements: { values: [{ stringValue: 'x' }, { stringValue: 'y' }] } },
    { fieldPath: 'attempts', increment: { integerValue: '2' } },
  ]);
}

// InstaPublishX stores approval parts under numeric map keys.
{
  const { client, calls } = harness({ firestore: () => json({}) });
  await client.collection('instagramDetect').doc('fixture').update({
    approvals: { 0: { status: 'approved', at: FieldValue.serverTimestamp() } },
    'transfers.1': FieldValue.delete(),
  });
  const [update, transform] = calls[0].body.writes;
  assert.deepEqual(update.updateMask.fieldPaths, ['approvals.`0`.status', 'transfers.`1`']);
  assert.deepEqual(update.update.fields.approvals.mapValue.fields['0'].mapValue.fields.status, { stringValue: 'approved' });
  assert.deepEqual(transform.transform.fieldTransforms, [
    { fieldPath: 'approvals.`0`.at', setToServerValue: 'REQUEST_TIME' },
  ]);
}

// 4. Reads decode every value type the handlers consume.
{
  const { client, calls } = harness({
    firestore: () => json({
      name: `${DOCS}/config/plans`,
      fields: {
        title: { stringValue: 'Plans' },
        count: { integerValue: '7' },
        price: { doubleValue: 29.5 },
        enabled: { booleanValue: true },
        missing: { nullValue: null },
        nested: { mapValue: { fields: { deep: { stringValue: 'v' } } } },
        list: { arrayValue: { values: [{ integerValue: '1' }, { stringValue: 'two' }] } },
        at: { timestampValue: '2026-12-10T10:00:00.000Z' },
        other: { referenceValue: `${DOCS}/users/u2` },
        bytes: { bytesValue: 'AQID' },
      },
    }),
  });
  const snapshot = await client.collection('config').doc('plans').get();
  assert.equal(snapshot.exists, true);
  assert.equal(snapshot.id, 'plans');
  assert.equal(snapshot.ref.path, 'config/plans');
  assert.equal(calls[0].headers.Authorization, 'Bearer test-token');
  const data = snapshot.data();
  assert.equal(data.title, 'Plans');
  assert.equal(data.count, 7);
  assert.equal(data.price, 29.5);
  assert.equal(data.enabled, true);
  assert.equal(data.missing, null);
  assert.equal(snapshot.get('nested.deep'), 'v');
  assert.equal(snapshot.get('nested.absent'), undefined);
  assert.deepEqual(data.list, [1, 'two']);
  assert.equal(data.at instanceof Timestamp, true);
  assert.equal(data.at.toMillis(), Date.parse('2026-12-10T10:00:00.000Z'));
  assert.equal(data.other, `${DOCS}/users/u2`);
  assert.deepEqual([...data.bytes], [1, 2, 3]);
}

// 5. A missing document is a snapshot with exists=false rather than an error.
{
  const { client } = harness({ firestore: () => json({ error: { code: 404, status: 'NOT_FOUND', message: 'no doc' } }, 404) });
  const snapshot = await client.collection('files').doc('absent').get();
  assert.equal(snapshot.exists, false);
  assert.equal(snapshot.data(), undefined);
  assert.equal(snapshot.get('anything'), undefined);
}

// 6. Queries translate filters, ordering, projections and limits.
{
  const { client, calls } = harness({
    firestore: call => {
      assert.ok(call.url.endsWith(`${BASE}:runQuery`));
      assert.equal(call.body.structuredQuery.from[0].collectionId, 'instagramDetect');
      assert.deepEqual(call.body.structuredQuery.where, {
        compositeFilter: {
          op: 'AND',
          filters: [
            { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'detected' } } },
            { fieldFilter: { field: { fieldPath: 'nextAt' }, op: 'LESS_THAN_OR_EQUAL', value: { integerValue: '100' } } },
          ],
        },
      });
      assert.deepEqual(call.body.structuredQuery.orderBy, [
        { field: { fieldPath: 'nextAt' }, direction: 'ASCENDING' },
        { field: { fieldPath: '__name__' }, direction: 'DESCENDING' },
      ]);
      assert.deepEqual(call.body.structuredQuery.select, { fields: [{ fieldPath: 'status' }] });
      assert.equal(call.body.structuredQuery.limit, 25);
      assert.equal(call.body.structuredQuery.offset, 5);
      return json([
        { document: { name: `${DOCS}/instagramDetect/one`, fields: { status: { stringValue: 'detected' } } }, readTime: '2026-12-10T10:00:00Z' },
        { readTime: '2026-12-10T10:00:01Z' },
      ]);
    },
  });
  const snapshot = await client.collection('instagramDetect')
    .where('status', '==', 'detected')
    .where('nextAt', '<=', 100)
    .orderBy('nextAt')
    .orderBy(FieldPath.documentId(), 'desc')
    .select('status')
    .limit(25)
    .offset(5)
    .get();
  assert.equal(snapshot.size, 1);
  assert.equal(snapshot.empty, false);
  assert.deepEqual(snapshot.docs.map(doc => doc.id), ['one']);
  const seen = [];
  snapshot.forEach(doc => seen.push(doc.data().status));
  assert.deepEqual(seen, ['detected']);
}

// 7. Cursors accept document snapshots and document-id ranges.
{
  const snapshotDocument = { name: `${DOCS}/jobs/abc`, fields: { createdAt: { integerValue: '5' } } };
  const { client, calls } = harness({ firestore: () => json([{ document: snapshotDocument }]) });
  const first = (await client.collection('jobs').orderBy('createdAt', 'desc').limit(1).get()).docs[0];
  await client.collection('jobs').orderBy('createdAt', 'desc').startAfter(first).get();
  assert.deepEqual(calls[1].body.structuredQuery.startAt, {
    values: [{ integerValue: '5' }, { referenceValue: `${DOCS}/jobs/abc` }],
    before: false,
  });

  await client.collection('posts').orderBy(FieldPath.documentId()).startAt('ab').endAt('ab\uf8ff').limit(450).get();
  assert.deepEqual(calls[2].body.structuredQuery.startAt, {
    values: [{ referenceValue: `${DOCS}/posts/ab` }],
    before: true,
  });
  assert.deepEqual(calls[2].body.structuredQuery.endAt, {
    values: [{ referenceValue: `${DOCS}/posts/ab\uf8ff` }],
    before: false,
  });
}

// 8. Batches commit once with every queued operation.
{
  const { client, calls } = harness({ firestore: () => json({}) });
  const batch = client.batch();
  batch.set(client.collection('a').doc('one'), { v: 1 });
  batch.update(client.collection('a').doc('two'), { v: 2 });
  batch.delete(client.collection('a').doc('three'));
  await batch.commit();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.writes.length, 3);
  assert.deepEqual(calls[0].body.writes.map(write => write.delete || write.update.name), [
    `${DOCS}/a/one`,
    `${DOCS}/a/two`,
    `${DOCS}/a/three`,
  ]);
}

// 9. getAll reads documents through one :batchGet per chunk, not one request
//    per reference (Workers allows 50 subrequests per invocation).
{
  const { client, calls } = harness({
    firestore: call => json(call.body.documents.map(name => ({ found: { name, fields: { status: { stringValue: 'detected' } } } }))),
  });
  const snapshots = await client.getAll(
    client.collection('a').doc('1'),
    client.collection('a').doc('2'),
  );
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.endsWith('documents:batchGet'));
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(calls[0].body.documents, [`${DOCS}/a/1`, `${DOCS}/a/2`]);
  assert.equal(snapshots.length, 2);
  assert.deepEqual(snapshots.map(snapshot => snapshot.exists), [true, true]);
  assert.deepEqual(snapshots.map(snapshot => snapshot.data().status), ['detected', 'detected']);

  // Large reads are split into bounded chunks of 100, and a missing document is
  // a snapshot with exists=false rather than an error.
  const many = Array.from({ length: 250 }, (_, index) => client.collection('a').doc(String(index)));
  const bulk = await client.getAll(...many);
  assert.equal(calls.length, 4);
  assert.equal(bulk.length, 250);
  assert.equal(bulk[249].id, '249');
}

// 9b. A trailing ReadOptions object is not a document reference; its fieldMask
//     is forwarded as a DocumentMask. The Instagram dashboard projects
//     `{fieldMask:['status']}`; treating it as a ref made every admin page load
//     fail with "ref.get is not a function".
{
  const { client, calls } = harness({
    firestore: call => json(call.body.documents.map(name => (name.endsWith('/4')
      ? { missing: name }
      : { found: { name, fields: { status: { stringValue: 'detected' } } } }))),
  });
  const snapshots = await client.getAll(
    client.collection('instagramJobs').doc('1'),
    client.collection('instagramJobs').doc('2'),
    { fieldMask: ['status'] },
  );
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].body.mask, { fieldPaths: ['status'] });
  assert.deepEqual(calls[0].body.documents, [`${DOCS}/instagramJobs/1`, `${DOCS}/instagramJobs/2`]);
  assert.equal(snapshots.length, 2);
  assert.deepEqual(snapshots.map(snapshot => snapshot.id), ['1', '2']);
  assert.equal(snapshots[0].data().status, 'detected');

  // A reference in the last position is still read, without a mask.
  const single = await client.getAll(client.collection('instagramJobs').doc('3'));
  assert.equal(single.length, 1);
  assert.equal(single[0].id, '3');
  assert.equal(Object.hasOwn(calls[1].body, 'mask'), false);

  // A missing document is reported as absent, and no request is made for nothing.
  const missing = await client.getAll(
    client.collection('instagramJobs').doc('4'),
    { fieldMask: ['status'] },
  );
  assert.equal(missing[0].exists, false);
  assert.equal(missing[0].data(), undefined);

  const before = calls.length;
  assert.deepEqual(await client.getAll(), []);
  assert.equal(calls.length, before);
}

// 10. Transactions read through the transaction and commit once.
{
  let begin = 0;
  const { client, calls } = harness({
    firestore: call => {
      if (call.url.endsWith(':beginTransaction')) { begin += 1; return json({ transaction: 'tx-1' }); }
      if (call.url.includes('/users/u1?')) return json({ name: `${DOCS}/users/u1`, fields: { balance: { integerValue: '3' } } });
      if (call.url.endsWith(':commit')) return json({ writeResults: [{ updateTime: '2026-12-10T10:00:00Z' }] });
      throw new Error('unexpected ' + call.url);
    },
  });
  const result = await client.runTransaction(async transaction => {
    const snapshot = await transaction.get(client.collection('users').doc('u1'));
    transaction.update(snapshot.ref, { balance: FieldValue.increment(1) });
    return snapshot.data().balance;
  });
  assert.equal(result, 3);
  assert.equal(begin, 1);
  assert.equal(calls[1].url.endsWith('/users/u1?transaction=tx-1'), true);
  const commit = calls.find(call => call.url.endsWith(':commit'));
  assert.equal(commit.body.transaction, 'tx-1');
  assert.equal(commit.body.writes.length, 1);
}

// The Combined planner reads source and suppression records in one transaction.
{
  const {client,calls}=harness({firestore:call=>{
    if(call.url.endsWith(':beginTransaction'))return json({transaction:'tx-combined'});
    if(call.url.endsWith(':batchGet'))return json(call.body.documents.toReversed().map(name=>name.endsWith('/missing')
      ?{missing:name}:{found:{name,fields:{status:{stringValue:'detected'}}}}));
    if(call.url.endsWith(':commit'))return json({});
    throw new Error('unexpected '+call.url);
  }});
  const ids=Array.from({length:48},(_,index)=>'current-affairs-'+index);
  const refs=[...ids,'missing',ids[0]].map(id=>client.doc('instagramDetect/'+id));
  await client.runTransaction(async tx=>{
    const values=await tx.getAll(...refs,{fieldMask:['status']});
    assert.deepEqual(values.map(value=>value.id),[...ids,'missing',ids[0]]);
    assert.equal(values[48].exists,false);
    assert.equal(values[49].data().status,'detected');
    tx.update(values[0].ref,{status:'detected'});
  });
  assert.equal(calls.length,3,'the same transaction must fit the Cloudflare subrequest budget');
  assert.equal(calls[1].body.transaction,'tx-combined');
  assert.equal(calls[1].body.documents.length,49);
  assert.deepEqual(calls[1].body.mask,{fieldPaths:['status']});
  assert.equal(calls[2].body.transaction,'tx-combined');
}

// Collection references must support transactional reads, including subcollections.
{
  const {client,calls}=harness({firestore:call=>{
    if(call.url.endsWith(':beginTransaction'))return json({transaction:'tx-collection'});
    if(call.url.endsWith(':runQuery'))return json([{document:{name:`${DOCS}/posts/p1/carouselRecipes/r1`,fields:{}}}]);
    if(call.url.endsWith(':commit'))return json({});
    throw new Error('unexpected '+call.url);
  }});
  await client.runTransaction(async tx=>{
    const rows=await tx.get(client.doc('posts/p1').collection('carouselRecipes'));
    assert.equal(rows.size,1);
    tx.delete(rows.docs[0].ref);
  });
  const query=calls.find(call=>call.url.endsWith(':runQuery'));
  assert.equal(query.body.transaction,'tx-collection');
  assert.equal(query.body.structuredQuery.from[0].collectionId,'carouselRecipes');
  assert.equal(calls.at(-1).body.transaction,'tx-collection');
}

// 11. ABORTED transactions roll back and retry with a fresh transaction id.
{
  let attempt = 0;
  const rolledBack = [];
  const { client } = harness({
    firestore: call => {
      if (call.url.endsWith(':beginTransaction')) { attempt += 1; return json({ transaction: `tx-${attempt}` }); }
      if (call.url.endsWith(':rollback')) { rolledBack.push(call.body.transaction); return json({}); }
      if (call.url.includes('/counters/c1?')) return json({ name: `${DOCS}/counters/c1`, fields: { n: { integerValue: '1' } } });
      if (call.url.endsWith(':commit')) {
        if (attempt === 1) return json({ error: { code: 409, status: 'ABORTED', message: 'contended' } }, 409);
        return json({});
      }
      throw new Error('unexpected ' + call.url);
    },
  });
  let runs = 0;
  const value = await client.runTransaction(async transaction => {
    runs += 1;
    const snapshot = await transaction.get(client.collection('counters').doc('c1'));
    transaction.set(snapshot.ref, { n: FieldValue.increment(1) });
    return snapshot.data().n;
  });
  assert.equal(value, 1);
  assert.equal(runs, 2);
  assert.deepEqual(rolledBack, ['tx-1']);
}

// 12. Transactions surface real failures without retrying forever.
{
  const { client } = harness({
    firestore: call => {
      if (call.url.endsWith(':beginTransaction')) return json({ transaction: 'tx-x' });
      if (call.url.endsWith(':rollback')) return json({});
      if (call.url.includes('/users/u9?')) return json({ error: { code: 403, status: 'PERMISSION_DENIED', message: 'nope' } }, 403);
      throw new Error('unexpected ' + call.url);
    },
  });
  await assert.rejects(
    () => client.runTransaction(transaction => transaction.get(client.collection('users').doc('u9'))),
    error => error.status === 403 && /nope/.test(error.message),
  );
}

// 13. collection.add() returns a reference with a generated 20-character id.
{
  const { client, calls } = harness({ firestore: () => json({}) });
  const ref = await client.collection('logs').add({ message: 'hi' });
  assert.equal(ref.id.length, 20);
  assert.equal(ref.path, `logs/${ref.id}`);
  assert.equal(calls[0].body.writes[0].update.name, `${DOCS}/logs/${ref.id}`);
}

// 14. Service-account tokens are minted with RS256 and cached between calls.
{
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), body: init.body, headers: init.headers });
    if (String(url) === TOKEN_URL) {
      const params = new URLSearchParams(String(init.body));
      assert.equal(params.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
      assert.equal(String(params.get('assertion')).split('.').length, 3);
      return json({ access_token: 'minted-token', expires_in: 3600 });
    }
    return json({ name: `${DOCS}/a/b`, fields: {} });
  };
  const client = new RestFirestore({
    projectId: PROJECT,
    clientEmail: 'fixture@demo-project.iam.gserviceaccount.com',
    privateKey,
    fetch: fetchImpl,
  });
  await client.collection('a').doc('b').get();
  await client.collection('a').doc('b').get();
  assert.equal(calls.filter(call => call.url === TOKEN_URL).length, 1);
  const documentCalls = calls.filter(call => call.url !== TOKEN_URL);
  assert.equal(documentCalls.length, 2);
  assert.equal(documentCalls[0].headers.Authorization, 'Bearer minted-token');
}

// 15. The facade stays lazy and takes injected credentials for tests.
{
  const facade = restFirestore({
    projectId: PROJECT,
    accessToken: async () => 'facade-token',
    fetch: async () => json({ name: `${DOCS}/a/b`, fields: {} }),
  });
  assert.equal(typeof facade.collection, 'function');
  const snapshot = await facade.collection('a').doc('b').get();
  assert.equal(snapshot.exists, true);
}

console.log('firestore-rest.test.mjs: all checks passed');
