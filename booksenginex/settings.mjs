import { bookTypes, newBookContent, presentationChoices } from './content.mjs';
import { pdfTemplates } from './pdf-templates.mjs';

export const newBookSettings = {
  theme: 'system', font: 'standard', width: 'standard', spacing: 'standard', paper: 'A4', pdfTemplate: 'textbook',
  allowAds: true, publicPreview: true, syncDelayMs: 650,
};
export const moduleDefaults = {
  ...newBookSettings, templateId: '', readingAccess: 'free', includePdf: false, freeOffline: false,
  mediaUploadKiB: 2048, pdfAttempts: 3, versionRetention: 0,
};
export const moduleChoices = {
  ...presentationChoices, templateId: ['', ...bookTypes], readingAccess: ['free','restricted'],
  pdfTemplate: Object.keys(pdfTemplates),
};
export const moduleRanges = { mediaUploadKiB: [64, 2048], pdfAttempts: [1, 5], syncDelayMs: [500, 10000], versionRetention: [0, 200] };

export function validateModuleSettings(values) {
  if (!values || typeof values !== 'object' || Array.isArray(values) ||
    Object.keys(values).some(key => !Object.hasOwn(moduleDefaults, key))) throw new TypeError('Invalid Books settings');
  const settings = { ...moduleDefaults, ...values };
  for (const [field, value] of Object.entries(settings)) {
    const choices = moduleChoices[field];
    const range = moduleRanges[field];
    if (choices ? !choices.includes(value) : range ? !Number.isInteger(value) || value < range[0] || value > range[1] :
      typeof value !== 'boolean') throw new TypeError('Invalid Books setting: ' + field);
  }
  if (settings.readingAccess === 'restricted' && settings.freeOffline) {
    throw new TypeError('Free offline copies require free default reading');
  }
  return settings;
}

export async function loadModuleSettings(query) {
  const record = await query('SELECT values_json,revision FROM books_module_settings WHERE id=1').first();
  return { revision: record?.revision ?? 0, settings: record ? validateModuleSettings(JSON.parse(record.values_json)) : moduleDefaults };
}

export function applyNewBookSettings(content = newBookContent(), settings) {
  const overrides = Object.fromEntries(Object.entries(newBookSettings).flatMap(([field, fallback]) =>
    settings[field] === fallback ? [] : [[field, settings[field]]]));
  return Object.keys(overrides).length
    ? { ...content, settings: { ...overrides, ...content.settings } }
    : content;
}
