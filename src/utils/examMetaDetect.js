// src/utils/examMetaDetect.js
// Detect import metadata (type, category, subject, duration, marking, free) from a
// paper file name or from the first pages of its PDF. Everything it returns is a
// suggestion only: the admin form stays fully editable.

const CATEGORY_RULES = [
  [/\bCommon\s+Post\s+Graduate\s+Entrance\s+Tests?\b/i, 'CPGET'],
  [/\bCPGET\b/i, 'CPGET'],
  [/\bICET\b/i, 'ICET'],
  [/\bTS\s?PGECET\b|\bPGECET\b/i, 'PGECET'],
  [/\bTS\s?EAMCET\b|\bAP\s?EAMCET\b|\bEAMCET\b/i, 'EAMCET'],
  [/\bTSPSC\b/i, 'TSPSC'],
  [/\bAPPSC\b/i, 'APPSC'],
  [/\bSSC\b|\bCGL\b|\bCHSL\b|\bMTS\b/i, 'SSC'],
  [/\bRRB\b|\bNTPC\b/i, 'RRB'],
  [/\bNEET\b/i, 'NEET'],
  [/\bJEE\b/i, 'JEE'],
  [/\bUPSC\b|\bIAS\b/i, 'UPSC'],
  [/\bB\.?\s?Ed\b/i, 'B.Ed'],
  [/\bBANK\s?(?:PO|CLERK|EXAM)\b/i, 'Banking']
];

// Longest names first so "Political Science" wins over a generic "Science".
const SUBJECTS = [
  'Nutrition & Dietetics',
  'Nutrition and Dietetics',
  'Nutrition n Dietetics',
  'Political Science',
  'Public Administration',
  'Environmental Science',
  'Forensic Science',
  'Library Science',
  'Physical Education',
  'Mass Communication',
  'Information Technology',
  'Computer Science',
  'Data Science',
  'Food Science',
  'Home Science',
  'Biochemistry',
  'Biotechnology',
  'Microbiology',
  'Mathematics',
  'Statistics',
  'Psychology',
  'Sociology',
  'Geography',
  'Economics',
  'Commerce',
  'Management',
  'Chemistry',
  'Physics',
  'Zoology',
  'Botany',
  'History',
  'English',
  'Sanskrit',
  'Telugu',
  'Hindi',
  'Urdu',
  'Education',
  'Pharmacy',
  'Journalism',
  'Social Work',
  'Law'
];

const compact = (value) => String(value ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function pickCategory(value) {
  const text = compact(value);
  if (!text) return '';
  for (const [pattern, name] of CATEGORY_RULES) {
    if (pattern.test(text)) return name;
  }
  return '';
}

function pickSubject(value) {
  const text = compact(value);
  if (!text) return '';
  for (const subject of SUBJECTS) {
    const pattern = new RegExp('(^|[^a-z])' + escapeRegex(subject) + '(?![a-z])', 'i');
    if (pattern.test(text)) return subject;
  }
  return '';
}

function cleanTitle(fileName) {
  return compact(String(fileName || '').replace(/\.[^.]+$/, '').replace(/[_]+/g, ' '));
}

function clampMinutes(value) {
  const minutes = Number(value);
  if (!Number.isFinite(minutes) || minutes < 5 || minutes > 360) return null;
  return Math.round(minutes);
}

export function parseDurationMinutes(value) {
  const text = compact(value);
  if (!text) return null;

  const hours = text.match(/(?:duration|time allowed|total time|exam time)?[^.\n]{0,40}?\b(\d{1,2})\s*hours?(?:\s*(?:and)?\s*(\d{1,2})\s*(?:minutes?|mins?))?/i);
  if (hours) {
    const total = Number(hours[1]) * 60 + Number(hours[2] || 0);
    const minutes = clampMinutes(total);
    if (minutes) return minutes;
  }

  const minutes = text.match(/(?:duration|time allowed|total time|exam time)[^.\n]{0,40}?\b(\d{1,3})\s*(?:minutes?|mins?)\b/i)
    || text.match(/\b(\d{1,3})\s*(?:minutes?|mins?)\b/i);
  if (minutes) return clampMinutes(minutes[1]);

  // Real exam PDFs often print a bare number, e.g. "Duration : 90" (minutes).
  const bare = text.match(/(?:duration|time allowed|total time|exam time)\s*[:-]?\s*(\d{1,3})\b/i);
  return bare ? clampMinutes(bare[1]) : null;
}

function fractionValue(raw) {
  const text = compact(raw);
  if (!text) return null;
  const fraction = text.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (fraction) {
    const numerator = Number(fraction[1]);
    const denominator = Number(fraction[2]);
    if (!denominator) return null;
    return Number((numerator / denominator).toFixed(2));
  }
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

export function parseMarkingText(value) {
  const text = compact(value);
  const result = {};
  if (!text) return result;

  const positivePatterns = [
    /(?:correct|right)\s+marks?\s*[:-]?\s*\+?([\d.]+)/i,
    /(?:each|every)\s+question\s+carries?\s+([\d.]+)/i,
    /([\d.]+)\s*marks?\s*(?:for|per)\s*(?:each\s+)?correct/i,
    /([\d.]+)\s*marks?\s*(?:will\s+be\s+)?(?:awarded|given)\s*(?:for|to)?\s*(?:each\s+)?correct/i,
    /correct\s+answer[^.]{0,24}?([\d.]+)\s*marks?/i,
    /maximum\s+marks?[^.]{0,20}?\+\s*([\d.]+)/i
  ];
  for (const pattern of positivePatterns) {
    const match = text.match(pattern);
    const score = match ? fractionValue(match[1]) : null;
    if (score != null && score > 0 && score <= 20) {
      result.positiveMark = score;
      break;
    }
  }

  if (/no\s+negative\s+marking|negative\s+marking\s*(?:is\s*)?(?:not\s+applicable|nil|zero)/i.test(text)) {
    result.negativeMark = 0;
  } else {
    const negativePatterns = [
      /(?:wrong|incorrect)\s+marks?\s*[:-]?\s*(-?[\d.]+)/i,
      /([\d.]+)\s*\/\s*(\d+)\s*negative\s*marking/i,
      /([\d.]+)\s*negative\s*marking/i,
      /([\d.]+)\s*marks?\s*(?:will\s+be\s+)?deducted/i,
      /negative\s+marking[^.]{0,32}?([\d.]+)\s*(?:\/\s*(\d+))?/i,
      /([\d.]+)\s*marks?\s*negative/i,
      /-\s*([\d.]+)\s*marks?/i
    ];
    for (const pattern of negativePatterns) {
      const match = text.match(pattern);
      if (!match) continue;
      const raw = fractionValue(match[2] ? `${match[1]}/${match[2]}` : match[1]);
      const score = raw == null ? null : Math.abs(raw);
      if (score != null && score >= 0 && score <= 10) {
        result.negativeMark = score;
        break;
      }
    }
  }

  return result;
}

function pickKind(value) {
  const text = compact(value);
  if (/\bquiz\b|\btopic\b|\btopics\b|\bpractice\s+set\b/i.test(text)) return 'quiz';
  if (/\bmock\b|\bmodel\b|\bquestion\s+paper\b|\bprevious\b|\bshift\b|\bpaper\b/i.test(text)) return 'mock';
  return '';
}

/**
 * Suggest import metadata from a file name (and optionally PDF text).
 * Only detected values are returned, so the caller can merge without wiping
 * anything the admin already typed.
 */
export function detectExamMeta({ fileName = '', text = '' } = {}) {
  const name = cleanTitle(fileName);
  const body = compact(text);
  const source = [name, body].filter(Boolean).join(' \n ');
  const meta = {};
  const fields = [];

  const kind = pickKind(name) || pickKind(body.slice(0, 600));
  if (kind) {
    meta.kind = kind;
    fields.push('Type');
  }

  const category = pickCategory(name) || pickCategory(body);
  if (category) {
    meta.category = category;
    fields.push('Category');
  }

  const subCategory = pickSubject(name) || pickSubject(body.slice(0, 1200));
  if (subCategory) {
    meta.subCategory = subCategory;
    fields.push('Sub-Category');
  }

  const duration = parseDurationMinutes(body) || parseDurationMinutes(name);
  if (duration) {
    meta.durationMinutes = duration;
    fields.push('Duration');
  }

  const marking = parseMarkingText(body) || parseMarkingText(name);
  if (marking.positiveMark != null) {
    meta.positiveMark = marking.positiveMark;
    fields.push('+Marks');
  }
  if (marking.negativeMark != null) {
    meta.negativeMark = marking.negativeMark;
    fields.push('-Neg');
  }

  if (/\bfree\b|\bsample\b|\bdemo\b/i.test(name)) {
    meta.free = true;
    fields.push('Free Paper');
  } else if (/\bpremium\b|\bpaid\b/i.test(name)) {
    meta.free = false;
    fields.push('Free Paper');
  }

  return { meta, fields, title: name, source };
}

export default detectExamMeta;
