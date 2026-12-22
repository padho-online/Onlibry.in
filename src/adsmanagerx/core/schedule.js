const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const formatters = new Map();

function formatterFor(timezone) {
  const zone = timezone || 'UTC';
  if (!formatters.has(zone)) {
    formatters.set(zone, new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }));
  }
  return formatters.get(zone);
}

export function zonedClockParts(now, timezone = 'UTC') {
  let formatter;
  try {
    formatter = formatterFor(timezone);
  } catch {
    formatter = formatterFor('UTC');
  }
  const parts = Object.fromEntries(formatter.formatToParts(new Date(now)).map(part => [part.type, part.value]));
  const weekday = WEEKDAYS.indexOf(String(parts.weekday || '').toLowerCase());
  const hour = Number(parts.hour);
  const minute = Number(parts.minute);
  return {
    day: weekday >= 0 ? weekday : new Date(now).getUTCDay(),
    hour: Number.isFinite(hour) ? hour : new Date(now).getUTCHours(),
    minute: Number.isFinite(minute) ? minute : new Date(now).getUTCMinutes()
  };
}

/**
 * A schedule restricts when an ad may serve. Empty fields are unrestricted.
 * `startAt`/`endAt` are inclusive bounds, `days` uses 0=Sunday..6=Saturday in
 * the schedule's timezone, and `startHour`/`endHour` are local hours allowing
 * overnight ranges (e.g. 22 -> 6).
 */
export function scheduleAllows(schedule, now = Date.now()) {
  if (!schedule || typeof schedule !== 'object') return true;
  const time = typeof now === 'number' ? now : Date.parse(now);
  if (!Number.isFinite(time)) return false;
  if (schedule.startAt) {
    const start = Date.parse(schedule.startAt);
    if (Number.isFinite(start) && time < start) return false;
    if (!Number.isFinite(start)) return false;
  }
  if (schedule.endAt) {
    const end = Date.parse(schedule.endAt);
    if (Number.isFinite(end) && time > end) return false;
    if (!Number.isFinite(end)) return false;
  }
  const days = Array.isArray(schedule.days) ? schedule.days : [];
  const startHour = Number.isInteger(schedule.startHour) ? schedule.startHour : null;
  const endHour = Number.isInteger(schedule.endHour) ? schedule.endHour : null;
  if (!days.length && startHour === null && endHour === null) return true;
  const parts = zonedClockParts(time, schedule.timezone || 'UTC');
  if (days.length && !days.includes(parts.day)) return false;
  if (startHour !== null || endHour !== null) {
    if (startHour !== null && endHour !== null) {
      if (startHour === endHour) return parts.hour === startHour;
      if (startHour < endHour) {
        if (parts.hour < startHour || parts.hour >= endHour) return false;
      } else if (parts.hour < startHour && parts.hour >= endHour) {
        return false;
      }
    } else if (startHour !== null && parts.hour < startHour) {
      return false;
    } else if (endHour !== null && parts.hour >= endHour) {
      return false;
    }
  }
  return true;
}
