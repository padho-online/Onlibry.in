import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { guestSamples } from './guest-samples.js';

test('guest samples persist per browser and claim each category atomically', async () => {
  const sql = new DatabaseSync(':memory:');
  try {
    sql.exec(readFileSync(new URL('../subscriptionx/migrations/0031_guest_samples.sql', import.meta.url), 'utf8'));
    const db = { prepare(query) {
      const statement = sql.prepare(query);
      return { bind: (...args) => ({ first: async () => statement.get(...args), run: async () => statement.run(...args) }) };
    } };
    const first = guestSamples(db, '');
    assert.equal(await first.claim('book', 'book-a'), true);
    assert.match(first.cookie, /Secure; HttpOnly; SameSite=Lax/);
    const cookie = first.cookie.split(';')[0];
    const opener = guestSamples(db, cookie);
    const secondTab = guestSamples(db, cookie);
    assert.equal(await opener.claim('book', 'book-a'), true);
    assert.equal(await secondTab.claim('book', 'book-b'), false);
    assert.deepEqual(await Promise.all([opener.claim('pdf', 'pdf-a'), secondTab.claim('pdf', 'pdf-b')]), [true, false]);
    assert.equal(await guestSamples(db, '').claim('book', 'book-b'), true);
  } finally {
    sql.close();
  }
});
