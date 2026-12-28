
/* =========================================================
   ExamFetchX V3
   Automatic University Examination Notification System

   Features:
   - Automatic synchronization
   - Stable notification IDs
   - Duplicate prevention
   - Automatic duplicate cleanup
   - Rolling 1-year retention
   - Inferred dates preserved
   - OU PDF download integration
   - JSON API
========================================================= */

const HEAD = [
  'id',
  'university',
  'title',
  'courses',
  'semester',
  'type',
  'published',
  'url',
  'source',
  'firstSeen',
  'lastSeen', 'dateSource', 'category', 'issueDate'
];

const CONFIG = {
  RETENTION_YEARS: 1,
  PDF_BACKFILL_MONTHS: 2,
  PDF_CANDIDATES_PER_SOURCE: 30,
  OCR_BATCH_PER_SOURCE: 10,
  MAX_OCR_ATTEMPTS: 5,
  SYNC_BUDGET_MS: 180000,
  SOURCE_BUDGET_MS: 45000,
  SYNC_MINUTES: 30,
  OU_BATCH_SIZE: 3,
  TIMEZONE: 'Asia/Kolkata',
  PRESERVE_INFERRED: false,
  PRESERVE_UNKNOWN: false
};

const TRACKER_HEAD = [
  'id',
  'university',
  'title',
  'url',
  'state',
  'reason',
  'published',
  'dateSource',
  'firstSeen',
  'lastSeen',
  'attempts',
  'nextAttempt'
];

const OU = 'Osmania University';

const OU_URL =
  'http://www.ouexams.in/examnotifications';

const GRID =
  'ctl00$ContentPlaceHolder2$GridView1';

const SOURCES = [
  [OU, OU_URL],

  [
    'JNTUH',
    'https://exams1.jntuh.ac.in/Portal/common/load'
  ],

  [
    'Kakatiya University',
    'https://www.kuonline.co.in/strapTheme/Default.aspx'
  ],

  [
    'Mahatma Gandhi University (Kerala)',
    'https://www.mgu.ac.in/exam-category/exam-notifications/'
  ],

  [
    'Satavahana University',
    'https://satavahana.ac.in/examinationnotifications'
  ]
];

const P = PropertiesService.getScriptProperties();


/* =========================================================
   01. INITIAL SETUP
========================================================= */

function setup() {

  const lock = LockService.getScriptLock();

  lock.waitLock(30000);

  try {

    let id = P.getProperty('DB');

    if (!id) {

      id = SpreadsheetApp
        .create('ExamFetchX Database')
        .getId();

      P.setProperty('DB', id);
    }

    const db = db_();

    const sheets = [

      ['Notifications', HEAD],

      ['Candidate Tracking', TRACKER_HEAD],

      [
        'Universities',
        ['university', 'url', 'enabled', 'category']
      ],

      [
        'Sync Logs',
        [
          'time',
          'university',
          'status',
          'found',
          'added',
          'message'
        ]
      ]
    ];

    sheets.forEach(([name, headers]) => {

      let sheet = db.getSheetByName(name);

      if (!sheet) {
        sheet = db.insertSheet(name);
      }

      if (!sheet.getLastRow()) {

        sheet.appendRow(headers);
        sheet.setFrozenRows(1);

        if (name === 'Universities') {

          sheet.getRange(
            2, 1, SOURCES.length, 4
          ).setValues(

            SOURCES.map(row => [
              ...row,
              !row[0].includes('Kerala'), 'University'
            ])

          );
        }
      }
    });

    db.getSheetByName('Notifications').getRange(1,1,1,HEAD.length).setValues([HEAD]);
    db.getSheetByName('Universities').getRange(1,4).setValue('category');
    if (!db.getSheetByName('Pending Dates')) db.insertSheet('Pending Dates').appendRow(['id','authority','title','url','source','reason','lastAttempt']);
    if (!P.getProperty('OU_FOLDER')) {

      const folder = DriveApp.createFolder(
        'ExamFetchX OU PDFs'
      );

      P.setProperty(
        'OU_FOLDER',
        folder.getId()
      );
    }

    ScriptApp.getProjectTriggers()
      .filter(t =>
        ['syncAll','continueOU'].includes(t.getHandlerFunction())
      )
      .forEach(t =>
        ScriptApp.deleteTrigger(t)
      );

    ScriptApp.newTrigger('syncAll')
      .timeBased()
      .everyMinutes(CONFIG.SYNC_MINUTES)
      .create();

    P.deleteProperty('SOURCE_CURSOR');
    P.deleteProperty('OU_PAGE');
    P.deleteProperty('OU_OFFSET');
    console.log('ExamFetchX V3.2 setup complete');
    console.log(db.getUrl());

  } finally {

    lock.releaseLock();
  }
}


/* =========================================================
   02. DATABASE HELPERS
========================================================= */

function db_() {

  const id = P.getProperty('DB');

  if (!id) {
    throw Error('Run setup() first.');
  }

  return SpreadsheetApp.openById(id);
}


function rows_(sheet) {

  return sheet.getLastRow() > 1

    ? sheet.getRange(
        2,
        1,
        sheet.getLastRow() - 1,
        sheet.getLastColumn()
      ).getDisplayValues()

    : [];
}


function safe_(value) {

  value = String(value ?? '');

  return /^[=+\-@]/.test(value)
    ? "'" + value
    : value;
}


function hash_(value) {

  return Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(value),
    Utilities.Charset.UTF_8
  ).map(
    b => ('0' + (b & 255).toString(16)).slice(-2)
  ).join('');
}


/* =========================================================
   03. URL AND TITLE NORMALIZATION
========================================================= */

function normalizeUrl_(url) {

  return String(url || '')
    .trim()

    // Remove Java session IDs
    .replace(
      /;jsessionid=[^/?#;]*/gi,
      ''
    )

    // Remove URL fragments
    .replace(/#.*$/, '')

    // Remove temporary query parameters
    .replace(
      /([?&])(?:jsessionid|phpsessid|aspsessionid)=[^&#]*/gi,
      '$1'
    )

    .replace(/\?&+/g, '?')
    .replace(/&{2,}/g, '&')
    .replace(/[?&]$/, '');
}


function normalizeTitle_(title) {

  return String(title || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}


function canonicalId_(name, url, title) {

  return hash_(

    normalizeTitle_(name) + '|' +

    normalizeUrl_(url) + '|' +

    normalizeTitle_(title)

  );
}


function duplicateKey_(row) {

  // OU notices use title and published date
  // because their PDFs are stored in Google Drive.

  if (row[1] === OU && row[6]) {

    return hash_(

      OU + '|' +

      normalizeTitle_(row[2]) + '|' +

      row[6]

    );
  }

  return canonicalId_(
    row[1],
    row[7],
    row[2]
  );
}


/* =========================================================
   04. DATE AND RETENTION SYSTEM
========================================================= */

function today_() {

  return Utilities.formatDate(
    new Date(),
    CONFIG.TIMEZONE,
    'yyyy-MM-dd'
  );
}


function cutoffDate_() {

  const parts = today_()
    .split('-')
    .map(Number);

  const year =
    parts[0] - CONFIG.RETENTION_YEARS;

  const month = parts[1];

  const lastDay = new Date(
    Date.UTC(year, month, 0)
  ).getUTCDate();

  const day = Math.min(
    parts[2],
    lastDay
  );

  return [

    year,

    String(month).padStart(2, '0'),

    String(day).padStart(2, '0')

  ].join('-');
}


// Calendar-month cutoff, clamped at month end.
function pdfCutoffDate_() {
 const [y,m,d]=today_().split('-').map(Number);
 const base=new Date(Date.UTC(y,m-1-CONFIG.PDF_BACKFILL_MONTHS,1));
 const last=new Date(Date.UTC(base.getUTCFullYear(),base.getUTCMonth()+1,0)).getUTCDate();
 base.setUTCDate(Math.min(d,last));
 return base.toISOString().slice(0,10);
}

function validISODate_(value) {

  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const d = new Date(
    value + 'T00:00:00Z'
  );

  return !isNaN(d.getTime()) &&
    d.toISOString().slice(0, 10) === value;
}


function isExpired_(published) {

  published = String(
    published || ''
  ).trim();

  // Preserve unknown dates

  if (!published) {
    return !CONFIG.PRESERVE_UNKNOWN;
  }

  // Preserve inferred dates

  if (published.startsWith('~')) {
    return !CONFIG.PRESERVE_INFERRED;
  }

  // Do not delete unrecognized dates

  if (!validISODate_(published)) {
    return true;
  }

  return published < cutoffDate_() || published > today_();
}


function date_(value) {

  const s = String(value || '').trim();

  // ISO format

  if (validISODate_(s)) {
    return s;
  }

  // DD-MM-YYYY / DD.MM.YYYY / DD/MM/YYYY

  const m = s.match(
    /\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})\b/
  );

  if (!m) {
    return '';
  }

  const d = new Date(
    Date.UTC(
      +m[3],
      +m[2] - 1,
      +m[1]
    )
  );

  return (

    d.getUTCMonth() === +m[2] - 1 &&

    d.getUTCDate() === +m[1]

  )

    ? d.toISOString().slice(0, 10)

    : '';
}


function isDocumentUrl_(url) {
  return /\.pdf(?:[?#]|$)|\.docx?(?:[?#]|$)/i.test(String(url || ''));
}


function uploadDateFromUrl_(url) {
  const m = String(url || '').match(
    /\/(\d{2})(\d{2})(20\d{2})\d{6,12}\.pdf(?:[?#]|$)/i
  );

  if (!m) return '';

  const iso = date_(m[1] + '/' + m[2] + '/' + m[3]);

  if (!iso || iso > today_()) return '';

  return iso;
}


function uploadStampFromUrl_(url) {
  const m = String(url || '').match(
    /\/(\d{2})(\d{2})(20\d{2})(\d{6,12})\.pdf(?:[?#]|$)/i
  );

  if (!m) return '';

  return m[3] + m[2] + m[1] + m[4];
}


function dateFromFilename_(url) {
  let name = String(url || '').split(/[?#]/)[0].split('/').pop() || '';

  try {
    name = decodeURIComponent(name);
  } catch (e) {
    // Keep raw filename if it contains a malformed escape.
  }

  let m = name.match(
    /(?:^|[_\s(])(\d{1,2})[-_.](\d{1,2})[-_.](20\d{2})(?=[_\s).\-]|$)/
  );

  if (m) {
    const iso = date_(m[1] + '/' + m[2] + '/' + m[3]);
    if (iso && iso <= today_()) return iso;
  }

  m = name.match(
    /(?:^|[_\s(])(\d{2})(\d{2})(20\d{2})(?=[_\s).\-]|$)/
  );

  if (m) {
    const iso = date_(m[1] + '/' + m[2] + '/' + m[3]);
    if (iso && iso <= today_()) return iso;
  }

  m = name.match(
    /(?:^|[_\s(])(\d{1,2})[\s_-]+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s_-]+(20\d{2})(?=[_\s).\-]|$)/i
  );

  if (m) {
    const month = 'jan feb mar apr may jun jul aug sep oct nov dec'
      .split(' ')
      .indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
    const iso = date_(m[1] + '/' + month + '/' + m[3]);
    if (iso && iso <= today_()) return iso;
  }

  return '';
}


function dateFromTitle_(title) {
  const s = String(title || '').trim();

  let m = s.match(
    /^\s*(\d{1,2}[-/.]\d{1,2}[-/.]20\d{2})\s+(\S.*)$/
  );

  if (m) {
    const rest = m[2];
    if (
      !/^\b(?:last|due|closing|submission|deadline|exam(?:ination)?|from|to|on)\b/i.test(rest) &&
      !/^(?:is|shall be|will be)?\s*(?:extended|revised|postponed|changed|till|upto|up to)\b/i.test(rest)
    ) {
      const iso = date_(m[1]);
      if (iso && iso <= today_()) return iso;
    }
  }

  m = s.match(
    /\b(?:notification|notice|circular|memorandum|dated|date)\s*[-–—:]?\s*(\d{1,2}[-/.]\d{1,2}[-/.]20\d{2})\s*$/i
  );

  if (
    m &&
    !/\b(?:last|due|closing|submission|deadline|exam(?:ination)?|from|to|on)\s+date\b/i.test(s)
  ) {
    const iso = date_(m[1]);
    if (iso && iso <= today_()) return iso;
  }

  return '';
}


function deriveCandidateDate_(x) {
  if (x.date) {
    if (!x.dateSource) x.dateSource = 'website';
    return;
  }

  let iso = dateFromFilename_(x.url);
  if (iso) {
    x.date = iso;
    x.dateSource = 'filename';
    return;
  }

  iso = dateFromTitle_(x.title);
  if (iso) {
    x.date = iso;
    x.dateSource = 'title';
  }
}


function expiryReason_(published) {
  published = String(published || '').trim();

  if (!published) return 'NO_DATE';
  if (published.startsWith('~')) return 'INFERRED_DATE';

  if (!validISODate_(published)) return 'INVALID_DATE';

  if (published > today_()) return 'FUTURE_DATE';

  if (published < cutoffDate_()) return 'OUTSIDE_RETENTION';

  return '';
}


function sourceErrorReason_(e, url) {
  const msg = String(e && e.message ? e.message : e);

  if (/ssl|certificate|cert\b|handshake|tls/i.test(msg)) {
    return 'TLS certificate validation failed for ' + url +
      ' (upstream certificate expired/invalid). TLS verification remains enabled; no secure official endpoint with equivalent coverage is configured. Detail: ' + msg;
  }

  if (/HTTP\s+\d+/i.test(msg)) {
    return 'Source HTTP error: ' + msg + ' | URL: ' + url;
  }

  if (/timeout|timed out|deadline/i.test(msg)) {
    return 'Source timeout: ' + msg + ' | URL: ' + url;
  }

  return 'Source error: ' + msg + ' | URL: ' + url;
}


function nextAttemptAfter_(attempts) {
  const hours = [1, 6, 24, 72, 168];
  const n = Math.max(1, Number(attempts) || 1);
  const wait = hours[Math.min(n, hours.length) - 1];
  return new Date(Date.now() + wait * 3600000).toISOString();
}

function period_(value) {

  const names =
    'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'
      .split(' ');

  const re =
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s*[/–—-]\s*(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?))?[\s,./–—-]*(20\d{2})\b/gi;

  const periods = [

    ...String(value || '').matchAll(re)

  ].map(m => {

    const month = names.findIndex(n =>

      n.toLowerCase() ===

      (m[2] || m[1])
        .slice(0, 3)
        .toLowerCase()

    ) + 1;

    return m[3] + '-' +

      String(month).padStart(2, '0');
  });

  return periods.sort().pop() ||

    (
      String(value || '')
        .match(/\b20\d{2}\b/g) || []
    ).sort().pop() ||

    '';
}


/* =========================================================
   05. HTML HELPERS
========================================================= */

function decode_(value) {

  return String(value || '').replace(

    /&(#x[\da-f]+|#\d+|amp|nbsp|quot|apos|lt|gt|ndash|mdash);/gi,

    (m, x) => {

      const k = x.toLowerCase();

      if (k[0] === '#') {

        const n = k[1] === 'x'

          ? parseInt(k.slice(2), 16)

          : Number(k.slice(1));

        return n <= 0x10ffff

          ? String.fromCodePoint(n)

          : ' ';
      }

      return ({

        amp: '&',
        nbsp: ' ',
        quot: '"',
        apos: "'",
        lt: '<',
        gt: '>',
        ndash: '–',
        mdash: '—'

      })[k] || m;
    }
  );
}


function clean_(value) {

  return decode_(

    String(value || '')
      .replace(/<[^>]*>/g, ' ')

  ).replace(/\s+/g, ' ').trim();
}


function absolute_(href, base) {

  href = decode_(href).trim();

  if (

    !href ||

    /^(#|javascript:|mailto:|data:)/i.test(href)

  ) {
    return '';
  }

  if (/^https?:\/\//i.test(href)) {
    return href;
  }

  if (/^[\w+.-]+:/.test(href)) {
    return '';
  }

  const m = base.match(
    /^(https?):\/\/([^/]+)(\/[^?#]*)?/
  );

  if (!m) {
    return '';
  }

  if (href.startsWith('//')) {
    return m[1] + ':' + href;
  }

  const origin =
    m[1] + '://' + m[2];

  if (href.startsWith('?')) {

    return origin +
      (m[3] || '/') +
      href;
  }

  const path = href.startsWith('/')

    ? href

    : (m[3] || '/')
        .replace(/[^/]*$/, '') + href;

  const parts = [];

  path.split('/').forEach(x => {

    if (x === '..') {

      parts.pop();

    } else if (x && x !== '.') {

      parts.push(x);
    }
  });

  return origin + '/' + parts.join('/');
}


/* =========================================================
   06. NOTIFICATION CLASSIFICATION
========================================================= */

function classify_(title) {

  const n = title
    .replace(/[_.]/g, ' ')
    .replace(/\s+/g, ' ');

  const courseList = [

    'B.Tech', 'M.Tech',
    'MBA', 'MCA',
    'B.Com', 'B.Sc', 'B.A',
    'M.Com', 'M.Sc', 'M.A',
    'BBA', 'BCA',
    'B.Ed', 'M.Ed',
    'B.Pharmacy', 'M.Pharmacy',
    'Pharm.D',
    'LLB', 'LLM',
    'Ph.D', 'BHMCT',
    'B.Voc', 'UG', 'PG'
  ];

  const courses = courseList.filter(c =>

    new RegExp(

      '\\b' +

      c.replace(/\./g, '\\s*') +

      '\\b',

      'i'

    ).test(

      n.replace(
        /\b([MB])\s+([BC])\s+A\b/gi,
        '$1$2A'
      )

    )
  );

  const sem = [

    ...n.matchAll(

      /\b([IVX]+|\d+)(?:st|nd|rd|th)?\s*(?:semester|sem)\b/gi

    )

  ].map(m => m[1].toUpperCase());

  let type = 'Exam Notification';

  if (
    /time[\s_-]*table|examinations? table/i.test(title)
  ) {

    type = /revised|reschedul/i.test(title)

      ? 'Revised Timetable'

      : 'Timetable';

  } else if (/hall\s*ticket/i.test(n)) {

    type = 'Hall Ticket';

  } else if (/result/i.test(n)) {

    type = 'Results';

  } else if (/fee|registration/i.test(n)) {

    type = 'Exam Fee';

  } else if (/centre|center/i.test(n)) {

    type = 'Exam Centres';
  }

  return [

    courses.join(', ') || 'Other',

    [...new Set(sem)].join(', '),

    type
  ];
}


/* =========================================================
   07. GENERAL UNIVERSITY HTML EXTRACTOR
========================================================= */

function extract_(html, source, stats) {

  const rejected = stats && typeof stats === 'object'
    ? (stats.rejected = stats.rejected || {})
    : null;

  function fail(reason) {
    if (rejected) {
      rejected[reason] = (rejected[reason] || 0) + 1;
    }
  }

  html = String(html || '')
    .replace(
      /<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>/gi,
      ''
    )
    .replace(/<(nav|header|footer)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');

  const out = new Map();

  const generic = /^(view|download|click here|click|pdf|here|view pdf|view document|download pdf|download document|open|open pdf|view more|read more|details)$/i;

  const keyword = /(exam|semester|\bsem\b|notification|notice|time[ _-]*table|hall ticket|result|supplementary|thesis|moderation|\bfee\b|recruitment|vacanc|admit card|answer key|interview|call letter|merit list|selection list|document verification|corrigendum|addendum|application|shortlist|cut\.?off|counselling|city intimation|programme|orientation|sensiti[sz]ation|workshop|seminar|webinar|conference|\bnep\b)/i;

  const navTitle = /^(home|about(?: us)?|contact(?: us)?|login|sign in|admissions?|notifications?|examination notifications?|examination time tables?|exam results|examination results?|examination proformas?|examinations? wing|controller of examinations?|examination calendar|examination fee structure|examination branch|academic calendar)$/i;

  const urlFilter = /\.pdf(?:[?#]|$)|download|notification|uploads?|exam|document|recruit|notice|career|advertisement|\.aspx|\.docx?/i;

  function deadlineContext(text, index, token) {
    const before = text.slice(Math.max(0, index - 45), index);
    const after = text.slice(index + token.length, index + token.length + 35);

    if (
      /\b(?:last|due|closing|submission|deadline|exam(?:ination)?|from|to|on|w\.e\.f|with effect from)\b[\s:.\-]*(?:date)?\s*$/i
        .test(before)
    ) {
      return true;
    }

    if (
      /^\s*(?:is|shall be|will be)?\s*(?:extended|revised|postponed|changed|till|upto|up to)/i
        .test(after)
    ) {
      return true;
    }

    return false;
  }

  function contextTitle(context) {
    return clean_(context)
      .replace(/^\d+\s+/, '')
      .replace(/\b(view|download|click here|view pdf|view document|download pdf|download document|open pdf|open)\b/gi, ' ')
      .replace(/\b\d{1,2}[-/.]\d{1,2}[-/.]20\d{2}\b/g, ' ')
      .replace(/^[\s:|\-–—]+|[\s:|\-–—]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function dateFromBlock(block) {
    for (const m of block.matchAll(/<([a-z0-9]+)\b[^>]*class\s*=\s*["'][^"']*\bdate\b[^"']*["'][^>]*>([\s\S]*?)<\/\1\s*>/gi)) {
      const d = date_(clean_(m[2]));
      if (d) return d;
    }

    const cells = [
      ...block.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td\s*>/gi)
    ].map(x => clean_(x[1]));

    for (const c of cells) {
      if (/^\d{1,2}[-/.]\d{1,2}[-/.]20\d{2}$/.test(c) || /^20\d{2}-\d{2}-\d{2}$/.test(c)) {
        const d = date_(c);
        if (d) return d;
      }
    }

    const text = clean_(block);

    const labeled = text.match(
      /\b(?:dated|notice date|date of issue|issued on|notification date|published on)\s*[:.\-]?\s*(\d{1,2}[-/.]\d{1,2}[-/.]20\d{2})\b/i
    );

    if (labeled) {
      const d = date_(labeled[1]);
      if (d) return d;
    }

    let m = text.match(/^\s*(\d{1,2}[-/.]\d{1,2}[-/.]20\d{2})\b/);
    if (m && !deadlineContext(text, m.index + m[0].indexOf(m[1]), m[1])) {
      const d = date_(m[1]);
      if (d) return d;
    }

    m = text.match(/\b(\d{1,2}[-/.]\d{1,2}[-/.]20\d{2})\s*$/);
    if (m && !deadlineContext(text, m.index, m[1])) {
      const d = date_(m[1]);
      if (d) return d;
    }

    return '';
  }

  function add(a, context, dateContext, position) {
    const h = a[1].match(
      /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i
    );

    if (!h) {
      fail('missing_href');
      return;
    }

    const url = absolute_(h[1] || h[2] || h[3], source);
    if (!url) {
      fail('invalid_url');
      return;
    }

    let title = clean_(a[2]);

    if (generic.test(title) || !title) {
      title = contextTitle(context);
    }

    if (navTitle.test(title)) {
      fail('nav_title');
      return;
    }

    if (title.length < 12) {
      fail('short_title');
      return;
    }

    if (!keyword.test(title.replace(/_/g, ' '))) {
      fail('no_keyword');
      return;
    }

    if (!urlFilter.test(url)) {
      fail('url_filter');
      return;
    }

    if (
      /^(examination notifications|examination time table|exam results|examination fee structure)$/i.test(title)
    ) {
      fail('nav_title');
      return;
    }

    const published = date_(dateContext);

    const period = [
      period_(title),
      period_(clean_(context))
    ].filter(Boolean)
      .sort(
        (a, b) =>
          b.length - a.length ||
          b.localeCompare(a)
      )[0] || '';

    const urlKey = normalizeUrl_(url);
    const old = out.get(urlKey);

    if (!old) {
      out.set(urlKey, {
        title,
        url,
        date: published,
        dateSource: published ? 'website' : '',
        period,
        position: position !== undefined
          ? position
          : Number.MAX_SAFE_INTEGER
      });
      return;
    }

    if (!old.date && published) {
      old.date = published;
      old.dateSource = 'website';
    }

    if (
      title.length > old.title.length + 3 &&
      normalizeTitle_(title) !== normalizeTitle_(old.title)
    ) {
      old.title = title;
      if (period) old.period = period;
    }
  }

  const handledAnchors = new Set();

  const blockRe = /<(tr|li)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;

  for (const b of html.matchAll(blockRe)) {
    const block = b[0];
    const dateContext = dateFromBlock(block);

    for (
      const a of block.matchAll(
        /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi
      )
    ) {
      handledAnchors.add(b.index + a.index);
      add(a, block, dateContext, b.index);
    }
  }

  function balancedDivEnd(htmlText, startIndex) {
    const re = /<\/?div\b[^>]*>/gi;
    re.lastIndex = startIndex;
    let depth = 0;
    let m;

    while ((m = re.exec(htmlText))) {
      depth += m[0][1] === '/' ? -1 : 1;
      if (depth <= 0) return m.index + m[0].length;
    }

    return htmlText.length;
  }

  const tickerStarts = [
    ...html.matchAll(
      /<div\b[^>]*class\s*=\s*["'][^"']*\bticker-item\b[^"']*["'][^>]*>/gi
    )
  ];

  for (const t of tickerStarts) {
    const start = t.index;
    const end = balancedDivEnd(html, start);
    const block = html.slice(start, end);
    const dateContext = dateFromBlock(block);

    for (
      const a of block.matchAll(
        /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi
      )
    ) {
      handledAnchors.add(start + a.index);
      add(a, block, dateContext, start);
    }
  }

  for (
    const a of html.matchAll(
      /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi
    )
  ) {
    if (handledAnchors.has(a.index)) continue;

    const anchorText = clean_(a[2]);

    if (generic.test(anchorText) || !anchorText) {
      continue;
    }

    const prev = clean_(
      html.slice(
        Math.max(0, a.index - 350),
        a.index
      )
    );

    let near = '';

    const labeled = prev.match(
      /\b(?:dated|notice date|date of issue|issued on|notification date|published on)\s*[:.\-]?\s*(\d{1,2}[-/.]\d{1,2}[-/.]20\d{2})\b/i
    );

    if (labeled) {
      near = labeled[1];
    } else {
      const end = prev.match(
        /(\d{1,2}[-/.]\d{1,2}[-/.]20\d{2})\s*$/
      );
      if (end && !deadlineContext(prev, end.index, end[1])) {
        near = end[1];
      }
    }

    add(a, a[2], near, a.index);
  }

  return [...out.values()].sort((a, b) => a.position - b.position);
}


/* =========================================================
   08. DATABASE INDEX
========================================================= */

function index_(sheet) {

  const index = new Map();

  rows_(sheet).forEach((row, i) => {

    const entry = {

      row,

      n: i + 2
    };

    index.set(row[0], entry);

    const canonical = canonicalId_(

      row[1],
      row[7],
      row[2]

    );

    if (!index.has(canonical)) {

      index.set(canonical, entry);
    }

    const key = duplicateKey_(row);

    if (!index.has(key)) {

      index.set(key, entry);
    }
  });

  return index;
}


/* =========================================================
   09. INSERT OR UPDATE NOTIFICATION
========================================================= */

function isNewerUpload_(newUrl, oldUrl) {
  const a = uploadStampFromUrl_(newUrl);
  const b = uploadStampFromUrl_(oldUrl);

  if (!a) return false;
  if (!b) return true;

  return a > b;
}


function titleKey_(name, title) {
  return hash_(
    normalizeTitle_(name) + '|' +
    normalizeTitle_(title).replace(/[^a-z0-9]+/g, ' ').trim()
  );
}


function titleIndex_(sheet) {
  const index = new Map();

  rows_(sheet).forEach((row, i) => {
    while (row.length < HEAD.length) row.push('');

    const key = titleKey_(row[1], row[2]);
    const existing = index.get(key);

    if (
      !existing ||
      String(row[10] || '') > String(existing.row[10] || '')
    ) {
      index.set(key, { row, n: i + 2 });
    }
  });

  return index;
}


function store_(sheet, index, name, x, source, titles) {

  const canonical = canonicalId_(
    name,
    x.url,
    x.title
  );

  let old =
    (x.id ? index.get(x.id) : null) ||
    index.get(canonical) ||
    (
      name === OU && x.date
        ? index.get(
            hash_(
              OU + '|' +
              normalizeTitle_(x.title) + '|' +
              x.date
            )
          )
        : null
    );

  if (!old && titles) {
    const hit = titles.get(titleKey_(name, x.title));

    if (hit && hit.row) {
      const oldRow = hit.row;
      const oldDate = String(oldRow[6] || '');

      if (
        normalizeUrl_(oldRow[7] || '') ===
        normalizeUrl_(x.url)
      ) {
        x.duplicateReason = 'DUPLICATE_SAME_URL';
        return 'duplicate';
      }

      if (validISODate_(oldDate) && x.date && x.date < oldDate) {
        x.duplicateReason = 'DUPLICATE_TITLE_OLDER';
        return 'duplicate';
      }

      if (
        validISODate_(oldDate) &&
        x.date &&
        x.date === oldDate
      ) {
        if (isNewerUpload_(x.url, oldRow[7])) {
          old = hit;
        } else {
          x.duplicateReason = 'DUPLICATE_SAME_TITLE';
          return 'duplicate';
        }
      } else if (
        (!validISODate_(oldDate) && !!x.date) ||
        (validISODate_(oldDate) && x.date && x.date > oldDate)
      ) {
        old = hit;
      } else {
        x.duplicateReason = 'DUPLICATE_SAME_TITLE';
        return 'duplicate';
      }
    }
  }

  const previousDate = old ? old.row[6] : '';

  // A confirmed published date takes priority
  // over an inferred or missing date.

  let published = x.date || previousDate;

  if (
    validISODate_(previousDate) &&
    !validISODate_(x.date || '')
  ) {
    published = previousDate;
  }

  // Prevent expired notices from being inserted.

  if (isExpired_(published)) {
    return 'expired';
  }

  const id = old
    ? old.row[0]
    : (x.id || canonical);

  const now = new Date().toISOString();

  const row = [
    id,
    name,
    old ? old.row[2] : x.title,
    ...classify_(old ? old.row[2] : x.title),
    published,
    x.url,
    source,
    old ? old.row[9] : now,
    now,
    x.dateSource || (old && old.row[11]) || 'website',
    x.category || (old && old.row[12]) || 'University',
    x.issueDate || (old && old.row[13]) || ''
  ];

  const n = old
    ? old.n
    : sheet.getLastRow() + 1;

  sheet.getRange(
    n, 1, 1, HEAD.length
  ).setNumberFormat('@')
    .setValues([row.map(safe_)]);

  const entry = { n, row };

  index.set(id, entry);
  index.set(canonical, entry);
  index.set(duplicateKey_(row), entry);

  if (old) {
    index.set(
      canonicalId_(old.row[1], old.row[7], old.row[2]),
      entry
    );
  }

  if (x.id) {
    index.set(x.id, entry);
  }

  if (titles) {
    titles.set(titleKey_(name, row[2]), entry);
  }

  return old ? 'updated' : 'inserted';
}


/* =========================================================
   10. AUTOMATIC DUPLICATE AND OLD DATA CLEANUP
========================================================= */

function cleanup_(sheet) {

  const records = rows_(sheet).map(r => { while(r.length < HEAD.length) r.push(''); return r; });

  const unique = new Map();

  let expired = 0;

  let duplicates = 0;

  records.forEach(row => {

    const key = duplicateKey_(row);

    if (!unique.has(key)) {

      unique.set(key, row.slice());

      return;
    }

    duplicates++;

    const existing = unique.get(key);

    // Preserve earliest firstSeen.

    if (

      row[9] &&

      (!existing[9] || row[9] < existing[9])

    ) {

      existing[9] = row[9];
    }

    // Preserve confirmed published date.

    if (

      validISODate_(row[6]) &&

      !validISODate_(existing[6])

    ) {

      existing[6] = row[6];

    } else if (!existing[6] && row[6]) {

      existing[6] = row[6];
    }

    // Preserve latest available notice URL.

    if (row[10] > existing[10]) {

      existing[7] = row[7];

      existing[8] = row[8];

      existing[10] = row[10];
    }
  });

  const retained = [];

  unique.forEach(row => {

    if (isExpired_(row[6])) {

      if (!validISODate_(row[6])) pendingDate_(row[1],{title:row[2],url:row[7]},row[8],"Legacy date unresolved");
      expired++;

    } else {

      retained.push(row);
    }
  });

  if (duplicates || expired) {

    // Write retained records before clearing
    // the remaining obsolete rows.

    if (retained.length) {

      sheet.getRange(

        2,
        1,
        retained.length,
        HEAD.length

      ).setNumberFormat('@')

        .setValues(
          retained.map(row => HEAD.map((_,i)=>safe_(row[i])))
        );
    }

    const remaining =
      records.length - retained.length;

    if (remaining > 0) {

      sheet.getRange(

        retained.length + 2,
        1,
        remaining,
        HEAD.length

      ).clearContent();
    }
  }

  return {

    before: records.length,

    after: retained.length,

    duplicates,

    expired,

    cutoff: cutoffDate_()
  };
}


/* =========================================================
   11. MANUAL CLEANUP WITH BACKUP
========================================================= */

function cleanupNotifications() {

  const lock = LockService.getScriptLock();

  lock.waitLock(30000);

  try {

    const db = db_();

    const sheet =
      db.getSheetByName('Notifications');

    const backupName =

      'Backup_' +

      Utilities.formatDate(

        new Date(),

        CONFIG.TIMEZONE,

        'yyyyMMdd_HHmmss'

      ) +

      '_' + Utilities.getUuid().slice(0, 6);

    sheet.copyTo(db)
      .setName(backupName);

    const result = cleanup_(sheet);

    console.log(
      JSON.stringify(result, null, 2)
    );

    console.log(
      'Backup: ' + backupName
    );

    log_(

      'SYSTEM',

      'CLEANUP',

      result.before,

      0,

      'Duplicates removed: ' +
        result.duplicates +

      ' | Expired removed: ' +
        result.expired +

      ' | Cutoff: ' +
        result.cutoff
    );

    return result;

  } finally {

    lock.releaseLock();
  }
}


/* =========================================================
   12. SYNC LOGS
========================================================= */

function log_(name, status, found, added, message) {

  db_().getSheetByName('Sync Logs')

    .appendRow([

      new Date().toISOString(),

      name,

      status,

      found,

      added,

      safe_(message)
    ]);
}

function trimLogs_() {
  try {
    const sh = db_().getSheetByName('Sync Logs');
    if (!sh) return;
    const last = sh.getLastRow();
    if (last > 1500) {
      sh.deleteRows(2, last - 1000);
    }
  } catch (e) {
    console.log('trimLogs_ error: ' + e.message);
  }
}


/* =========================================================
   13. MAIN AUTOMATIC SYNC
========================================================= */

const TRACKER_SHEET = 'Candidate Tracking';

function trackerSheet_() {
  const db = db_();
  let sh = db.getSheetByName(TRACKER_SHEET);

  if (!sh) {
    sh = db.insertSheet(TRACKER_SHEET);
    sh.appendRow(TRACKER_HEAD);
    sh.setFrozenRows(1);
  } else if (sh.getLastRow() === 0) {
    sh.appendRow(TRACKER_HEAD);
    sh.setFrozenRows(1);
  }

  return sh;
}


function trackerIndex_(sh) {
  const map = new Map();

  rows_(sh).forEach((row, i) => {
    while (row.length < TRACKER_HEAD.length) row.push('');
    map.set(row[0], { row, n: i + 2 });
  });

  return map;
}


function flushTracker_(ctx) {
  if (ctx.newRows.length && ctx.sheet) {
    const start = ctx.sheet.getLastRow() + 1;

    ctx.sheet.getRange(
      start,
      1,
      ctx.newRows.length,
      TRACKER_HEAD.length
    ).setNumberFormat('@')
      .setValues(
        ctx.newRows.map(entry =>
          TRACKER_HEAD.map((_, i) => safe_(entry.row[i]))
        )
      );

    ctx.newRows.forEach((entry, idx) => {
      entry.n = start + idx;
      ctx.map.set(entry.row[0], entry);
    });
    ctx.newRows.length = 0;
  }

  ctx.dirty.forEach(entry => {
    if (!entry || !entry.n) return;

    ctx.sheet.getRange(
      entry.n,
      1,
      1,
      TRACKER_HEAD.length
    ).setNumberFormat('@')
      .setValues([
        TRACKER_HEAD.map((_, i) => safe_(entry.row[i]))
      ]);
  });

  ctx.dirty.clear();
}


function trackCandidate_(ctx, name, x, state, reason, opts) {
  opts = opts || {};

  const id = opts.id || canonicalId_(name, x.url, x.title);
  const prev = ctx.map.get(id);
  const now = new Date().toISOString();

  const row = [
    id,
    name,
    x.title,
    x.url,
    state,
    reason || '',
    opts.published || x.date || (prev ? prev.row[6] : ''),
    opts.dateSource || x.dateSource || (prev ? prev.row[7] : ''),
    (prev && prev.row[8]) || now,
    now,
    String(
      opts.attempts !== undefined
        ? opts.attempts
        : (prev ? prev.row[10] : '')
    ),
    opts.nextAttempt !== undefined
      ? opts.nextAttempt
      : (prev ? prev.row[11] : '')
  ];

  if (
    prev &&
    (prev.row[4] === 'PUBLISHED' || prev.row[4] === 'UPDATED') &&
    state === 'PROCESSED' &&
    reason === 'PREVIOUSLY_PROCESSED'
  ) {
    row[4] = prev.row[4];
    row[5] = prev.row[5];
  }

  if (prev) {
    const sig = JSON.stringify([
      prev.row[2], prev.row[3], prev.row[4], prev.row[5],
      prev.row[6], prev.row[7], prev.row[10], prev.row[11]
    ]);
    const rowSig = JSON.stringify([
      row[2], row[3], row[4], row[5],
      row[6], row[7], row[10], row[11]
    ]);

    if (sig === rowSig) return;

    prev.row = row;
    ctx.dirty.set(id, prev);
  } else {
    const entry = { row, n: null };
    ctx.map.set(id, entry);
    ctx.newRows.push(entry);
  }
}


function ensureKnownSources_(db) {
  const sheet = db.getSheetByName('Universities');
  if (!sheet) return;

  const data = rows_(sheet);
  const mgu = data.filter(r =>
    /^Mahatma Gandhi University\s*\(Telangana\)$/i.test(String(r[0] || '').trim())
  );

  if (
    !mgu.length ||
    !mgu.some(r => /^(true|yes|1)$/i.test(String(r[2] || '')))
  ) {
    return;
  }

  const url =
    'https://mguniversity.in/Notifications/Info/MoreNotification';
  const norm = normalizeUrl_(url);

  for (let i = 0; i < data.length; i++) {
    if (normalizeUrl_(String(data[i][1] || '')) === norm) {
      if (!/^(true|yes|1)$/i.test(String(data[i][2] || ''))) {
        sheet.getRange(i + 2, 3).setValue(true);
        console.log('Enabled missing MGU MoreNotification source.');
      }
      return;
    }
  }

  sheet.appendRow([
    mgu[0][0],
    url,
    true,
    mgu[0][3] || 'University'
  ].map(safe_));

  console.log('Added missing MGU MoreNotification source.');
}


function countRejected_(extStats) {
  if (!extStats || !extStats.rejected) return 0;

  return Object.keys(extStats.rejected).reduce(
    (sum, key) => sum + extStats.rejected[key],
    0
  );
}


function formatSyncMessage_(stats, extStats, extra) {
  const reasons = Object.keys(stats.reasons)
    .sort()
    .map(k => k + '=' + stats.reasons[k])
    .join(', ') || 'none';

  const rejected = extStats && extStats.rejected
    ? Object.keys(extStats.rejected)
      .sort()
      .map(k => k + '=' + extStats.rejected[k])
      .join(', ') || 'none'
    : 'none';

  const parts = [
    'Inserted: ' + stats.inserted,
    'Updated: ' + stats.updated,
    'Published: ' + stats.published,
    'Previously processed: ' + stats.unchanged,
    'Newly discovered: ' + stats.newCandidates,
    'Changed/revised: ' + stats.changed,
    'Duplicate rejections: ' + stats.duplicate,
    'Date rejections: ' + stats.dateRejected,
    'Deferred: ' + stats.deferred,
    'OCR failures: ' + stats.ocrFailed,
    'Extraction failures: ' + stats.extractionFailures + ' (' + rejected + ')',
    'Source errors: ' + stats.sourceErrors,
    'Reasons: ' + reasons,
    'PDF cutoff: ' + pdfCutoffDate_()
  ];

  if (extra) parts.push(extra);

  return parts.join(' | ');
}


function ocrReasonKey_(reason) {
  return String(reason || 'OCR_NO_ISSUE_DATE')
    .split(':')[0]
    .replace(/[^A-Z0-9_]/gi, '_')
    .toUpperCase();
}


function syncAll() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;

  const start = Date.now();

  try {
    const db = db_();
    const sheet = db.getSheetByName('Notifications');

    cleanup_(sheet);
    trimLogs_();

    const index = index_(sheet);
    const titles = titleIndex_(sheet);
    const pending = db.getSheetByName('Pending Dates');
    const attempted = new Map(
      rows_(pending).map(r => [r[0], r])
    );

    ensureKnownSources_(db);

    const allSources = rows_(db.getSheetByName('Universities'));
    const sources = allSources.filter(
      r => /^(true|yes|1)$/i.test(r[2]) && r[0] !== OU
    );

    if (
      allSources.some(
        r => r[0] === OU && /^(true|yes|1)$/i.test(r[2])
      )
    ) {
      scheduleOU_();
    }

    const tracker = trackerSheet_();
    const tctx = {
      sheet: tracker,
      map: trackerIndex_(tracker),
      newRows: [],
      dirty: new Map()
    };

    let cursor = Number(
      P.getProperty('SOURCE_CURSOR') || 0
    ) % Math.max(1, sources.length);

    let visited = 0;
    const totals = {
      inserted: 0,
      updated: 0,
      unchanged: 0,
      newCandidates: 0,
      changed: 0,
      duplicate: 0,
      deferred: 0,
      dateRejected: 0,
      ocrFailed: 0,
      sourceErrors: 0
    };

    for (let k = 0; k < sources.length; k++) {
      if (Date.now() - start > CONFIG.SYNC_BUDGET_MS) break;

      const i = (cursor + k) % sources.length;
      const [name, url, , category] = sources[i];
      const sourceStart = Date.now();

      const stats = {
        inserted: 0,
        updated: 0,
        unchanged: 0,
        newCandidates: 0,
        changed: 0,
        duplicate: 0,
        dateRejected: 0,
        deferred: 0,
        ocrFailed: 0,
        ocrAttempts: 0,
        extractionFailures: 0,
        sourceErrors: 0,
        published: 0,
        reasons: {},
        sourceBudgetHit: false
      };

      const extStats = { rejected: {} };
      let found = 0;

      const bump = key => {
        stats.reasons[key] = (stats.reasons[key] || 0) + 1;
      };

      try {
        const res = UrlFetchApp.fetch(url, {
          muteHttpExceptions: true,
          followRedirects: true
        });

        if (res.getResponseCode() !== 200) {
          stats.sourceErrors++;
          throw Error('HTTP ' + res.getResponseCode());
        }

        const html = res.getContentText();
        const items = extract_(html, url, extStats);

        found = items.length;
        stats.extractionFailures = countRejected_(extStats);

        if (!found) throw Error('No matching notices');

        for (let j = 0; j < items.length; j++) {
          if (
            Date.now() - start > CONFIG.SYNC_BUDGET_MS ||
            Date.now() - sourceStart > CONFIG.SOURCE_BUDGET_MS
          ) {
            stats.sourceBudgetHit = true;

            for (let r = j; r < items.length; r++) {
              const rest = items[r];
              const restId = canonicalId_(name, rest.url, rest.title);
              const restExisting = index.get(restId);

              if (restExisting) {
                stats.unchanged++;
                bump('PREVIOUSLY_PROCESSED');
                trackCandidate_(
                  tctx, name, rest, 'PROCESSED', 'PREVIOUSLY_PROCESSED',
                  {
                    id: restId,
                    published: restExisting.row[6],
                    dateSource: restExisting.row[11]
                  }
                );
                continue;
              }

              stats.newCandidates++;
              stats.deferred++;
              bump('SOURCE_TIME_BUDGET_DEFERRED');
              trackCandidate_(
                tctx, name, rest, 'DEFERRED', 'SOURCE_TIME_BUDGET_DEFERRED',
                { id: restId }
              );
            }

            break;
          }

          const x = items[j];
          const cid = canonicalId_(name, x.url, x.title);
          const existing = index.get(cid);

          if (existing) {
            stats.unchanged++;
            bump('PREVIOUSLY_PROCESSED');
            trackCandidate_(
              tctx, name, x, 'PROCESSED', 'PREVIOUSLY_PROCESSED',
              {
                id: cid,
                published: existing.row[6],
                dateSource: existing.row[11]
              }
            );
            continue;
          }

          stats.newCandidates++;

          const prevPending = attempted.get(cid);
          if (prevPending) {
            const pr = String(prevPending[5] || '');

            if (
              pr === 'OUTSIDE_RETENTION' ||
              pr === 'OUTSIDE_PDF_BACKFILL' ||
              pr === 'FUTURE_DATE'
            ) {
              stats.dateRejected++;
              bump(pr);
              trackCandidate_(tctx, name, x, 'REJECTED', pr, { id: cid });
              continue;
            }
          }

          const prevTrack = tctx.map.get(cid);
          const prevAttempts = prevTrack ? (Number(prevTrack.row[10]) || 0) : 0;
          const prevOcrFailed = prevTrack && prevTrack.row[4] === 'OCR_FAILED';

          if (
            prevTrack &&
            prevTrack.row[11] &&
            !validISODate_(x.date || '')
          ) {
            const nextTs = Date.parse(prevTrack.row[11]);
            if (isFinite(nextTs) && nextTs > Date.now()) {
              // Recover upload-timestamped PDFs (e.g. MGU/Palamuru) immediately
              // if they were previously stuck in OCR_FAILED cooldown.
              const fallbackUpload = prevOcrFailed ? uploadDateFromUrl_(x.url) : '';
              if (fallbackUpload && fallbackUpload >= pdfCutoffDate_()) {
                x.date = fallbackUpload;
                x.dateSource = 'pdf_upload';
              } else {
                stats.deferred++;
                bump('RETRY_COOLDOWN');
                continue;
              }
            }
          }

          deriveCandidateDate_(x);

          if (!x.date) {
            const per = x.period || period_(x.title);

            if (
              per &&
              Number(per.slice(0, 4)) <
                Number(today_().slice(0, 4)) - 1
            ) {
              stats.dateRejected++;
              bump('STALE_EXAM_PERIOD');
              trackCandidate_(
                tctx, name, x, 'REJECTED', 'STALE_EXAM_PERIOD',
                { id: cid }
              );
              continue;
            }

            const uploadDate = uploadDateFromUrl_(x.url);
            if (uploadDate && uploadDate < pdfCutoffDate_()) {
              stats.dateRejected++;
              bump('OUTSIDE_PDF_BACKFILL');
              pendingDate_(name, x, url, 'OUTSIDE_PDF_BACKFILL');
              trackCandidate_(
                tctx, name, x, 'REJECTED', 'OUTSIDE_PDF_BACKFILL',
                { id: cid }
              );
              continue;
            }

            if (!isDocumentUrl_(x.url)) {
              stats.dateRejected++;
              bump('NO_DOCUMENT_FOR_DATE');
              trackCandidate_(
                tctx, name, x, 'REJECTED', 'NO_DOCUMENT_FOR_DATE',
                { id: cid }
              );
              continue;
            }

            if (prevOcrFailed && prevAttempts >= CONFIG.MAX_OCR_ATTEMPTS) {
              if (uploadDate && uploadDate >= pdfCutoffDate_()) {
                x.date = uploadDate;
                x.dateSource = 'pdf_upload';
              } else {
                stats.dateRejected++;
                bump('OCR_MAX_ATTEMPTS');
                trackCandidate_(
                  tctx, name, x, 'REJECTED', 'OCR_MAX_ATTEMPTS',
                  { id: cid, attempts: prevAttempts }
                );
                continue;
              }
            }

            if (!x.date) {
              if (
                stats.ocrAttempts >= CONFIG.PDF_CANDIDATES_PER_SOURCE ||
                stats.ocrAttempts >= CONFIG.OCR_BATCH_PER_SOURCE
              ) {
                stats.deferred++;
                bump('OCR_BATCH_DEFERRED');
                trackCandidate_(
                  tctx, name, x, 'DEFERRED', 'OCR_BATCH_DEFERRED',
                  { id: cid }
                );
                continue;
              }

              stats.ocrAttempts++;

              const attempts = prevAttempts + 1;

              const resolved = resolveDate_(name, x, url);

              if (!x.date) {
                if (uploadDate && uploadDate >= pdfCutoffDate_()) {
                  x.date = uploadDate;
                  x.dateSource = 'pdf_upload';
                } else {
                  stats.ocrFailed++;
                  bump('OCR_FAILED');
                  bump('OCR_FAILED_' + ocrReasonKey_(resolved));
                  trackCandidate_(
                    tctx, name, x, 'OCR_FAILED',
                    resolved || 'OCR_NO_ISSUE_DATE',
                    {
                      id: cid,
                      attempts,
                      nextAttempt: nextAttemptAfter_(attempts)
                    }
                  );
                  continue;
                }
              } else {
                x.dateSource = 'pdf_issue';
              }
            }
          }

          const exp = expiryReason_(x.date);

          if (exp) {
            stats.dateRejected++;
            bump(exp);
            trackCandidate_(tctx, name, x, 'REJECTED', exp, { id: cid });

            if (
              exp === 'OUTSIDE_RETENTION' ||
              exp === 'FUTURE_DATE'
            ) {
              pendingDate_(name, x, url, exp);
            }
            continue;
          }

          if (
            (x.dateSource === 'pdf_issue' ||
              x.dateSource === 'pdf_upload') &&
            x.date < pdfCutoffDate_()
          ) {
            stats.dateRejected++;
            bump('OUTSIDE_PDF_BACKFILL');
            pendingDate_(name, x, url, 'OUTSIDE_PDF_BACKFILL');
            trackCandidate_(
              tctx, name, x, 'REJECTED', 'OUTSIDE_PDF_BACKFILL',
              { id: cid }
            );
            continue;
          }

          x.category = category || 'University';

          const result = store_(sheet, index, name, x, url, titles);

          if (result === 'inserted') {
            stats.inserted++;
            stats.published++;
            bump('INSERTED');
            trackCandidate_(
              tctx, name, x, 'PUBLISHED', 'INSERTED',
              {
                id: cid,
                published: x.date,
                dateSource: x.dateSource
              }
            );
          } else if (result === 'updated') {
            stats.updated++;
            stats.changed++;
            stats.published++;
            bump('UPDATED');
            trackCandidate_(
              tctx, name, x, 'UPDATED', 'UPDATED',
              {
                id: cid,
                published: x.date,
                dateSource: x.dateSource
              }
            );
          } else if (result === 'duplicate') {
            stats.duplicate++;
            const dupReason = x.duplicateReason || 'DUPLICATE';
            bump(dupReason);
            trackCandidate_(
              tctx, name, x, 'REJECTED', dupReason,
              { id: cid }
            );
          } else if (result === 'expired') {
            stats.dateRejected++;
            bump('EXPIRED_IN_STORE');
            trackCandidate_(
              tctx, name, x, 'REJECTED', 'EXPIRED_IN_STORE',
              { id: cid }
            );
          }
        }

        const status =
          stats.deferred > 0 || stats.sourceBudgetHit
            ? 'PARTIAL'
            : 'OK';

        log_(
          name,
          status,
          found,
          stats.inserted,
          formatSyncMessage_(stats, extStats)
        );

        totals.inserted += stats.inserted;
        totals.updated += stats.updated;
        totals.unchanged += stats.unchanged;
        totals.newCandidates += stats.newCandidates;
        totals.changed += stats.changed;
        totals.duplicate += stats.duplicate;
        totals.deferred += stats.deferred;
        totals.dateRejected += stats.dateRejected;
        totals.ocrFailed += stats.ocrFailed;

      } catch (e) {
        totals.sourceErrors++;
        log_(
          name,
          'ERROR',
          found,
          stats.inserted,
          sourceErrorReason_(e, url)
        );
      }

      flushTracker_(tctx);
      P.setProperty(
        'SOURCE_CURSOR',
        String((i + 1) % sources.length)
      );
      visited++;
    }

    for (let k = visited; k < sources.length; k++) {
      const i = (cursor + k) % sources.length;
      const [name] = sources[i];

      log_(
        name,
        'DEFERRED',
        0,
        0,
        'Not visited: sync time budget exhausted after ' +
          visited + '/' + sources.length + ' sources; will resume next run'
      );
    }

    flushTracker_(tctx);

    log_(
      'SYSTEM',
      visited === sources.length ? 'SYNC' : 'PARTIAL',
      sources.length,
      totals.inserted,
      'Visited: ' + visited + '/' + sources.length +
        ' | Unvisited deferred: ' + (sources.length - visited) +
        ' | Inserted: ' + totals.inserted +
        ' | Updated: ' + totals.updated +
        ' | Published: ' + (totals.inserted + totals.updated) +
        ' | Previously processed: ' + totals.unchanged +
        ' | Newly discovered: ' + totals.newCandidates +
        ' | Changed/revised: ' + totals.changed +
        ' | Duplicate rejections: ' + totals.duplicate +
        ' | Deferred: ' + totals.deferred +
        ' | OCR failures: ' + totals.ocrFailed +
        ' | Date rejections: ' + totals.dateRejected +
        ' | Source errors: ' + totals.sourceErrors +
        ' | PDF cutoff: ' + pdfCutoffDate_()
    );

  } finally {
    lock.releaseLock();
  }
}


/* =========================================================
   14. OSMANIA UNIVERSITY SESSION HANDLER
========================================================= */

function ouState_(response, old = '') {

  if (response.getResponseCode() !== 200) {

    throw Error(

      'OU HTTP ' +
      response.getResponseCode()

    );
  }

  const html = response.getContentText();

  const fields = {};

  const jar = {};


  function cookie(value) {

    const i = value.indexOf('=');

    if (i > 0) {

      jar[value.slice(0, i).trim()] =

        value.slice(i + 1).trim();
    }
  }


  old.split(';').forEach(cookie);

  const headers = response.getAllHeaders();

  Object.keys(headers)

    .filter(
      k => k.toLowerCase() === 'set-cookie'
    )

    .forEach(k =>

      [].concat(headers[k])

        .forEach(x =>
          cookie(x.split(';')[0])
        )
    );

  for (

    const tag of html.match(
      /<input\b[^>]*>/gi
    ) || []

  ) {

    const attrs = {};

    for (

      const m of tag.matchAll(

        /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g

      )

    ) {

      attrs[m[1].toLowerCase()] =

        decode_(m[2] ?? m[3]);
    }

    if (

      attrs.type === 'hidden' &&

      attrs.name

    ) {

      fields[attrs.name] =

        attrs.value || '';
    }
  }

  if (

    !fields.__VIEWSTATE ||

    !fields.__EVENTVALIDATION

  ) {

    throw Error('OU state missing');
  }

  return {

    html,

    fields,

    cookies: Object.keys(jar)

      .map(k => k + '=' + jar[k])

      .join('; ')
  };
}


/* =========================================================
   15. OU POSTBACK
========================================================= */

function ouPost_(page, target, argument) {

  const fields = {

    ...page.fields,

    __EVENTTARGET: target,

    __EVENTARGUMENT: argument
  };

  const headers = {

    Referer: OU_URL,

    Origin: 'http://www.ouexams.in',

    Accept: '*/*',

    'Cache-Control': 'no-cache'
  };

  if (page.cookies) {

    headers.Cookie = page.cookies;
  }

  return UrlFetchApp.fetch(OU_URL, {

    method: 'post',

    payload: Object.keys(fields)

      .map(k =>

        encodeURIComponent(k) + '=' +

        encodeURIComponent(fields[k])

      ).join('&'),

    headers,

    contentType:
      'application/x-www-form-urlencoded',

    muteHttpExceptions: true,

    followRedirects: false
  });
}


/* =========================================================
   16. OU NOTIFICATION EXTRACTOR
========================================================= */

function ouRows_(page) {

  const out = [];

  for (

    const row of page.html.match(

      /<tr\b[^>]*>[\s\S]*?<\/tr>/gi

    ) || []

  ) {

    const cells = [

      ...row.matchAll(

        /<td\b[^>]*>([\s\S]*?)<\/td>/gi

      )
    ];

    if (cells.length !== 2) {

      continue;
    }

    const title = clean_(cells[0][1]);

    const published = date_(

      clean_(cells[1][1])

    );

    const m = decode_(cells[0][1])

      .match(

        /__doPostBack\('([^']*lnkDownload)','([^']*)'\)/

      );

    if (m) {

      out.push({

        id: hash_(

          OU + '|' +

          title + '|' +

          published

        ),

        title,

        date: published,

        target: m[1],

        arg: m[2]
      });
    }
  }

  return out;
}


/* =========================================================
   17. OU PAGINATION
========================================================= */

function ouNext_(page, n) {

  const links = [

    ...decode_(page.html).matchAll(

      /__doPostBack\('([^']*GridView1)','Page\$([^']+)'\)/g

    )
  ];

  const m = links.find(

    x => x[2] === String(n + 1)

  ) || links.find(

    x => x[2] === 'Next'

  );

  if (!m) {

    if (

      links.some(

        x => /^\d+$/.test(x[2]) && +x[2] > n

      )

    ) {

      throw Error(

        'OU pagination gap at ' + n

      );
    }

    return null;
  }

  const next = ouState_(

    ouPost_(

      page,

      m[1],

      'Page$' + m[2]

    ),

    page.cookies
  );

  if (

    ouRows_(next)[0]?.id ===

    ouRows_(page)[0]?.id

  ) {

    throw Error('OU pagination repeated');
  }

  return next;
}


/* =========================================================
   18. OU CONTINUATION TRIGGERS
========================================================= */

function scheduleOU_() {
  const triggers = ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'continueOU');

  // A one-time trigger may remain listed after it has expired.
  // Replace it so pending OU work can always continue.
  triggers.forEach(t => ScriptApp.deleteTrigger(t));

  try {
    ScriptApp.newTrigger('continueOU')
      .timeBased()
      .after(60000)
      .create();
  } catch (e) {
    console.log('OU continuation trigger error: ' + e.message);
  }
}


function continueOU() {

  ScriptApp.getProjectTriggers()

    .filter(

      t => t.getHandlerFunction() === 'continueOU'

    )

    .forEach(

      t => ScriptApp.deleteTrigger(t)

    );

  syncOU();
}


/* =========================================================
   19. OU PDF SYNCHRONIZATION
========================================================= */

function syncOU() {

  const lock = LockService.getScriptLock();

  if (!lock.tryLock(1000)) {
    scheduleOU_();
    return;
  }

  const start = Date.now();

  let found = 0;
  let added = 0;
  let updated = 0;
  let unchanged = 0;
  let skipped = 0;
  let expired = 0;
  let dateRejected = 0;
  let duplicate = 0;
  let ocrFailed = 0;
  let deferred = 0;
  let pages = 0;
  let budgetHit = false;
  let tctx = null;

  const reasons = {};
  const bump = key => {
    reasons[key] = (reasons[key] || 0) + 1;
  };

  try {
    P.deleteProperty('OU_PAGE');
    P.deleteProperty('OU_OFFSET');

    const db = db_();
    const enabled = rows_(
      db.getSheetByName('Universities')
    ).some(
      r => r[0] === OU &&
        /^(true|yes|1)$/i.test(r[2])
    );

    if (!enabled) return;

    const sheet = db.getSheetByName('Notifications');

    cleanup_(sheet);
    trimLogs_();

    const index = index_(sheet);
    const titles = titleIndex_(sheet);
    const pending = db.getSheetByName('Pending Dates');
    const pendingMap = new Map(
      rows_(pending).map(r => [r[0], r])
    );

    const tracker = trackerSheet_();
    tctx = {
      sheet: tracker,
      map: trackerIndex_(tracker),
      newRows: [],
      dirty: new Map()
    };

    const folder = DriveApp.getFolderById(
      P.getProperty('OU_FOLDER')
    );

    let page = ouState_(
      UrlFetchApp.fetch(OU_URL, {
        muteHttpExceptions: true,
        followRedirects: true
      })
    );

    let n = 1;
    let count = 0;

    while (page) {
      pages++;
      const items = ouRows_(page);

      if (!items.length) {
        throw Error('OU no rows on page ' + n);
      }

      found += items.length;

      if (
        items.every(
          x => validISODate_(x.date) && x.date < cutoffDate_()
        )
      ) {
        bump('PAGE_OLDER_THAN_RETENTION');
        break;
      }

      for (let j = 0; j < items.length; j++) {
        const x = items[j];

        const exp = x.date ? expiryReason_(x.date) : '';

        if (exp) {
          skipped++;
          dateRejected++;
          bump(exp);
          continue;
        }

        const old =
          index.get(x.id) ||
          index.get(
            hash_(
              OU + '|' +
              normalizeTitle_(x.title) + '|' +
              x.date
            )
          );

        if (
          old &&
          /https:\/\/drive\.google\.com\/file\/d\//.test(
            old.row[7]
          )
        ) {
          unchanged++;
          bump('PREVIOUSLY_PROCESSED');
          trackCandidate_(
            tctx, OU, x, 'PROCESSED', 'PREVIOUSLY_PROCESSED',
            {
              id: x.id,
              published: old.row[6],
              dateSource: old.row[11]
            }
          );
          continue;
        }

        const tprev = tctx.map.get(x.id);
        if (
          tprev &&
          tprev.row[11] &&
          Date.parse(tprev.row[11]) > Date.now()
        ) {
          deferred++;
          bump('RETRY_COOLDOWN');
          continue;
        }

        if (
          count >= CONFIG.OU_BATCH_SIZE ||
          Date.now() - start > CONFIG.SYNC_BUDGET_MS
        ) {
          budgetHit = true;
          deferred++;
          bump('OU_BATCH_OR_TIME_DEFERRED');
          break;
        }

        count++;

        try {
          const files = folder.getFilesByName(
            x.id + '.pdf'
          );

          let file;

          if (files.hasNext()) {
            file = files.next();
          } else {
            const response = ouPost_(
              page,
              x.target,
              x.arg
            );

            const blob = response.getBlob();
            const signature = String.fromCharCode(
              ...blob.getBytes().slice(0, 5)
            );

            if (
              response.getResponseCode() !== 200 ||
              signature !== '%PDF-'
            ) {
              throw Error(
                'Invalid PDF HTTP ' +
                response.getResponseCode()
              );
            }

            file = folder.createFile(
              blob.setContentType('application/pdf')
                .setName(x.id + '.pdf')
            );
          }

          x.url = file.getUrl();
          x.dateSource = x.date ? 'website' : '';
          x.category = 'University';

          if (!x.date) {
            const key = canonicalId_(OU, x.url, x.title);
            const prev = pendingMap.get(key);

            if (
              prev &&
              ['OUTSIDE_RETENTION', 'OUTSIDE_PDF_BACKFILL']
                .includes(prev[5])
            ) {
              deferred++;
              bump('PENDING_COOLDOWN');
              continue;
            }

            if (Date.now() - start > CONFIG.SYNC_BUDGET_MS) {
              budgetHit = true;
              deferred++;
              bump('TIME_BUDGET_DEFERRED');
              break;
            }

            const attempts = (tprev ? (Number(tprev.row[10]) || 0) : 0) + 1;
            const resolved = resolveDate_(
              OU,
              x,
              OU_URL,
              file.getBlob()
            );

            if (!x.date) {
              ocrFailed++;
              bump('OCR_FAILED');
              bump('OCR_FAILED_' + ocrReasonKey_(resolved));
              trackCandidate_(
                tctx,
                OU,
                x,
                'OCR_FAILED',
                resolved || 'OCR_NO_ISSUE_DATE',
                {
                  id: x.id,
                  attempts,
                  nextAttempt: nextAttemptAfter_(attempts)
                }
              );
              continue;
            }

            x.dateSource = 'pdf_issue';
          }

          const exp2 = expiryReason_(x.date);

          if (exp2) {
            dateRejected++;
            bump(exp2);
            if (
              exp2 === 'OUTSIDE_RETENTION' ||
              exp2 === 'FUTURE_DATE'
            ) {
              pendingDate_(OU, x, OU_URL, exp2);
            }
            trackCandidate_(
              tctx,
              OU,
              x,
              'REJECTED',
              exp2,
              { id: x.id }
            );
            continue;
          }

          if (
            x.dateSource === 'pdf_issue' &&
            x.date < pdfCutoffDate_()
          ) {
            dateRejected++;
            bump('OUTSIDE_PDF_BACKFILL');
            pendingDate_(OU, x, OU_URL, 'OUTSIDE_PDF_BACKFILL');
            trackCandidate_(
              tctx,
              OU,
              x,
              'REJECTED',
              'OUTSIDE_PDF_BACKFILL',
              { id: x.id }
            );
            continue;
          }

          const result = store_(
            sheet,
            index,
            OU,
            x,
            OU_URL,
            titles
          );

          if (result === 'inserted') {
            added++;
            bump('INSERTED');
            trackCandidate_(
              tctx,
              OU,
              x,
              'PUBLISHED',
              'INSERTED',
              {
                id: x.id,
                published: x.date,
                dateSource: x.dateSource
              }
            );
          } else if (result === 'updated') {
            updated++;
            bump('UPDATED');
            trackCandidate_(
              tctx,
              OU,
              x,
              'UPDATED',
              'UPDATED',
              {
                id: x.id,
                published: x.date,
                dateSource: x.dateSource
              }
            );
          } else if (result === 'duplicate') {
            duplicate++;
            const dupReason = x.duplicateReason || 'DUPLICATE';
            bump(dupReason);
            trackCandidate_(
              tctx,
              OU,
              x,
              'REJECTED',
              dupReason,
              { id: x.id }
            );
          } else {
            expired++;
            bump('EXPIRED_IN_STORE');
          }

        } catch (e) {
          log_(
            OU,
            'ERROR',
            1,
            0,
            x.title + ': ' + e.message
          );
          bump('ROW_ERROR');
        }

        if (!old) Utilities.sleep(350);
      }

      if (budgetHit) break;

      if (Date.now() - start > CONFIG.SYNC_BUDGET_MS) {
        budgetHit = true;
        deferred++;
        bump('TIME_BUDGET_DEFERRED');
        break;
      }

      const next = ouNext_(page, n);

      if (!next) break;

      page = next;
      n++;
    }

    const reasonText = Object.keys(reasons)
      .sort()
      .map(k => k + '=' + reasons[k])
      .join(', ') || 'none';

    log_(
      OU,
      budgetHit ? 'PARTIAL' : 'OK',
      found,
      added,
      'Inserted: ' + added +
        ' | Updated: ' + updated +
        ' | Published: ' + (added + updated) +
        ' | Previously processed: ' + unchanged +
        ' | Duplicate rejections: ' + duplicate +
        ' | Expired: ' + expired +
        ' | Date rejections: ' + dateRejected +
        ' | Deferred: ' + deferred +
        ' | OCR failures: ' + ocrFailed +
        ' | Pages: ' + pages +
        ' | Reasons: ' + reasonText +
        ' | PDF cutoff: ' + pdfCutoffDate_()
    );

    if (budgetHit) scheduleOU_();

  } catch (e) {
    log_(
      OU,
      'ERROR',
      found,
      added,
      sourceErrorReason_(e, OU_URL)
    );
  } finally {
    if (tctx) flushTracker_(tctx);
    lock.releaseLock();
  }
}


/* =========================================================
   20. JSON DATA API
========================================================= */

function getData() {

  const db = db_();

  const unique = new Map();

  const records = rows_(

    db.getSheetByName('Notifications')

  );

  // Defensive deduplication at API level.

  records.forEach(row => {

    const key = duplicateKey_(row);

    if (!unique.has(key)) {

      unique.set(key, row.slice());

    } else {

      const existing = unique.get(key);

      if (

        validISODate_(row[6]) &&

        !validISODate_(existing[6])

      ) {

        existing[6] = row[6];
      }

      if (row[10] > existing[10]) {

        existing[7] = row[7];

        existing[10] = row[10];
      }
    }
  });

  const output = [...unique.values()]

    .filter(row => !isExpired_(row[6]))

    .map(row => {

      const x = Object.fromEntries(

        HEAD.map(

          (h, i) => [h, row[i]]

        )
      );

      const inferred = x.published.startsWith('~')

        ? x.published.slice(1)

        : (

            !x.published &&

            x.university === 'Kakatiya University'

              ? period_(x.title)

              : ''
          );

      x.examPeriod = inferred;

      if (inferred) {

        x.published = '';
      }

      x.sortDate =

        x.published || inferred;

      return x;
    });

  output.sort(

    (a, b) =>

      b.sortDate.localeCompare(a.sortDate) ||

      b.firstSeen.localeCompare(a.firstSeen)

  );

  return {

    records: output,

    logs: rows_(

      db.getSheetByName('Sync Logs')

    ).slice(-30).reverse(),

    universities: rows_(

      db.getSheetByName('Universities')

    ).filter(

      r => /^(true|yes|1)$/i.test(r[2])

    ).map(r => r[0])
  };
}


/* =========================================================
   21. WEB APP
========================================================= */

function doGet(e) {

  if (

    e &&

    e.parameter &&

    e.parameter.format === 'json'

  ) {

    return ContentService

      .createTextOutput(

        JSON.stringify(getData())

      )

      .setMimeType(

        ContentService.MimeType.JSON

      );
  }

  return HtmlService

    .createHtmlOutputFromFile('Index')

    .setTitle('ExamFetchX')

    .addMetaTag(

      'viewport',

      'width=device-width, initial-scale=1'

    );
}


/* =========================================================
   22. SYSTEM STATUS
========================================================= */

function systemStatus() {

  const data = getData();

  const status = {

    system: 'ExamFetchX V3',

    today: today_(),

    retentionCutoff: cutoffDate_(),

    retentionYears: CONFIG.RETENTION_YEARS,

    syncMinutes: CONFIG.SYNC_MINUTES,

    totalNotifications: data.records.length,

    confirmedDates: data.records.filter(

      x => !!x.published

    ).length,

    inferredDates: data.records.filter(

      x => !!x.examPeriod

    ).length,

    unknownDates: data.records.filter(

      x => !x.published && !x.examPeriod

    ).length,

    universities: data.universities,

    triggers: ScriptApp.getProjectTriggers()

      .map(t => t.getHandlerFunction())
  };

  console.log(

    JSON.stringify(status, null, 2)

  );

  return status;
}


/* =========================================================
   23. RESET OU PAGINATION
========================================================= */

function resetOUProgress() {

  const lock = LockService.getScriptLock();

  lock.waitLock(30000);

  try {

    P.deleteProperty('OU_PAGE');

    P.deleteProperty('OU_OFFSET');

    ScriptApp.getProjectTriggers()

      .filter(

        t => t.getHandlerFunction() === 'continueOU'

      )

      .forEach(

        t => ScriptApp.deleteTrigger(t)

      );

    console.log('OU pagination reset.');

  } finally {

    lock.releaseLock();
  }
}

// Advanced Drive service (v3) required. Temporary OCR documents are trashed.
function pendingDate_(name,x,source,reason) {
 const sh=db_().getSheetByName('Pending Dates');
 const id=canonicalId_(name,x.url,x.title);
 const row=[id,name,x.title,x.url,source,reason,new Date().toISOString()].map(safe_);
 const hit=sh.getRange(1,1,sh.getLastRow(),1).createTextFinder(id).matchEntireCell(true).findNext();
 if(hit) sh.getRange(hit.getRow(),1,1,row.length).setValues([row]); else sh.appendRow(row);
}
function extractIssueDate_(text){
 const s=String(text||'').replace(/\r/g,'\n').replace(/(\d)([oO])(\d)/g,'$10$3');
 const token='(\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{2,4}|\\d{1,2}(?:st|nd|rd|th)?\\s+[A-Za-z]+,?\\s+20\\d{2}|[A-Za-z]+\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+20\\d{2})';
 const strongLabels=['date of issue','issued on','notice date','notification date','dated'];
 const all=[];
 function collect(re,kind){
  for(const m of s.matchAll(re)){
   const before=s.slice(Math.max(0,m.index-45),m.index);
   if(/\b(?:last|due|closing|submission|deadline|exam(?:ination)?|from|to|on|w\.e\.f|with effect from)\b[\s:.\-]*(?:date)?\s*$/i.test(before)) continue;
   const iso=issueDate_(m[1]);
   if(!iso) continue;
   const after=s.slice(m.index+m[0].length, m.index+m[0].length+35);
   if(/^\s*(?:is|shall be|will be)?\s*(?:extended|revised|postponed|changed|till|upto|up to)/i.test(after)) continue;
   all.push({date:iso,kind,index:m.index});
  }
 }
 collect(new RegExp('(?:^|\\n|\\s)(?:date of issue|issued on|notice date|notification date|dated|dt\\.?)\\s*[:.;\\-]?\\s*'+token,'gi'),'strong');
 collect(new RegExp('(?:^|\\n|\\s)(?:date|dt)\\s*[:.;\\-]\\s*'+token,'gi'),'generic');
 if(!all.length) return {date:'',reason:'OCR_NO_ISSUE_DATE'};
 const strong=all.filter(x=>x.kind==='strong');
 const pool=strong.length?strong:all;
 const dates=[...new Set(pool.map(x=>x.date))];
 if(dates.length===1) return {date:dates[0],reason:''};
 return {date:'',reason:'OCR_AMBIGUOUS_ISSUE_DATE: '+dates.join(', ')};
}
function resolveDate_(name,x,source,blob) {
 let doc;
 let failure='OCR_NO_ISSUE_DATE';
 try {
  if(!blob){
   const fetchUrl=String(x.url||'').replace(/ /g,'%20');
   const res=UrlFetchApp.fetch(fetchUrl,{muteHttpExceptions:true,followRedirects:true});
   if(res.getResponseCode()!==200) throw Error('PDF HTTP '+res.getResponseCode());
   blob=res.getBlob();
  }
  const bytes=blob.getBytes();
  if(String.fromCharCode(...bytes.slice(0,5))!=='%PDF-') throw Error('Not a direct PDF');
  doc=Drive.Files.create({name:'ExamFetchX temporary OCR',mimeType:'application/vnd.google-apps.document'},blob.setContentType('application/pdf'),{ocrLanguage:'en',fields:'id'});
  const gdoc=DocumentApp.openById(doc.id);
  const parts=[
   gdoc.getHeader()?gdoc.getHeader().getText():'',
   gdoc.getBody().getText(),
   gdoc.getFooter()?gdoc.getFooter().getText():''
  ].filter(Boolean);
  const text=parts.join('\n');
  const found=extractIssueDate_(text);
  if(!found.date) throw Error(found.reason||'Missing or ambiguous issue date');
  x.date=found.date; x.issueDate=found.date; x.dateSource='pdf_issue';
  return '';
 } catch(e){
  failure=String(e&&e.message?e.message:e);
  x.date='';
  pendingDate_(name,x,source,failure);
  return failure;
 } finally {
  if(doc) try{DriveApp.getFileById(doc.id).setTrashed(true);}catch(e){console.log(e.message);}
 }
}
function issueDate_(s){
 s=s.replace(/(\d)(st|nd|rd|th)\b/gi,'$1').replace(/([./-]\d{1,2}[./-])(\d{2})$/,'$120$2');
 const numeric=date_(s); if(numeric)return numeric;
 let m=String(s||'').trim().match(/^(\d{1,2})\s+([A-Za-z]+),?\s+(20\d{2})$/);
 if(m){const mon='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(m[2].slice(0,3).toLowerCase())+1;return mon?date_(m[1]+'/'+mon+'/'+m[3]):'';}
 m=String(s||'').trim().match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(20\d{2})$/);
 if(m){const mon='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(m[1].slice(0,3).toLowerCase())+1;return mon?date_(m[2]+'/'+mon+'/'+m[3]):'';}
 return '';
}
