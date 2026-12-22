import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture, sizedBanner } from './fixture.mjs';
import { MAX_BYTES, blankBanner, deviceAt, emptyLayout, isEligible, layoutAt, legacyToBanner, newElement, safeUrl, validateBanner } from '../src/homesliderx/model.js';
import { saveBannerDraft } from '../src/homesliderx/client.js';
import { checkSourceSize } from '../src/homesliderx/formats.js';
import { MOBILE_PRESETS, optimizeMobileLayout } from '../src/homesliderx/mobile.js';
import { builtInTemplates } from '../src/homesliderx/templates.js';
import { alignElements, cloneElements, orderElements } from '../src/homesliderx/studio-tools.js';

test('schema, legacy defaults, responsive overrides, and templates', () => {
  assert.equal(builtInTemplates().length, 22);
  for (const template of builtInTemplates()) {
    const config = validateBanner(template.content, template.name !== 'Countdown Campaign');
    assert.deepEqual(Object.keys(config.layouts), ['desktop', 'laptop', 'tablet', 'mobile']);
    assert.equal(config.layouts.mobile.height, 192);
    assert.ok(optimizeMobileLayout(config.layouts.desktop), 'Template should reflow without a scaled fallback: ' + template.name);
  }
  const legacy = legacyToBanner({ title: 'Legacy', description: 'Older information', image_url: 'template:blue', button_text: 'See more', link: 'https://example.org' });
  const config = validateBanner(legacy, true);
  assert.equal(config.slide.href, 'https://example.org/');
  assert.equal(config.slide.newTab, true);
  assert.equal(config.layouts.mobile.elements.at(-1).text, 'See more');
  assert.equal(config.layouts.mobile.elements.at(-1).href, config.slide.href);
  assert.notEqual(config.layouts.mobile.elements[0].fontSize, config.layouts.desktop.elements[0].fontSize);
  const inherited = blankBanner();
  inherited.layouts.desktop.elements.push(newElement('paragraph', { y: 300 }), newElement('heading', { x: 600, y: 350 }));
  const mobile = layoutAt(inherited, 'mobile');
  assert.equal(mobile.elements[0].x, mobile.elements[1].x);
  assert.ok(mobile.elements[1].y > mobile.elements[0].y);
  assert.equal(deviceAt(1440), 'desktop');
  assert.equal(deviceAt(1600, 1500), 'custom');
  for (const url of ['javascript:void(0)', 'data:text/html,hi', '//example.com', '/\\example.com', '/%5cexample.com', 'https://user@example.com']) {
    assert.equal(safeUrl(url), '');
  }
  config.layouts.mobile.elements[0].color = 'var(--anything)';
  assert.throws(() => validateBanner(config), /color/);
  const schedule = { ...inherited.schedule, dailyStart: '22:00', dailyEnd: '06:00', audience: 'signed-in' };
  assert.equal(isEligible(schedule, 'subscriber', Date.parse('2027-01-01T20:00:00Z')), true);
  assert.equal(isEligible(schedule, 'subscriber', Date.parse('2027-01-01T09:00:00Z')), false);
  assert.equal(isEligible(schedule, 'guest', Date.parse('2027-01-01T20:00:00Z')), false);
  const items = [newElement('card', { x: 8 }), newElement('card', { x: 40 }), newElement('heading', { x: 86, locked: true })];
  const ids = items.map(item => item.id);
  assert.deepEqual(alignElements(items, ids, 'left').map(item => item.x), [8, 8, 86]);
  assert.equal(orderElements(items, ids, 'front').at(0).id, ids[2]);
  const group = crypto.randomUUID();
  const clones = cloneElements(items.slice(0, 2).map(item => ({ ...item, group })), 2);
  assert.equal(clones[0].group, clones[1].group);
  assert.notEqual(clones[0].group, group);
});

test('draft autosave reconciles a failed response and protects another editor’s changes', async () => {
  const { call } = fixture();
  const initial = (await call('create', { body: { banner: blankBanner('Initial draft') } })).data;
  const { id } = initial;
  const draft = validateBanner(blankBanner('My updated draft'));
  const session = { id, revision: initial.revision, savedDraft: JSON.stringify(initial.banner) };
  const api = async (action, body, params) => {
    const { status, data } = await call(action, { body, ...params });
    if (status >= 400) throw Object.assign(new Error(data.error), { status });
    return data;
  };
  assert.equal((await call('draft', { id, token: null })).status, 401);
  assert.equal((await call('draft', { id: 'missing' })).status, 404);

  const lostResponse = await saveBannerDraft(async (action, body, params) => {
    const data = await api(action, body, params);
    if (action === 'save') throw Object.assign(new Error('HomeSliderX API unavailable'), { status: 502 });
    return data;
  }, session, draft);
  assert.equal(lostResponse.revision, 2);
  assert.deepEqual((await api('draft', undefined, { id })).banner, draft);

  const next = validateBanner({ ...draft, title: 'My next edit' });
  let attempted = false;
  const temporarilyUnavailable = await saveBannerDraft(async (action, body, params) => {
    if (action === 'save' && !attempted) {
      attempted = true;
      throw new TypeError('Connection dropped before saving');
    }
    return api(action, body, params);
  }, { ...session, revision: 2, savedDraft: JSON.stringify(draft) }, next);
  assert.equal(temporarilyUnavailable.revision, 3);
  assert.deepEqual((await api('draft', undefined, { id })).banner, next);

  await api('state', { revision: 3, state: 'inactive' }, { id });
  const afterStateChange = validateBanner({ ...next, title: 'After a state change' });
  const saved = await saveBannerDraft(api, { ...session, revision: 3, savedDraft: JSON.stringify(next) }, afterStateChange);
  assert.equal(saved.revision, 5);
  assert.deepEqual((await api('draft', undefined, { id })).banner, afterStateChange);

  const other = validateBanner({ ...draft, title: 'Saved by another editor' });
  await api('save', { revision: 5, banner: other }, { id });
  await assert.rejects(saveBannerDraft(api, { ...session, revision: 5, savedDraft: JSON.stringify(afterStateChange) },
    validateBanner({ ...draft, title: 'My unsaved edit' })), /edited elsewhere/);
  const persisted = await api('draft', undefined, { id });
  assert.equal(persisted.revision, 6);
  assert.deepEqual(persisted.banner, other);
});

test('800 KiB designs save, publish and schedule at the exact UTF-8 byte limit', async t => {
  const { call, sql } = fixture();
  let now = Date.parse('2030-01-01T12:00:00Z');
  t.mock.method(Date, 'now', () => now);
  const atLimit = sizedBanner(MAX_BYTES);
  const overLimit = sizedBanner(MAX_BYTES + 1);
  const current = blankBanner('Create first, then paste');
  try {
    assert.equal(MAX_BYTES, 819200);
    assert.equal(Buffer.byteLength(JSON.stringify(atLimit)), MAX_BYTES);
    assert.doesNotThrow(() => checkSourceSize(Buffer.byteLength(JSON.stringify(atLimit, null, 2)), 'JSON'));
    assert.throws(() => checkSourceSize(2 * MAX_BYTES + 1, 'JSON'), /1600 KiB/);
    assert.throws(() => validateBanner(overLimit), /800 KiB/);

    const created = await call('create', { body: { banner: current } });
    const { id } = created.data;
    assert.equal(created.status, 201);
    assert.equal((await call('save', { id, body: { banner: overLimit, revision: 1 } })).status, 422);
    assert.equal((await call('save', { id, body: { banner: atLimit, revision: 1 } })).status, 200);
    assert.equal((await call('publish', { id, body: { revision: 2 } })).status, 200);
    assert.equal((await call('library-save', { body: { kind: 'template', name: 'At limit', content: atLimit } })).status, 200);
    assert.equal(Buffer.byteLength(JSON.stringify((await call('library')).data.items[0].content)), MAX_BYTES);

    const start = '2030-01-01T12:00:03.000Z';
    const future = sizedBanner(MAX_BYTES - start.length);
    future.schedule.start = start;
    assert.equal((await call('save', { id, body: { banner: future, revision: 3 } })).status, 200);
    assert.equal((await call('publish', { id, body: { revision: 4 } })).data.scheduled, true);
    const managed = (await call('slides')).data.slides[0];
    assert.equal(managed.status, 'scheduled');
    assert.equal(Buffer.byteLength(JSON.stringify(managed.banner)), MAX_BYTES);
    const before = (await call('public')).data.slides[0];
    assert.equal(before.banner.schedule.start, '');
    now = Date.parse(start);
    const after = (await call('public')).data.slides[0];
    assert.equal(after.banner.schedule.start, start);
    assert.notEqual(after.version, before.version);
    assert.equal(Buffer.byteLength(JSON.stringify(after.banner)), MAX_BYTES);
  } finally { sql.close(); }
});

test('mobile optimization preserves existing content and persists only the approved layout', async () => {
  const design = blankBanner('Existing promotion');
  design.layouts.mobile = { ...emptyLayout('mobile'), width: 420, height: 320, elements: [
    newElement('heading', { text: 'MBA Semester 1', y: 54 }),
    newElement('paragraph', { text: 'Get started with free e-books and study materials.', y: 142 }),
    newElement('image', { alt: 'Onlibry logo', src: '/favicon.png', x: 280, y: 25 }),
    newElement('shape'),
    newElement('button', { text: 'Browse books', href: '/books', y: 240 }),
    newElement('button', { text: 'Take a quiz', href: '/quizzes', newTab: true, y: 248 })
  ] };
  const existing = validateBanner(design, true);
  assert.deepEqual([existing.layouts.mobile.width, existing.layouts.mobile.height], [420, 320]);
  assert.equal(layoutAt(existing, 'mobile').elements.at(-1).y, 248);
  assert.equal(validateBanner({ ...design, layouts: { ...design.layouts, mobile: { backgrounds: [], elements: [] } } }).layouts.mobile.height, 192);
  const converted = optimizeMobileLayout(existing.layouts.mobile, MOBILE_PRESETS.compact);
  assert.equal(converted.height, 160);
  assert.equal(existing.layouts.mobile.height, 320);
  assert.deepEqual(converted.elements.map(item => item.id), existing.layouts.mobile.elements.map(item => item.id));
  assert.ok(converted.elements.find(item => item.type === 'shape').hidden);
  assert.deepEqual(converted.elements.slice(-2).map(({ href, newTab }) => [href, newTab]), [['/books', false], ['/quizzes', true]]);
  assert.equal(converted.elements.at(-2).y, converted.elements.at(-1).y);
  const dense = { ...existing.layouts.mobile, elements: [newElement('paragraph', { text: 'Dense copy. '.repeat(240) })] };
  assert.equal(optimizeMobileLayout(dense), null);
  assert.equal(layoutAt({ ...design, layouts: { desktop: dense } }, 'mobile').height, 192);

  const { call, sql } = fixture();
  try {
    const created = await call('create', { body: { banner: existing } });
    const { id } = created.data;
    assert.equal((await call('publish', { id, body: { revision: 1 } })).status, 200);
    const replacement = { ...existing, slide: { ...existing.slide, mobileHeight: 192 },
      layouts: { ...existing.layouts, mobile: converted } };
    assert.equal((await call('save', { id, body: { revision: 2, banner: replacement } })).status, 200);
    assert.equal((await call('slides')).data.slides[0].banner.slide.mobileHeight, 192);
    const before = (await call('public')).data.slides[0];
    assert.equal(before.id, id);
    assert.equal(before.banner.layouts.mobile.height, 320);
    assert.equal((await call('settings', { body: { revision: 0, settings: { mobileMinHeight: 200, mobileMaxHeight: 160 } } })).status, 422);
    assert.equal((await call('settings', { body: { revision: 0, settings: { mobileHeight: 185, mobileMinHeight: 150, mobileMaxHeight: 200, mobileNavPosition: 'inside' } } })).status, 200);
    assert.equal((await call('publish', { id, body: { revision: 3 } })).status, 200);
    const after = (await call('public')).data;
    assert.equal(after.settings.mobileHeight, 185);
    assert.equal(after.settings.mobileNavPosition, 'inside');
    assert.deepEqual(after.slides[0].banner.layouts.mobile, converted);
    assert.deepEqual(after.slides[0].banner.schedule, existing.schedule);
  } finally {
    sql.close();
  }
});

test('authorization, legacy replacement, draft isolation, scheduling, rollback and analytics', async () => {
  const { call, sql, objects } = fixture();
  const draft = blankBanner('Initial');
  const image = 'a'.repeat(64);
  const imageResult = newElement('image', { asset: image, alt: 'Library illustration' });
  draft.layouts.desktop.elements = [imageResult, newElement('button', { href: '/books' }), newElement('button', { href: '/quizzes' })];
  assert.equal((await call('create', { token: null, body: { banner: draft } })).status, 401);
  assert.equal((await call('slides', { token: 'regular' })).status, 403);
  assert.equal((await call('create', { body: { banner: draft, legacyId: 'bad', position: 0 } })).status, 404);
  const created = await call('create', { body: { banner: draft, legacyId: 'legacy1', position: 2 } });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const { id } = created.data;
  const delivered = () => call('public', { token: null }).then(result => result.data);
  assert.deepEqual((await delivered()).replaced, []);
  assert.equal((await call('publish', { id, body: { revision: 1 } })).status, 409);
  assert.equal((await delivered()).slides.length, 0);
  sql.prepare('INSERT INTO books_media (id,mime,bytes,name,created_by) VALUES (?,?,?,?,?)').run(image, 'image/png', 1, 'Asset', 'fixture');
  objects.set('books/media/' + image, Uint8Array.of(0));
  assert.equal((await call('asset', { id: image })).status, 404);
  const live = await call('publish', { id, body: { revision: 1 } });
  assert.equal(live.status, 200, JSON.stringify(live.data));
  assert.equal((await call('asset', { id: image })).status, 200);
  assert.equal(sql.prepare('UPDATE books_media SET retired=1 WHERE id=?').run(image).changes, 0);
  const form = { ...draft, title: 'Scheduled', schedule: { ...draft.schedule, start: new Date(Date.now() + 60_000).toISOString() } };
  assert.equal((await call('save', { id, body: { revision: 1, banner: form } })).status, 409);
  const concurrent = await Promise.all([call('save', { id, body: { revision: 2, banner: form } }), call('save', { id, body: { revision: 2, banner: form } })]);
  assert.deepEqual(concurrent.map(row => row.status).sort(), [200, 409]);
  assert.equal((await delivered()).slides[0].banner.title, 'Initial');
  const scheduled = await call('publish', { id, body: { revision: 3 } });
  assert.equal(scheduled.data.scheduled, true);
  assert.equal((await delivered()).slides[0].banner.title, 'Initial');
  assert.deepEqual((await delivered()).replaced, ['legacy1']);
  const events = [
    { slide: id, version: live.data.version, device: 'mobile', link: '', impressions: 2, sessions: 1, clicks: 0 },
    { slide: id, version: live.data.version, device: 'mobile', link: draft.layouts.desktop.elements[1].id, impressions: 0, sessions: 0, clicks: 1 }
  ];
  assert.equal((await call('track', { token: null, body: { id: 'batch1', events } })).status, 204);
  assert.equal((await call('track', { token: null, body: { id: 'batch1', events } })).status, 204);
  const analytics = (await call('analytics')).data.rows;
  assert.equal(analytics.reduce((sum, row) => sum + row.impressions, 0), 2);
  assert.equal(analytics.reduce((sum, row) => sum + row.clicks, 0), 1);
  assert.equal((await call('delete', { id, body: { revision: 4 } })).status, 409);
  const restored = await call('restore', { id, body: { revision: 4, version: live.data.version } });
  assert.equal(restored.data.banner.title, 'Initial');
  const personal = { ...restored.data.banner, schedule: { ...draft.schedule, audience: 'signed-in' } };
  assert.equal((await call('save', { id, body: { revision: 5, banner: personal } })).status, 200);
  assert.equal((await call('publish', { id, body: { revision: 6 } })).status, 200);
  assert.equal((await delivered()).slides.length, 0);
  assert.equal((await call('audience', { token: 'visitor' })).data.slides.length, 1);
  assert.equal((await call('rollback', { id, body: { revision: 7, version: live.data.version } })).status, 200);
  assert.equal((await delivered()).slides[0].banner.schedule.audience, 'all');
  assert.equal((await call('settings', { body: { revision: 0, settings: { desktop: 2 } } })).status, 200);
  assert.equal((await delivered()).settings.desktop, 2);
  assert.equal((await call('library-save', { body: { name: 'Private template', kind: 'template', content: draft } })).status, 200);
  assert.equal((await call('library')).data.items.length, 1);
  assert.equal((await call('analytics-reset', { body: { confirm: 'reset' } })).status, 200);
  assert.deepEqual((await call('analytics')).data.rows, []);
  sql.close();
});
