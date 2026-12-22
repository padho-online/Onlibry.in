export const DEVICES = [
  ['mobile', 'Mobile'],
  ['tablet', 'Tablet'],
  ['laptop', 'Laptop'],
  ['desktop', 'Desktop']
];

export const PREVIEW_PRESETS = [
  { id: 'mobile', label: 'Mobile portrait', width: 390, height: 844 },
  { id: 'tablet_portrait', label: 'Tablet portrait', width: 768, height: 1024 },
  { id: 'tablet_landscape', label: 'Tablet landscape', width: 1024, height: 768 },
  { id: 'laptop', label: 'Laptop', width: 1280, height: 800 },
  { id: 'desktop', label: 'Desktop', width: 1440, height: 900 },
  { id: 'desktop_wide', label: 'Desktop wide', width: 1920, height: 1080 }
];

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const inputCls = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900 focus:border-green-600 focus:outline-none disabled:bg-gray-50';
export const btnCls = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50';

export function emptySchedule() {
  return { startAt: null, endAt: null, days: [], startHour: null, endHour: null, timezone: 'UTC' };
}
export function emptyFrequency() {
  return { maxPerPage: 0, minIntervalSeconds: 0, cooldownMinutes: 0 };
}
export function emptyDevices() {
  return { mobile: true, tablet: true, laptop: true, desktop: true };
}
export function emptyDimensions() {
  return { width: 0, height: 0 };
}
