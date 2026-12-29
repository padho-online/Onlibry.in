// Regression tests for the persisted bounded Current Affairs combined scan
// state and the bounded Firestore patterns used by scheduled reconciliation.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CANDIDATE_KINDS, CANDIDATE_PAGE_SIZE, SCAN_OP_BUDGET, MAX_CANDIDATE_RECORDS,
  addScanIds, matchesBatchScan, newBatchScan, nextScanCursor
} from './currentaffairs-scan-state.js';
import { dayStart, shiftDate } from './currentaffairs-plan.js';

const activation = dayStart('2026-12-01');
const batch = '2026-12-08';
const cutoff = Date.parse('2026-12-08T18:00:00+05:30');
const manualFloor = dayStart(batch);
const floor = activation;
const now = Date.parse('2026-12-08T19:00:00+05:30');

assert.deepEqual(CANDIDATE_KINDS, ['currentaffairs', 'blog']);
assert.equal(CANDIDATE_PAGE_SIZE, 80);
assert.equal(SCAN_OP_BUDGET, 4);
assert.equal(MAX_CANDIDATE_RECORDS, 2000);

// Scheduled scans start with candidate/delta cursors and two-day publish feed.
const scheduled = newBatchScan({ batch, cutoff, floor, activation, now });
assert.equal(scheduled.version, 1);
assert.equal(scheduled.phase, 'candidates');
assert.equal(scheduled.manualId, null);
assert.deepEqual(scheduled.days, [shiftDate(batch, -1), batch]);
assert.deepEqual(scheduled.candidateDone, { currentaffairs: false, blog: false });
assert.deepEqual(scheduled.deltaDone, { currentaffairs: false, blog: false });
assert.deepEqual(scheduled.dayDone, { [shiftDate(batch, -1)]: false, [batch]: false });
assert.deepEqual(scheduled.ids, []);
assert.equal(matchesBatchScan(scheduled, { batch, cutoff, floor, manualId: null, activation }), true);
assert.equal(matchesBatchScan({ ...scheduled, phase: 'unknown' }, { batch, cutoff, floor, manualId: null, activation }), true,
  'matchesBatchScan validates shape and batch identity, not transient phase');
assert.equal(matchesBatchScan(scheduled, { batch, cutoff, floor, manualId: null, activation: activation + 1 }), false);
assert.equal(matchesBatchScan(scheduled, { batch, cutoff, floor: floor + 1, manualId: null, activation }), false);

// Manual scans skip detection scans and read only the requested publish day.
const manual = { id: 'scan-1', day: batch };
const manualScan = newBatchScan({ batch, cutoff, floor: manualFloor, manual, activation, now });
assert.equal(manualScan.phase, 'days');
assert.equal(manualScan.manualId, 'scan-1');
assert.deepEqual(manualScan.days, [batch]);
assert.deepEqual(manualScan.candidateDone, { currentaffairs: true, blog: true });
assert.deepEqual(manualScan.deltaDone, { currentaffairs: true, blog: true });
assert.equal(matchesBatchScan(manualScan, { batch, cutoff, floor: manualFloor, manualId: 'scan-1', activation }), true);
assert.equal(matchesBatchScan(manualScan, { batch, cutoff, floor: manualFloor, manualId: 'scan-2', activation }), false);

// Activation filtering can skip the previous day's feed when it predates the
// combined-mode activation timestamp.
const lateActivation = dayStart(batch);
const filtered = newBatchScan({ batch, cutoff, floor: lateActivation, activation: lateActivation, now });
assert.deepEqual(filtered.days, [batch]);

// A resumed scan keeps its phase, cursors, per-day progress and collected ids.
const resumed = structuredClone(scheduled);
resumed.phase = 'days';
resumed.candidateDone = { currentaffairs: true, blog: true };
resumed.deltaDone = { currentaffairs: true, blog: true };
resumed.dayDone[shiftDate(batch, -1)] = true;
resumed.dayCursors[batch] = { published: '2026-12-08 10:00:00', id: '203' };
resumed.ids.push('record-1');
assert.equal(matchesBatchScan(resumed, { batch, cutoff, floor, manualId: null, activation }), true);

// Id helpers are stable, deduplicating, order-preserving and bounded.
assert.deepEqual(nextScanCursor('detectedAt', 1700000000000, 'abc'), { detectedAt: 1700000000000, id: 'abc' });
assert.deepEqual(nextScanCursor('detectedAt', 'not-a-number', 'abc'), { detectedAt: 0, id: 'abc' });
addScanIds(resumed, ['record-1', 'record-2', '', null, 'record-3']);
assert.deepEqual(resumed.ids, ['record-1', 'record-2', 'record-3']);
assert.throws(() => addScanIds(resumed, ['record-4'], 3), /Too many eligible/);
assert.deepEqual(resumed.ids, ['record-1', 'record-2', 'record-3'], 'failed overflow leaves state unchanged');

// Source-level safeguards: scheduled planning/reconciliation must stay bounded
// and resumable rather than reverting to unrestricted history scans.
const combined = readFileSync(new URL('./currentaffairs-combined.js', import.meta.url), 'utf8');
assert.match(combined, /collectAllBounded/);
assert.match(combined, /BATCH_LOOKUP_MAX_PAGES\s*=\s*\d+/);
assert.match(combined, /RECONCILE_PAGE_SIZE\s*=\s*\d+/);
assert.match(combined, /RECONCILE_MAX_CHANGES\s*=\s*\d+/);
assert.match(combined, /MODE_SWITCH_PAGE_SIZE\s*=\s*\d+/);
assert.match(combined, /modeSwitchReconcile/);
assert.match(combined, /batchScan:null/);
assert.doesNotMatch(combined, /combinedDeletedBatch','==',batch\)\.get\(\)/, 'batch deletion lookup must be bounded');

const guard = readFileSync(new URL('./currentaffairs-guard.js', import.meta.url), 'utf8');
assert.match(guard, /INDIVIDUAL_PAGE_SIZE\s*=\s*\d+/);
assert.match(guard, /INDIVIDUAL_DETECT_PAGE_SIZE\s*=\s*\d+/);
assert.match(guard, /individualReconcile/);
assert.match(guard, /queueComplete/);
assert.match(guard, /detectComplete/);

const dashboard = readFileSync(new URL('./instagram-dashboard.js', import.meta.url), 'utf8');
assert.match(dashboard, /combined-deleted-/);
assert.doesNotMatch(dashboard, /combinedDeletedBatch','==',settings\.plan\.batch/, 'dashboard must not scan deletion markers');

console.log('Current Affairs bounded scan state tests passed');
