import assert from 'node:assert/strict';
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';

const server = await createServer({
  configFile: './vite.config.js',
  server: { host: '127.0.0.1', port: 5191, strictPort: true },
  appType: 'mpa',
});

let browser;
try {
  await server.listen();
  browser = await puppeteer.launch({
    args: ['--no-sandbox', '--disable-gpu'],
    defaultViewport: null,
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless: true,
  });

  for (const mode of ['exam', 'book']) {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.on('console', msg => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto(`http://127.0.0.1:5191/tests/bulkx.fixture.html?mode=${mode}`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('h1');

    // Check responsive viewports: Desktop, Tablet, Mobile
    for (const vp of [
      { name: 'desktop', width: 1440, height: 900 },
      { name: 'tablet', width: 768, height: 1024 },
      { name: 'mobile', width: 390, height: 844 },
    ]) {
      await page.setViewport({ width: vp.width, height: vp.height });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
      assert.equal(overflow, false, `${mode} ${vp.name} should have no horizontal overflow`);
    }

    // Exercise interactive E2E flow: select all -> preview -> apply -> check tabs
    await page.setViewport({ width: 1440, height: 900 });
    await page.click('button:has-text("Select all matching")').catch(async () => {
      await page.evaluate(() => {
        const btns = [...document.querySelectorAll('button')];
        btns.find(b => b.textContent.includes('Select all matching')).click();
      });
    });

    await page.evaluate(() => {
      const btns = [...document.querySelectorAll('button')];
      btns.find(b => b.textContent.includes('Preview & Validate Selected')).click();
    });
    await page.waitForSelector('table');

    await page.evaluate(() => {
      const btns = [...document.querySelectorAll('button')];
      btns.find(b => b.textContent.includes('Confirm & Apply All Valid')).click();
    });
    await page.waitForFunction(() => document.body.innerText.includes('Sync complete: 2 succeeded, 0 failed.'));

    // Visit History, Taxonomy, Settings, Google Sheets tabs
    for (const tabLabel of ['Google Sheets & CSV/XLSX', 'History & Rollback', 'Taxonomy', 'Settings']) {
      await page.evaluate((label) => {
        const btns = [...document.querySelectorAll('button')];
        btns.find(b => b.textContent.trim() === label).click();
      }, tabLabel);
    }

    assert.equal(errors.length, 0, `${mode} browser errors: ${errors.join('; ')}`);
    await page.close();
  }

  console.log('ExamBulkX & BookBulkX browser E2E tests passed on desktop (1440), tablet (768), and mobile (390)');
} finally {
  if (browser) await browser.close();
  await server.close();
}
