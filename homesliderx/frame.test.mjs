import assert from 'node:assert/strict';
import test from 'node:test';
import { DEVICES, adaptLayout, bannerDeviceAt, blankBanner, deviceAt, emptyLayout, newElement, validateSettings } from '../src/homesliderx/model.js';
import {
  DEFAULT_RATIO, RATIO_PRESETS, deviceVisible, frameFor, frameRatio, frameSize, navVisibility, matchFrameRatio, sliderStyle
} from '../src/homesliderx/frame.js';
import { builtInTemplates } from '../src/homesliderx/templates.js';

const decorative = new Set(['shape', 'pattern', 'divider', 'container']);

test('widescreen rendering ignores an empty custom canvas but honors custom artwork', () => {
  const banner = blankBanner();
  const custom = emptyLayout('custom');
  banner.layouts.custom = custom;
  assert.equal(bannerDeviceAt(banner, 1906), 'desktop');
  custom.elements.push(newElement('heading', { hidden: true }), newElement('heading', { opacity: 0 }));
  assert.equal(bannerDeviceAt(banner, 1906), 'desktop');
  custom.elements.push(newElement('heading'));
  assert.equal(bannerDeviceAt(banner, 1599), 'desktop');
  assert.equal(bannerDeviceAt(banner, 1600), 'custom');
  custom.elements = [];
  custom.backgrounds[0].fill = '#efd6ae';
  assert.equal(bannerDeviceAt(banner, 1906), 'custom');
});

test('desktop, laptop and tablet share the 2.69:1 frame ratio and derive height from container width', () => {
  const settings = validateSettings({});
  assert.equal(settings.ratioPreset, '2.69:1');
  assert.ok(Math.abs(DEFAULT_RATIO - 2.69) < 1e-9);
  for (const device of ['desktop', 'laptop', 'tablet']) {
    assert.ok(Math.abs(frameRatio(settings, device) - 2.69) < 1e-9, device + ' default ratio');
    const [width, height] = DEVICES[device];
    assert.ok(Math.abs(width / height - 2.69) < 0.02, device + ' artboard ratio');
  }
  assert.ok(Math.abs(DEVICES.mobile[0] / DEVICES.mobile[1] - 390 / 192) < 0.01);
  const narrow = frameSize(742, 2.69);
  const wide = frameSize(1484, 2.69);
  assert.ok(Math.abs(narrow.height - 742 / 2.69) < 0.01);
  assert.equal(wide.height, narrow.height * 2);
  assert.equal(frameSize(1000, 2.69, 0, 300).height, 300);
  assert.equal(frameSize(400, 2.69, 240, 0).height, 240);
  assert.equal(deviceAt(1920), 'desktop');
  assert.equal(deviceAt(1366), 'desktop');
  assert.equal(deviceAt(1100), 'laptop');
  assert.equal(deviceAt(768), 'tablet');
  assert.equal(deviceAt(390), 'mobile');
});

test('ratio presets, custom ratios and per-device overrides are validated', () => {
  assert.deepEqual(Object.keys(RATIO_PRESETS), ['16:9', '21:9', '3:1', '2.69:1', '4:1']);
  assert.ok(Math.abs(frameRatio(validateSettings({ ratioPreset: '16:9' })) - 16 / 9) < 1e-9);
  assert.equal(frameRatio(validateSettings({ ratioPreset: '3:1' })), 3);
  assert.equal(frameRatio(validateSettings({ ratioPreset: 'custom', ratioCustom: 2.5 })), 2.5);
  const split = validateSettings({ ratioPreset: '2.69:1', linkRatios: false, ratioDesktop: 4, ratioLaptop: 3, ratioTablet: 2 });
  assert.equal(frameRatio(split, 'desktop'), 4);
  assert.equal(frameRatio(split, 'laptop'), 3);
  assert.equal(frameRatio(split, 'tablet'), 2);
  assert.equal(frameRatio(split, 'mobile'), 2.69);
  assert.equal(frameFor(split, 'tablet').ratio, 2);
  assert.deepEqual(frameFor(split, 'tablet'), { ratio: 2, minHeight: 0, maxHeight: 0 });
  assert.deepEqual(frameFor(validateSettings({ heightMode: 'fixed', fixedHeight: 360 })), { fixed: true, height: 360, ratio: 0, minHeight: 0, maxHeight: 360 });
  assert.equal(frameFor(validateSettings({ heightMode: 'auto' })), null);
  assert.throws(() => validateSettings({ ratioCustom: 0.5 }), /ratioCustom/);
  assert.throws(() => validateSettings({ ratioCustom: 7 }), /ratioCustom/);
  assert.throws(() => validateSettings({ ratioDesktop: 0 }), /ratioDesktop/);
  assert.throws(() => validateSettings({ desktop: 1.5 }), /whole number/);
  assert.throws(() => validateSettings({ minHeight: 40 }), /at least 80/);
  assert.throws(() => validateSettings({ minHeight: 400, maxHeight: 300 }), /maximum must be at least the minimum/);
  assert.throws(() => validateSettings({ containerWidth: 100 }), /containerWidth/);
  assert.throws(() => validateSettings({ unknownField: true }), /unknown field/);
});

test('frame, navigation visibility and container styling respond to settings', () => {
  const settings = validateSettings({
    layoutMode: 'contained', containerWidth: 1100, background: '#ffffff', align: 'left',
    shadow: 'soft', imageFit: 'contain', navOpacity: 0.8, dotActiveColor: '#10b981', dotInactiveColor: '#64748b',
    navArrowsTablet: false, showLaptop: false
  });
  const style = sliderStyle(settings, { device: 'desktop', columns: 2 });
  assert.equal(style.maxWidth, 1100);
  assert.equal(style.marginInline, '0 auto');
  assert.equal(style.background, '#ffffff');
  assert.equal(style['--hs-shadow'], '0 12px 30px #0f241c24');
  assert.equal(style['--hs-image-fit'], 'contain');
  assert.equal(style['--hs-nav-opacity'], 0.8);
  assert.equal(style['--hs-dot-inactive'], '#64748b');
  assert.match(style['--hs-stage-min'], /100cqw - 12px/);
  assert.match(style['--hs-stage-min'], /2\.69/);
  const fixed = sliderStyle(validateSettings({ heightMode: 'fixed', fixedHeight: 420 }), { device: 'tablet' });
  assert.equal(fixed['--hs-stage-min'], '420px');
  assert.equal(fixed['--hs-fixed-height'], '420px');
  const auto = sliderStyle(validateSettings({ heightMode: 'auto' }), { device: 'desktop' });
  assert.equal(auto['--hs-stage-min'], undefined);
  assert.equal(deviceVisible(settings, 'desktop'), true);
  assert.equal(deviceVisible(settings, 'laptop'), false);
  assert.equal(deviceVisible(settings, 'custom'), true);
  assert.equal(deviceVisible(validateSettings({ showTablet: false }), 'tablet'), false);
  assert.deepEqual(navVisibility(settings, 'tablet'), { arrows: false, dots: true });
  assert.deepEqual(navVisibility(settings, 'laptop'), { arrows: true, dots: true });
  assert.deepEqual(navVisibility(validateSettings({ navDotsMobile: false }), 'mobile'), { arrows: true, dots: false });
});

test('proportional adaptation and frame fitting keep layouts inside the shared ratio', () => {
  const desktop = emptyLayout('desktop');
  desktop.elements.push({ id: 'a', type: 'heading', x: 70, y: 100, w: 700, h: 110, fontSize: 60 });
  const tablet = adaptLayout(desktop, 'tablet');
  assert.equal(tablet.width, 768);
  assert.equal(tablet.height, 286);
  assert.ok(Math.abs(tablet.elements[0].y / tablet.height - 100 / 535) < 0.01);
  assert.ok(tablet.elements[0].y < tablet.height);
  const tall = { ...tablet, width: 768, height: 360, padding: 15,
    elements: [newElement('heading', { x: 20, y: 200, w: 700, h: 120, fontSize: 30 })] };
  const fitted = matchFrameRatio(tall, 4);
  assert.equal(fitted.height, 192);
  assert.equal(fitted.elements[0].x, tall.elements[0].x);
  assert.equal(fitted.elements[0].w, tall.elements[0].w);
  assert.equal(fitted.elements[0].fontSize, 16);
  assert.ok(Math.abs((fitted.elements[0].y + fitted.padding) / fitted.height - 215 / 360) < .001);
  assert.ok(Math.abs(fitted.elements[0].h / fitted.height - 120 / 360) < .001);
  assert.equal(matchFrameRatio(fitted, 4), fitted);
  assert.equal(matchFrameRatio({ ...tall, width: 240 }, 6).height, 100);
});

test('built-in layouts keep content inside frame bounds without overlaps on every device', () => {
  for (const template of builtInTemplates()) {
    for (const device of ['desktop', 'laptop', 'tablet']) {
      const layout = template.content.layouts[device];
      assert.ok(Math.abs(layout.width / layout.height - 2.69) < 0.02, template.name + ' ' + device + ' ratio');
      const content = layout.elements.filter(element => !decorative.has(element.type) && !element.hidden);
      for (const element of content) {
        assert.ok(element.x >= 0 && element.y >= 0, template.name + ' ' + device + ' negative placement');
        assert.ok(element.x + element.w <= layout.width + 1, template.name + ' ' + device + ' horizontal overflow');
        assert.ok(element.y + element.h <= layout.height + 1, template.name + ' ' + device + ' vertical overflow');
      }
      for (const [index, first] of content.entries()) {
        for (const second of content.slice(index + 1)) {
          const overlap = first.x < second.x + second.w - 1 && first.x + first.w > second.x + 1
            && first.y < second.y + second.h - 1 && first.y + first.h > second.y + 1;
          assert.equal(overlap, false, template.name + ' ' + device + ' overlap: ' + first.name + ' / ' + second.name);
        }
      }
    }
  }
});
