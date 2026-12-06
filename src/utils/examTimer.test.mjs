// src/utils/examTimer.test.mjs
// Deterministic tests for the wall-clock exam timer helpers used by mock tests and quizzes.
import assert from 'node:assert/strict';
import {elapsedSeconds, examDeadline, formatDuration, remainingSeconds} from './examTimer.js';

const start = Date.UTC(2026, 11, 6, 9, 0, 0);
const ninetyMinutes = 90 * 60;

assert.equal(examDeadline(start, ninetyMinutes), start + ninetyMinutes * 1000);
assert.equal(examDeadline('abc', ninetyMinutes), null);
assert.equal(examDeadline(start, 0), null);

assert.equal(remainingSeconds(examDeadline(start, ninetyMinutes), start), ninetyMinutes);
assert.equal(remainingSeconds(start + ninetyMinutes * 1000, start + 60 * 1000), ninetyMinutes - 60);
assert.equal(remainingSeconds(start + ninetyMinutes * 1000, start + 6000 * 1000), 0);
assert.equal(remainingSeconds(null, start), null);

// A resumed attempt keeps its original deadline: 10 minutes already spent.
assert.equal(remainingSeconds(examDeadline(start, ninetyMinutes), start + 10 * 60 * 1000), ninetyMinutes - 600);

assert.equal(elapsedSeconds(ninetyMinutes, ninetyMinutes - 600), 600);
assert.equal(elapsedSeconds(ninetyMinutes, 0), ninetyMinutes);
assert.equal(elapsedSeconds(ninetyMinutes, ninetyMinutes + 600), 0);

assert.equal(formatDuration(ninetyMinutes), '1:30:00');
assert.equal(formatDuration(59), '00:59');
assert.equal(formatDuration(0), '00:00');
assert.equal(formatDuration(undefined), '00:00');

console.log('Exam timer tests passed');
