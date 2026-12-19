import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture } from './fixture.mjs';
import { blankBanner, deviceAt, isEligible, layoutAt, legacyToBanner, newElement, safeUrl, validateBanner } from '../src/homesliderx/model.js';
import { builtInTemplates } from '../src/homesliderx/templates.js';
import { alignElements, cloneElements, orderElements } from '../src/homesliderx/studio-tools.js';

test('schema, legacy defaults, responsive overrides, and templates', () => {
  assert.equal(builtInTemplates().length, 22);
  for (const template of builtInTemplates()) {
    const config = validateBanner(template.content, template.name !== 'Countdown Campaign');
    assert.deepEqual(Object.keys(config.layouts), ['desktop', 'laptop', 'tablet', 'mobile']);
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
