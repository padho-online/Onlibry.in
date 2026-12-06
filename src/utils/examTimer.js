// src/utils/examTimer.js
// Wall-clock exam timer helpers.
//
// The timer is derived from a fixed deadline instead of decrementing state, so it
// stays correct after tab throttling, backgrounding, or a page reload. A resumed
// attempt keeps its original start time and therefore its original deadline.

export function examDeadline(startTime, durationSeconds) {
  const start = Number(startTime);
  const duration = Number(durationSeconds);
  if (!Number.isFinite(start) || !Number.isFinite(duration) || duration <= 0) return null;
  return start + duration * 1000;
}

export function remainingSeconds(deadline, now = Date.now()) {
  if (deadline == null) return null;
  const end = Number(deadline);
  if (!Number.isFinite(end)) return null;
  return Math.max(0, Math.ceil((end - Number(now)) / 1000));
}

/** Seconds actually spent in the attempt, capped to the paper duration. */
export function elapsedSeconds(durationSeconds, remaining) {
  const duration = Number(durationSeconds);
  const left = Number(remaining);
  if (!Number.isFinite(duration) || !Number.isFinite(left)) return 0;
  return Math.max(0, Math.min(duration, Math.round(duration - left)));
}

export function formatDuration(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value < 0) return '00:00';
  const hrs = Math.floor(value / 3600);
  const mins = Math.floor((value % 3600) / 60);
  const secs = Math.floor(value % 60);
  if (hrs > 0) return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
