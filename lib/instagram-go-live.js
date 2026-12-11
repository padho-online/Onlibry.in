// Read-only audit and reversible backlog hold for the InstaPublishX cutover.
//
// The scheduler tick takes the oldest queue document with `nextAt <= now` and
// starts publishing it, one document per invocation. That makes the moment
// `ONLIBRY_DEPLOYMENT_ENV` flips to `production` the highest-risk second of the
// migration: any backlog parked in `instagramSchedule` would start draining
// immediately. These helpers inspect both environments with bounded queries and
// can park the production backlog by moving `nextAt` to the scheduler's own END
// sentinel — the same value drafts and cancelled jobs already use — without
// deleting anything, so it can be released deliberately later.
import {firestore} from './firebase-admin.js';
import {deploymentEnvironment} from './deployment-environment.js';

const END = 8640000000000000;
const SCAN_LIMIT = 500;
const DUE_LIST_LIMIT = 10;
const GO_LIVE_DOC = 'go-live-settings';

const collections = {
  preview: { detect: 'instagramDetectPreview', schedule: 'instagramSchedulePreview' },
  production: { detect: 'instagramDetect', schedule: 'instagramSchedule' },
};

function target(name) {
  const value = String(name || '').toLowerCase();
  if (value !== 'preview' && value !== 'production') throw Error('environment must be preview or production');
  return { name: value, ...collections[value] };
}

function tally(rows, field) {
  const counts = {};
  for (const row of rows) {
    const key = String(row[field] || 'unknown');
    counts[key] = (counts[key] || 0) + 1;
  }
  return counts;
}

async function scanQueue(schedule) {
  const snapshot = await firestore.collection(schedule)
    .select('status', 'nextAt', 'sourceKey', 'createdAt')
    .limit(SCAN_LIMIT)
    .get();
  const rows = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  const now = Date.now();
  const due = rows
    .filter(row => Number(row.nextAt) <= now && ['scheduled', 'processing'].includes(row.status))
    .sort((a, b) => Number(a.nextAt) - Number(b.nextAt));
  return {
    scanned: rows.length,
    truncated: rows.length === SCAN_LIMIT,
    statuses: tally(rows, 'status'),
    dueNow: due.length,
    nextDueAt: due.length ? Number(due[0].nextAt) : null,
    dueSample: due.slice(0, DUE_LIST_LIMIT).map(row => ({
      id: row.id,
      status: row.status,
      nextAt: Number(row.nextAt),
      sourceKey: String(row.sourceKey || '').slice(0, 80),
    })),
  };
}

async function scanDetect(detect, cutoffAt = 0) {
  const snapshot = await firestore.collection(detect)
    .select('status', 'kind', 'renderStatus', 'approvals', 'composeDrafts', 'detectedAt')
    .limit(SCAN_LIMIT)
    .get();
  const rows = snapshot.docs.map(doc => doc.data());
  let approved = 0;
  let pending = 0;
  let readyToQueue = 0;
  let approvedBeforeGoLive = 0;
  let approvedAfterGoLive = 0;
  let oldestDetectedAt = 0;
  let newestDetectedAt = 0;
  for (const row of rows) {
    const detectedAt = Number(row.detectedAt) || 0;
    if (detectedAt && (!oldestDetectedAt || detectedAt < oldestDetectedAt)) oldestDetectedAt = detectedAt;
    if (detectedAt > newestDetectedAt) newestDetectedAt = detectedAt;
    if (row.status !== 'detected' || row.renderStatus !== 'rendered') continue;
    const approvals = row.approvals && typeof row.approvals === 'object' ? Object.values(row.approvals) : [];
    const drafts = Array.isArray(row.composeDrafts) ? row.composeDrafts.length : 0;
    const isApproved = approvals.some(item => item && item.status === 'approved');
    const isPending = approvals.some(item => item && item.status === 'pending');
    if (isApproved) approved += 1;
    if (isPending) pending += 1;
    if (isApproved && drafts > 0) readyToQueue += 1;
    if (isApproved && cutoffAt && detectedAt < cutoffAt) approvedBeforeGoLive += 1;
    if (isApproved && (!cutoffAt || detectedAt >= cutoffAt)) approvedAfterGoLive += 1;
  }
  return {
    scanned: rows.length,
    truncated: rows.length === SCAN_LIMIT,
    statuses: tally(rows, 'status'),
    renderStatuses: tally(rows, 'renderStatus'),
    kinds: tally(rows, 'kind'),
    approvedPosts: approved,
    pendingApprovalPosts: pending,
    transferablePosts: readyToQueue,
    approvedBeforeGoLive,
    approvedAfterGoLive,
    oldestDetectedAt,
    newestDetectedAt,
  };
}

async function scanHistory() {
  const snapshot = await firestore.collection('instagramJobs')
    .select('status')
    .limit(SCAN_LIMIT)
    .get();
  const rows = snapshot.docs.map(doc => doc.data());
  return { scanned: rows.length, truncated: rows.length === SCAN_LIMIT, statuses: tally(rows, 'status') };
}

async function settingsState(detect) {
  const names = ['render-settings', 'compose-settings', 'publish-settings', 'autoapproval-settings'];
  const snapshots = await firestore.getAll(...names.map(name => firestore.collection(detect).doc(name)));
  const state = {};
  names.forEach((name, index) => {
    const snapshot = snapshots[index];
    state[name] = snapshot.exists ? { exists: true, enabled: snapshot.get('enabled') === true, updatedAt: snapshot.get('updatedAt') || null } : { exists: false };
  });
  return state;
}

export async function readGoLiveCutoff() {
  const environment = deploymentEnvironment() === 'production' ? 'production' : 'preview';
  const snapshot = await firestore.collection(collections[environment].detect).doc(GO_LIVE_DOC).get();
  return Number(snapshot.get('cutoffAt')) || 0;
}

// Writes a write-once cutoff before the environment flag is flipped. Auto
// approval and automatic transfer ignore anything detected before it, so the
// pre-existing approved backlog can only be published deliberately, while newly
// detected content keeps following the saved automation settings.
export async function activateEnvironment(body = {}, uid) {
  const { name, detect, schedule } = target(body.environment || 'production');
  const existing = await firestore.collection(detect).doc(GO_LIVE_DOC).get();
  const queue = await scanQueue(schedule);
  if (queue.dueNow > 0 && body.confirmDue !== true) {
    return { environment: name, blocked: 'due-jobs', queue };
  }
  const cutoffAt = Number(existing.get('cutoffAt')) || Number(body.cutoffAt) || Date.now();
  if (Number(existing.get('cutoffAt')) !== cutoffAt) {
    await firestore.collection(detect).doc(GO_LIVE_DOC).set({
      cutoffAt,
      activatedBy: uid || '',
      activatedAt: Date.now(),
    }, { merge: true });
  }
  return { environment: name, cutoffAt, alreadySet: Number(existing.get('cutoffAt')) === cutoffAt, queue };
}

export async function environmentAudit() {
  const environments = {};
  for (const name of ['preview', 'production']) {
    const { detect, schedule } = collections[name];
    const goLive = await firestore.collection(detect).doc(GO_LIVE_DOC).get();
    const cutoffAt = Number(goLive.get('cutoffAt')) || 0;
    environments[name] = {
      queue: await scanQueue(schedule),
      detected: await scanDetect(detect, cutoffAt),
      history: await scanHistory(),
      settings: await settingsState(detect),
      goLive: goLive.exists ? { cutoffAt, activatedBy: goLive.get('activatedBy') || '', activatedAt: Number(goLive.get('activatedAt')) || 0 } : null,
    };
  }
  return {
    currentEnvironment: deploymentEnvironment(),
    checkedAt: Date.now(),
    schedulerEnd: END,
    environments,
  };
}

// Moves due scheduled/processing production jobs to the END sentinel so the
// next scheduler tick cannot start them. Idempotent and bounded: releases
// `limit` jobs per call. `release: true` restores the original due time when it
// is recorded on the job, for a deliberate, per-job release.
export async function holdBacklog(body = {}, uid) {
  const { name, schedule } = target(body.environment);
  const limit = Math.min(Math.max(Number(body.limit) || 50, 1), 100);
  const now = Date.now();

  if (body.release === true) {
    const held = await firestore.collection(schedule)
      .where('heldFor', '==', 'production-activation')
      .limit(limit)
      .get();
    if (held.empty) return { environment: name, released: 0, remaining: 0 };
    // Equality-only filter: a composite index for `heldFor` + `nextAt` is not
    // deployed, so sort the page in memory instead of ordering in the query.
    const ordered = [...held.docs].sort((a, b) => Number(a.get('nextAt')) - Number(b.get('nextAt')));
    const batch = firestore.batch();
    for (const doc of ordered) {
      const restore = Number(doc.get('nextAtBeforeHold'));
      batch.update(doc.ref, {
        nextAt: Number.isSafeInteger(restore) && restore > now ? restore : now + 60000,
        heldFor: null,
        heldAt: null,
        heldBy: null,
      });
    }
    await batch.commit();
    return { environment: name, released: ordered.length, remaining: await dueCount(schedule) };
  }
  const due = await firestore.collection(schedule)
    .where('nextAt', '<=', now)
    .orderBy('nextAt')
    .limit(limit)
    .get();
  const mutable = due.docs.filter(doc => ['scheduled', 'processing'].includes(doc.get('status')));
  if (!mutable.length) return { environment: name, held: 0, remaining: await dueCount(schedule) };

  const batch = firestore.batch();
  for (const doc of mutable) {
    batch.update(doc.ref, {
      nextAt: END,
      heldFor: 'production-activation',
      heldAt: now,
      heldBy: uid || '',
      nextAtBeforeHold: Number(doc.get('nextAt')) || now,
    });
  }
  await batch.commit();
  return { environment: name, held: mutable.length, remaining: await dueCount(schedule) };
}

async function dueCount(schedule) {
  const snapshot = await firestore.collection(schedule)
    .where('nextAt', '<=', Date.now())
    .orderBy('nextAt')
    .limit(100)
    .get();
  return snapshot.docs.filter(doc => ['scheduled', 'processing'].includes(doc.get('status'))).length;
}
