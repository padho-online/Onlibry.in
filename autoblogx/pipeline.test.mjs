// AutoBlogX end-to-end pipeline test (local fixtures only).
//
// Drives the real deployed scheduler from recruitfetchx/worker.js against an
// in-memory node:sqlite database. Gemini, the PDF extractor and support pages
// are stubbed on globalThis.fetch; nothing reaches production D1/Firebase.
import assert from 'node:assert/strict';
import {groundedGemini,researchIntervalReady} from './grounded-gemini.js';
import {DatabaseSync} from 'node:sqlite';
import {scheduler} from '../recruitfetchx/worker.js';

const SQL = `
CREATE TABLE recruit_settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE sources(id TEXT PRIMARY KEY, name TEXT, official_domain TEXT, search_query TEXT, category TEXT, enabled INTEGER, last_checked_at TEXT);
CREATE TABLE notices(
  id TEXT PRIMARY KEY, source_id TEXT, title TEXT, authority TEXT, category TEXT,
  official_url TEXT, pdf_url TEXT, published_at TEXT, verification_status TEXT,
  publication_evidence TEXT, fingerprint TEXT, blog_eligible INTEGER, blog_status TEXT,
  blog_id TEXT, raw_json TEXT, discovered_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE blog_queue(
  id INTEGER PRIMARY KEY AUTOINCREMENT, notice_id TEXT UNIQUE, status TEXT,
  attempts INTEGER DEFAULT 0, generated_content TEXT, seo_json TEXT, error_message TEXT);
CREATE TABLE posts(
  id TEXT PRIMARY KEY, title TEXT, slug TEXT UNIQUE, content TEXT, excerpt TEXT,
  meta_title TEXT, meta_description TEXT, og_image TEXT, tags TEXT, author_id TEXT,
  author_name TEXT, status TEXT, created_at TEXT, updated_at TEXT, published_at TEXT);
CREATE TABLE api_usage(
  run_id TEXT, model TEXT, operation TEXT, input_tokens INTEGER DEFAULT 0,
  output_tokens INTEGER DEFAULT 0, search_count INTEGER DEFAULT 0,
  estimated_cost_inr REAL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE sync_logs(
  id INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT, engine TEXT, status TEXT,
  message TEXT, discovered INTEGER, duplicates INTEGER, verified INTEGER,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE recruit_deleted_drafts(post_id TEXT PRIMARY KEY);
CREATE TABLE recruit_protected_posts(post_id TEXT PRIMARY KEY);
CREATE TABLE images(post_id TEXT);
`;

const sql = new DatabaseSync(':memory:');
sql.exec(SQL);
const db = {
  prepare(query) {
    const make = (args) => ({
      first: () => sql.prepare(query).get(...args),
      all: () => ({ results: sql.prepare(query).all(...args) }),
      run: () => ({ meta: sql.prepare(query).run(...args) }),
      bind: (...bound) => make(bound)
    });
    return make([]);
  },
  async batch(statements) {
    sql.exec('BEGIN');
    try {
      const results = statements.map(statement => statement.run());
      sql.exec('COMMIT');
      return results;
    } catch (error) {
      sql.exec('ROLLBACK');
      throw error;
    }
  }
};

const put = sql.prepare("INSERT INTO recruit_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value");
const activation = '2026-12-01T00:00:00.000Z';
for (const [key, value] of Object.entries({
  engine_enabled: 'true', auto_discovery: 'true', auto_blog: 'true', auto_publish: 'false',
  historical_blog_allowed: 'false', university_blog_allowed: 'false',
  activation_at: activation, sync_interval_hours: '0.5', autoblogx_batch_size: '1',
  monthly_budget_inr: '10000', budget_warning_inr: '1000', daily_search_limit: '200',
  confirmed_search_allowance: '0'
})) put.run(key, value);

const istToday = new Date(Date.now() + 19_800_000).toISOString().slice(0, 10);
const noticeTitle = 'SSC CGL 2026 Notification Released';
const researchItem = {
  title: noticeTitle,
  authority: 'Staff Selection Commission',
  category: 'recruitment',
  officialUrl: 'https://ssc.gov.in/notice/cgl-2026',
  pdfUrl: 'https://ssc.gov.in/notice/cgl-2026.pdf',
  published: istToday,
  evidence: 'Notification released on ' + istToday + ' at the official SSC website',
  sources: ['https://ssc.gov.in/notice/cgl-2026']
};

function geminiPayload(kind) {
  const text = kind === 'research'
    ? JSON.stringify([researchItem])
    : JSON.stringify({
        metaTitle: 'SSC CGL 2026 Notification',
        slug: 'ssc-cgl-2026-notification',
        recruitmentLevel: 'National',
        intro: 'The Staff Selection Commission has released the CGL 2026 notification.',
        overview: [['Posts', 'Various Group B and C posts']],
        dates: [['Notification date', istToday]],
        sections: [{heading: 'Eligibility Criteria', paragraphs: ['Graduation from a recognised university.'], bullets: [], steps: []}],
        description: 'SSC CGL 2026 notification summary.',
        tags: ['SSC', 'CGL'],
        sources: [{title: 'SSC notice', url: 'https://ssc.gov.in/notice/cgl-2026', publicationDate: istToday, evidence: []}],
        publicationDate: istToday,
        confirmed: false,
        conflicts: []
      });
  return {
    status: 'completed',
    usage: {
      total_input_tokens: 1200, total_output_tokens: 900, total_thought_tokens: 0,
      ...(kind==='draft'?{grounding_tool_count:[{type:'google_search',count:2}]}:{})
    },
    steps: [...(kind==='research'?[{type:'google_search_call',arguments:{queries:['SSC current bulletin']}},
      {type:'google_search_result',result:[{search_suggestions:'fixture'}]}]:[]),{type: 'model_output', content: [{type: 'text', text}]}]
  };
}

const calls = [];
globalThis.fetch = async (input, init = {}) => {
  const url = String(typeof input === 'string' ? input : input.url || input);
  calls.push(url);
  if (url.includes('generativelanguage.googleapis.com')) {
    const body = JSON.parse(init.body || '{}');
    const kind = String(body.input || '').includes('Act as an Indian government exam news researcher') ? 'research' : 'draft';
    return new Response(JSON.stringify(geminiPayload(kind)), {status: 200, headers: {'content-type': 'application/json'}});
  }
  return new Response('<html><body><p>supporting page</p></body></html>', {status: 200, headers: {'content-type': 'text/html'}});
};

const env = {
  DB: db, BLOG_DB: db,
  GEMINI_MODEL: 'gemini-test', GEMINI_API_KEY: 'fixture-key',
  BLOG_AUTHOR_ID: 'author-1',
  BLOG_DEFAULT_OG_IMAGE: '',
  RFX_AI_ADMIN_SECRET: 'x'.repeat(32)
};

const count = table => sql.prepare(`SELECT COUNT(*) AS total FROM ${table}`).get().total;
const settingsRow = key => sql.prepare('SELECT value FROM recruit_settings WHERE key=?').get(key);

// ---------------------------------------------------------------------------
// Cycle 1: research -> generation -> draft, scheduler lease released.
// ---------------------------------------------------------------------------
const first = await scheduler(env);
assert.equal(first.research?.status, 'ok', 'research cycle must complete: ' + JSON.stringify(first.research));
assert.equal(first.research.saved, 1, 'one eligible notice must be saved');
const notice = sql.prepare("SELECT * FROM notices WHERE source_id='AUTOBLOGX'").get();
assert.ok(notice, 'discovered notice must be stored');
assert.equal(notice.verification_status, 'research');
assert.equal(first.blogs?.[0]?.status, 'draft', 'generated article must advance to draft: ' + JSON.stringify(first.blogs));
const queue = sql.prepare('SELECT * FROM blog_queue WHERE notice_id=?').get(notice.id);
assert.equal(queue.status, 'draft');
assert.equal(queue.attempts, 1);
assert.match(queue.generated_content, /SSC CGL 2026/);
const post = sql.prepare("SELECT * FROM posts WHERE id=?").get('rfx_' + notice.id);
assert.ok(post, 'draft post must be written once');
assert.equal(post.status, 'draft');
assert.equal(sql.prepare('SELECT blog_status FROM notices WHERE id=?').get(notice.id).blog_status, 'draft');
assert.equal(settingsRow('autoblogx_job_lock'), undefined, 'the scheduler lease must be released even after work ran');
assert.ok(sql.prepare("SELECT COUNT(*) AS total FROM sync_logs WHERE engine='AutoBlogX V7.2 cycle'").get().total >= 1);
assert.equal(settingsRow('autoblogx_queue_retry')?.value, '{}', 'successful drafts must clear retry pacing');

// ---------------------------------------------------------------------------
// Cycle 2: interval gate holds research, no duplicate article is created.
// ---------------------------------------------------------------------------
const second = await scheduler(env);
assert.equal(second.research?.status, 'interval_wait');
assert.equal(second.blogs?.[0]?.status, 'no_eligible_notice');
assert.equal(count('notices'), 1);
assert.equal(count('blog_queue'), 1);
assert.equal(count('posts'), 1, 'a second cycle must never duplicate the article');

// ---------------------------------------------------------------------------
// Cycle 3: a queued manual job is claimed and completed.
// ---------------------------------------------------------------------------
put.run('autoblogx_pending_job', JSON.stringify({id: 'job-1', mode: 'run-now', at: new Date().toISOString()}));
sql.prepare("INSERT INTO sync_logs(run_id,engine,status,message) VALUES('job-1','AutoBlogX manual','QUEUED','{}')").run();
const third = await scheduler(env);
assert.equal(settingsRow('autoblogx_pending_job'), undefined, 'the queued job must be claimed, not left waiting');
const jobState = JSON.parse(settingsRow('autoblogx_job_state').value);
assert.equal(jobState.id, 'job-1');
assert.equal(jobState.status, 'completed', 'queued job must advance to completed: ' + JSON.stringify(jobState));
assert.equal(count('posts'), 1);

// ---------------------------------------------------------------------------
// Cycle 4: a failing generation retries with bounds instead of stalling.
// ---------------------------------------------------------------------------
sql.prepare("INSERT INTO notices(id,source_id,title,authority,category,official_url,pdf_url,published_at,verification_status,blog_status) VALUES('retry-notice','AUTOBLOGX','IBPS PO 2026 Notification','IBPS','banking','https://ibps.in/notice/po-2026',NULL,?,'research','blocked')").run(istToday);
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = String(typeof input === 'string' ? input : input.url || input);
  if (url.includes('generativelanguage.googleapis.com')) {
    const body = JSON.parse(init.body || '{}');
    if (!String(body.input || '').includes('Act as an Indian government exam news researcher')) {
      return new Response(JSON.stringify({error: 'unavailable'}), {status: 503, headers: {'content-type': 'application/json'}});
    }
  }
  return realFetch(input, init);
};
const queuedBefore = sql.prepare("SELECT operation FROM api_usage WHERE operation LIKE 'autoblogx_%' ORDER BY rowid DESC LIMIT 1").get()?.operation;
const fourth = await scheduler(env);
const failedBlog = fourth.blogs?.find(item => item.status === 'error');
assert.ok(failedBlog, 'generation failure must be reported: ' + JSON.stringify(fourth.blogs));
const retryQueue = sql.prepare("SELECT * FROM blog_queue WHERE notice_id='retry-notice'").get();
assert.equal(retryQueue.status, 'error');
assert.equal(retryQueue.attempts, 1);
assert.ok(retryQueue.error_message.includes('503'));
const retryState = JSON.parse(settingsRow('autoblogx_queue_retry').value);
assert.equal(retryState['retry-notice'].attempts, 1);
assert.ok(retryState['retry-notice'].due > Date.now(), 'retry must be scheduled in the future');
assert.match(String(queuedBefore || ''), /autoblogx_/);
assert.equal(settingsRow('autoblogx_job_lock'), undefined);

const fallbackCalls=[];
globalThis.fetch=async (url,options)=>{
  fallbackCalls.push(url);
  const body=JSON.parse(options.body);
  if(url.endsWith('/interactions')){
    assert.equal(body.generation_config.tool_choice,'any');
    if(fallbackCalls.length===1)return Response.json({error:{status:'INVALID_ARGUMENT'}},{status:400});
    return Response.json({status:'completed',usage:{total_input_tokens:5},steps:[{type:'model_output',content:[{type:'text',text:'[]'}]}]});
  }
  assert.deepEqual(body.tools,[{googleSearch:{}}]);
  return Response.json({candidates:[{content:{parts:[{text:'[]'}]},groundingMetadata:{webSearchQueries:['current exam notice']}}]});
};
const recovered=await groundedGemini(env,'Search for published notices');
assert.equal(recovered.grounded,true);
assert.equal(recovered.text,'[]');
assert.equal(fallbackCalls.length,2);
const ungroundedRecovery=await groundedGemini(env,'Search for published notices');
assert.equal(ungroundedRecovery.grounded,true);
assert.equal(ungroundedRecovery.inputTokens,5);
assert.equal(fallbackCalls.length,4);
const clock=Date.parse('2026-12-13T17:00:00Z');
const legacyResult={created_at:'2026-12-13 16:50:00',operation:'autoblogx_auto_fixture',failure:'Gemini HTTP 400'};
const history={prepare:()=>({first:async()=>legacyResult})};
assert.equal(await researchIntervalReady(history,6,clock),true);
legacyResult.operation='autoblogx_auto_grounded_fixture';
assert.equal(await researchIntervalReady(history,6,clock),false);

console.log('AutoBlogX pipeline: research -> generation -> draft -> manual job -> bounded retry passed');
