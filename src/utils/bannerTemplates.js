// src/utils/bannerTemplates.js
// Small set of ready-made gradients for the homepage slider. Stored in the
// existing `image_url` column as `template:<key>`, so no database migration is
// needed and admins can still paste a real image URL instead.

export const BANNER_TEMPLATE_PREFIX = 'template:';

export const BANNER_TEMPLATES = [
  { key: 'emerald', label: 'Emerald', gradient: 'bg-gradient-to-br from-emerald-700 via-emerald-600 to-teal-600' },
  { key: 'orange', label: 'Sunset', gradient: 'bg-gradient-to-br from-orange-600 via-amber-500 to-rose-500' },
  { key: 'blue', label: 'Ocean', gradient: 'bg-gradient-to-br from-blue-700 via-indigo-600 to-sky-500' },
  { key: 'purple', label: 'Violet', gradient: 'bg-gradient-to-br from-purple-700 via-violet-600 to-fuchsia-600' },
  { key: 'rose', label: 'Rose', gradient: 'bg-gradient-to-br from-rose-700 via-pink-600 to-orange-500' },
  { key: 'slate', label: 'Midnight', gradient: 'bg-gradient-to-br from-slate-800 via-slate-700 to-slate-900' }
];

export function bannerTemplateValue(key) {
  return `${BANNER_TEMPLATE_PREFIX}${key}`;
}

export function getBannerTemplate(imageUrl) {
  if (!imageUrl || !String(imageUrl).startsWith(BANNER_TEMPLATE_PREFIX)) return null;
  const key = String(imageUrl).slice(BANNER_TEMPLATE_PREFIX.length);
  return BANNER_TEMPLATES.find((template) => template.key === key) || null;
}

// Used when a slide has neither an image nor a template: a strong gradient is
// required so the white slide text stays readable.
export const FALLBACK_BANNER_GRADIENT = 'bg-gradient-to-r from-slate-800 via-emerald-800 to-teal-800';

export default BANNER_TEMPLATES;
