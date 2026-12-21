import { writeFileSync } from 'node:fs';
import {
  BACKGROUND_FIELDS, BANNER_LIMIT_KIB, DEVICES, ELEMENT_FIELDS, MAX_ELEMENTS, SCHEDULE_FIELDS,
  SETTINGS_FIELDS, SLIDE_FIELDS, TYPES, layoutFields, validateBanner
} from '../src/homesliderx/model.js';
import { exportHtml } from '../src/homesliderx/formats.js';
import { builtInTemplates } from '../src/homesliderx/templates.js';

function property(field) {
  const defaultValue = field.base;
  if (field.type === 'number') return { type: 'number', minimum: field.min, maximum: field.max, default: defaultValue };
  if (field.type === 'checkbox') return { type: 'boolean', default: defaultValue };
  if (field.type === 'select') return { type: 'string', enum: field.options, default: defaultValue };
  if (field.type === 'color') return { type: 'string', pattern: '^$|^#[a-fA-F0-9]{6}([a-fA-F0-9]{2})?$', default: defaultValue };
  if (field.type === 'url') return { type: 'string', default: '', description: 'Validated by HomeSliderX. Use a site-relative path or HTTPS URL. Links also allow HTTP and safe fragment links.' };
  return { type: 'string', maxLength: field.max, default: defaultValue,
    ...(field.regex ? { pattern: '^$|' + field.regex.source } : {}) };
}
const props = fields => Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, property(field)]));
const object = (properties, required = []) => ({ type: 'object', properties, additionalProperties: false, ...(required.length ? { required } : {}) });
const ref = name => ({ $ref: '#/$defs/' + name });
const array = (items, maxItems) => ({ type: 'array', items, maxItems });
const text = maxLength => ({ type: 'string', maxLength, default: '' });
const height = { default: 0, oneOf: [{ const: 0 }, { type: 'number', minimum: 80, maximum: 1600 }] };
const flag = { type: 'boolean', default: false };
const id = { type: 'string', pattern: '^[a-zA-Z0-9_-]{1,120}$' };
const devices = [...Object.keys(DEVICES), 'custom'];
const fields = Object.assign({}, ...Object.values(ELEMENT_FIELDS));
const definitions = {
  slide: object({ ...props(SLIDE_FIELDS), mobileHeight: height }),
  schedule: object({ ...props(SCHEDULE_FIELDS), devices: array({ enum: devices }, 5) }),
  background: object(props(BACKGROUND_FIELDS)),
  element: object({ id, type: { enum: TYPES }, ...props(fields), runs: array(ref('run'), 24) }, ['id', 'type']),
  run: object({ text: text(1000), href: property({ type: 'url' }), bold: flag, italic: flag, underline: flag,
    strike: flag, newTab: flag, color: property({ type: 'color', base: '' }) }),
  settings: object({ ...Object.fromEntries(Object.entries(props(SETTINGS_FIELDS)).map(([key, value]) =>
    [key, devices.includes(key) ? { ...value, type: 'integer' } : value])),
  mobileHeight: height, mobileMinHeight: height, mobileMaxHeight: height }),
  ...Object.fromEntries(devices.map(device => [device + 'Layout', object({
    ...props(layoutFields(device)), backgrounds: array(ref('background'), 6), elements: array(ref('element'), MAX_ELEMENTS)
  }, ['backgrounds', 'elements'])]))
};
const schema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'HomeSliderX banner configuration',
  description: 'HomeSliderX also checks the ' + BANNER_LIMIT_KIB + ' KiB normalized byte limit, unique element IDs per layout, link protocols, date windows, timezone, ordered mobile height limits and publishing requirements.',
  ...object({ schemaVersion: { const: 2 }, title: { type: 'string', minLength: 1, maxLength: 120 },
    layouts: object(Object.fromEntries(devices.map(device => [device, ref(device + 'Layout')])), ['desktop']),
    slide: ref('slide'), schedule: ref('schedule'), fallbacks: { type: 'object', maxProperties: 24,
      propertyNames: { pattern: '^[a-zA-Z]+\\.[a-zA-Z]+$' }, additionalProperties: text(120) }
  }, ['schemaVersion', 'title', 'layouts']),
  $defs: definitions
};
const dir = new URL('../docs/manuals/examples/', import.meta.url);
const save = (name, data) => writeFileSync(new URL(name, dir), data + '\n');
save('homesliderx.schema.json', JSON.stringify(schema, null, 2));
for (const semester of [1, 3]) {
  const template = builtInTemplates().find(item => item.name === 'MBA Semester ' + semester + ' Free E-Books');
  const banner = structuredClone(template.content);
  for (const [device, layout] of Object.entries(banner.layouts)) {
    layout.elements.forEach((element, index) => {
      element.id = 'mba-' + semester + '-' + device + '-' + index;
      for (const [key, field] of Object.entries(fields)) {
        if (element[key] === field.base) delete element[key];
      }
    });
    layout.backgrounds.forEach(layer => {
      for (const [key, field] of Object.entries(BACKGROUND_FIELDS)) {
        if (layer[key] === field.base) delete layer[key];
      }
    });
  }
  validateBanner(banner, true);
  const id = 'homesliderx-mba-semester-' + semester;
  save(id + '.json', JSON.stringify(banner, null, 2));
  save(id + '.html', exportHtml(banner));
}
