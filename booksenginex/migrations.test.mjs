import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

const migrations = new URL('../subscriptionx/migrations/', import.meta.url);
const files = readdirSync(migrations).filter(name => /^\d{4}_.+\.sql$/.test(name)).sort();

test('Books migrations preserve existing SubscriptionX records and published Books snapshots', () => {
  const database = new DatabaseSync(':memory:');
  function apply(from, through) {
    for (const name of files.slice(from - 1, through)) {
      database.exec(readFileSync(new URL(name, migrations), 'utf8'));
    }
  }
  try {
    apply(1, 15);
    database.exec(`
      INSERT INTO sub_benefits (id,name,benefit_type,created_at,updated_at)
        VALUES ('original-benefit','Original download benefit','download',10,10);
      INSERT INTO sub_customer_profiles (user_id,name,updated_at) VALUES ('customer','Test user',10);
      INSERT INTO sub_plans (id,name,category,plan_type,original_price,selling_price,validity_duration,validity_unit,created_at,updated_at)
        VALUES ('plan','Test plan','test','test',10,10,1,'days',10,10);
      INSERT INTO sub_packages (id,name,original_price,selling_price,validity_duration,validity_unit,created_at,updated_at)
        VALUES ('pack','Test package',10,10,1,'days',10,10);
      INSERT INTO sub_orders (id,user_id,item_type,item_id,amount,status,snapshot,created_at,updated_at)
        VALUES ('order','customer','plan','plan',10,'paid','{}',10,10);
      INSERT INTO sub_payments (id,order_id,razorpay_payment_id,amount,status,created_at)
        VALUES ('payment','order','fixture-payment',10,'captured',10);
      INSERT INTO sub_subscriptions (id,user_id,plan_id,status,starts_at,order_id,created_at,updated_at)
        VALUES ('subscription','customer','plan','active',10,'order',10,10);
      INSERT INTO sub_entitlement_rules (id,user_id,source_type,source_id,starts_at,created_at,updated_at)
        VALUES ('rule','customer','package','pack',10,10,10);
      INSERT INTO sub_entitlements (id,user_id,source_type,source_id,resource_type,resource_id,starts_at,created_at,updated_at)
        VALUES ('file','customer','subscription','subscription','file','fixture-file',10,10,10),
               ('mock','customer','subscription','subscription','mock','fixture-mock',10,10,10),
               ('quiz','customer','subscription','subscription','quiz','fixture-quiz',10,10,10);
    `);
    const legacy = ['sub_customer_profiles','sub_plans','sub_packages','sub_orders','sub_payments',
      'sub_subscriptions','sub_entitlements','sub_entitlement_rules','sub_benefits'];
    const snapshot = () => Object.fromEntries(legacy.map(table => [table, database.prepare(`SELECT * FROM ${table}`).all().map(row => {
      const { book_permissions: bookPermissions = null, ...prior } = row;
      assert.equal(bookPermissions, null);
      return prior;
    })]));
    const before = snapshot();
    apply(16, 22);
    database.exec(`
      INSERT INTO books_catalog (id,slug,title,status,published_version,draft,updated_by)
        VALUES ('book','fixture-book','Draft title','published',1,'{}','admin');
      INSERT INTO books_versions (book_id,version,title,description,category,content,published_by)
        VALUES ('book',1,'Published title','Description','Science','{}','admin');
    `);
    apply(23, 24);
    assert.deepEqual(snapshot(), before);
    assert.equal(database.prepare("SELECT title FROM books_discovery WHERE slug='fixture-book'").get().title, 'Published title');
    assert.equal(database.prepare("SELECT metadata FROM books_versions WHERE book_id='book'").get().metadata, '{}');
    assert.throws(() => database.exec("UPDATE books_catalog SET metadata='[]' WHERE id='book'"), /CHECK constraint/);
    database.exec(`UPDATE books_versions SET metadata='{"author":"A. Example","subject":"Physics","tags":["motion","vectors"]}' WHERE book_id='book'`);
    apply(25, 28);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM books_discovery_facets WHERE book_id='book'").get().n, 3);
    apply(29, 30);
    const author = "json_extract(metadata,'$.author') COLLATE NOCASE";
    assert.equal(database.prepare(`SELECT book_id FROM books_versions WHERE ${author}>=? AND ${author}<?`).get('A.', 'A.\uffff').book_id, 'book');
    assert.match(database.prepare(`EXPLAIN QUERY PLAN SELECT book_id FROM books_versions WHERE ${author}>=? AND ${author}<?`)
      .get('A.', 'A.\uffff').detail, /books_versions_author/);
    assert.deepEqual(snapshot(), before);
    const plan = database.prepare("EXPLAIN QUERY PLAN SELECT book_id FROM books_discovery_facets WHERE field='tag' AND value='motion'").all();
    assert.match(plan[0].detail, /USING PRIMARY KEY/);
    database.exec("UPDATE books_catalog SET status='unpublished' WHERE id='book'");
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM books_discovery_facets WHERE book_id='book'").get().n, 0);
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    database.close();
  }
});
