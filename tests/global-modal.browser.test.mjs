import assert from 'node:assert/strict';
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';

const server = await createServer({
  configFile: './vite.config.js',
  server: { host: '127.0.0.1', port: 5189, strictPort: true },
  appType: 'mpa'
});
let browser;
try {
  await server.listen();
  browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-gpu'], defaultViewport: null,
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage();
  page.on('pageerror', error => { throw error; });
  await page.goto('http://127.0.0.1:5189/tests/global-modal.fixture.html');
  await page.click('#trigger');
  await page.waitForSelector('dialog.global-modal[open]');

  for (const viewport of [{ width: 1920, height: 1080 }, { width: 1366, height: 768 }, { width: 1280, height: 720 },
    { width: 768, height: 1024 }, { width: 390, height: 844 }, { width: 1366, height: 768 }, { width: 1366, height: 768 }]) {
    await page.setViewport(viewport);
    const layout = await page.$eval('dialog.global-modal', dialog => {
      const rect = dialog.getBoundingClientRect();
      const header = dialog.querySelector('.global-modal__header').getBoundingClientRect();
      const body = dialog.querySelector('.global-modal__body');
      const footer = dialog.querySelector('.global-modal__footer').getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, height: rect.height, innerHeight, headerTop: header.top, footerBottom: footer.bottom,
        bodyScrolls: body.scrollHeight > body.clientHeight, parentIsBody: dialog.parentElement === document.body };
    });
    assert.equal(layout.parentIsBody, true, 'dialog portals to document.body');
    assert.ok(layout.top >= 0 && layout.bottom <= viewport.height, `dialog fits viewport ${viewport.width}x${viewport.height}`);
    assert.ok(layout.headerTop >= layout.top && layout.footerBottom <= layout.bottom, 'header and footer remain visible');
    assert.ok(layout.bodyScrolls, 'long content scrolls independently');
    await page.$eval('.global-modal__body', body => { body.scrollTop = body.scrollHeight; });
    const scrolled = await page.$eval('dialog.global-modal', dialog => ({ top: dialog.getBoundingClientRect().top, header: dialog.querySelector('.global-modal__header').getBoundingClientRect().top }));
    assert.ok(scrolled.top >= 0 && scrolled.header >= scrolled.top, 'scrolling keeps dialog title in view');
    await page.$eval('.global-modal__body', body => { body.scrollTop = 0; });
  }

  await page.click('#nested-trigger');
  assert.equal(await page.$$eval('dialog.global-modal[open]', dialogs => dialogs.length), 2, 'nested dialog is supported');
  await page.keyboard.press('Escape');
  assert.equal(await page.$$eval('dialog.global-modal[open]', dialogs => dialogs.length), 1, 'Escape closes the top dialog only');
  await page.mouse.move(4, 4);
  await page.mouse.move(12, 12);
  assert.equal(await page.$eval('dialog.global-modal', dialog => dialog.open), true, 'moving across backdrop does not dismiss or remount');
  await page.keyboard.press('Escape');
  assert.equal(await page.$eval('#trigger', button => document.activeElement === button), true, 'focus returns to opener');

  await page.click('#trigger');
  await page.waitForSelector('dialog.global-modal[open]');
  await page.mouse.click(4, 4);
  assert.equal(await page.$$('dialog.global-modal[open]').then(dialogs => dialogs.length), 0, 'backdrop click dismisses when enabled');
  console.log('GlobalModal browser regressions passed (5 viewport sizes, independent scroll, nested dialog, backdrop, Escape, focus restore).');
} finally {
  await browser?.close();
  await server.close();
}
