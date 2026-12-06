// examenginex/quality-audit.js
// Deterministic Legacy Question Quality Audit.
//
// It never edits imported content. It inspects questions (the migrated draft shape
// produced by legacy.js / the admin importer) and reports reproducible findings plus
// source-backed repair proposals that a human must approve.
//
// Usage:
//   node examenginex/quality-audit.js <snapshot-directory> [--out <report.json>]
//
// Exit code is 1 when any error-severity finding exists, 0 otherwise.

import {readFile, readdir, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {normalizeLegacyPaper} from './legacy.js';

export const AUDIT_VERSION = '2026-12-06.1';

const DATE_CUE = /\b(when|date|dates|year|initiated|established|founded|instituted|came into force|enacted|passed|born|launched|started|commenced|introduced|signed|adopted|implemented)\b/i;
const VISUAL_CUE = /\b(figure|fig\.|diagram|graph|chart|table shown|shown below|given below|image|picture|observe the following|in the following reaction|following reaction)\b/i;
const PLACEHOLDER = /^(n\/?a|none|nil|-|--|—|\.|x|\?|not (?:given|applicable))$/i;

export function normalizeOptionText(value) {
  return String(value ?? '')
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Excel stores dates as days since 1899-12-30; recover the intended day. */
export function excelSerialToIsoDate(serial) {
  const value = Number(serial);
  if (!Number.isFinite(value) || value < 1 || value > 100000) return null;
  const millis = Date.UTC(1899, 11, 30) + Math.round(value) * 86400000;
  return new Date(millis).toISOString().slice(0, 10);
}

function finding(code, severity, question, extra = {}) {
  return {
    code,
    severity,
    questionId: question?.id ? String(question.id) : null,
    ...extra
  };
}

function questionText(question) {
  return typeof question?.text === 'string' ? question.text : '';
}

function optionsOf(question) {
  if (!Array.isArray(question?.options)) return [];
  return question.options.map((option) => ({
    id: String(option?.id ?? ''),
    text: typeof option?.text === 'string' ? option.text : '',
    asset: option?.asset || option?.image || null
  }));
}

function looksNumericOnly(text) {
  return /^\d{1,7}(?:\.\d+)?$/.test(String(text).trim());
}

function inExcelSerialRange(text) {
  const value = Number(String(text).trim());
  return Number.isFinite(value) && value >= 20000 && value <= 70000;
}

/** Audit a single question and return findings (never mutates input). */
export function auditQuestion(question, {expectedOptions = 4, paperId = null, position = null} = {}) {
  const findings = [];
  const text = questionText(question);
  const options = optionsOf(question);
  const where = {paperId, position};

  if (!text.trim()) {
    findings.push(finding('MISSING_QUESTION_TEXT', 'error', question, where));
  }

  if (options.length === 0) {
    findings.push(finding('MISSING_OPTIONS', 'error', question, where));
  } else if (options.length < 2) {
    findings.push(finding('TOO_FEW_OPTIONS', 'error', question, {...where, optionCount: options.length}));
  } else if (expectedOptions && options.length < expectedOptions) {
    findings.push(finding('FEWER_OPTIONS_THAN_EXPECTED', 'warning', question, {...where, optionCount: options.length, expectedOptions}));
  }

  const emptyOptions = options.filter((option) => !option.text.trim() && !option.asset);
  if (emptyOptions.length) {
    findings.push(finding('EMPTY_OPTION_TEXT', 'error', question, {...where, optionIds: emptyOptions.map((option) => option.id)}));
  }

  const seen = new Map();
  const duplicates = [];
  for (const option of options) {
    const key = normalizeOptionText(option.text);
    if (!key) continue;
    if (seen.has(key)) {
      duplicates.push([seen.get(key), option.id]);
    } else {
      seen.set(key, option.id);
    }
  }
  if (duplicates.length) {
    findings.push(finding('DUPLICATE_OPTIONS', 'error', question, {...where, optionPairs: duplicates}));
  }

  const correct = String(question?.correctOptionId ?? question?.proposedCorrectOptionId ?? '');
  if (!correct) {
    findings.push(finding('MISSING_CORRECT_OPTION', 'error', question, where));
  } else if (!options.some((option) => option.id === correct)) {
    findings.push(finding('INVALID_CORRECT_OPTION', 'error', question, {...where, correctOptionId: correct}));
  } else {
    const correctOption = options.find((option) => option.id === correct);
    if (correctOption && !correctOption.text.trim() && !correctOption.asset) {
      findings.push(finding('CORRECT_OPTION_EMPTY', 'error', question, {...where, correctOptionId: correct}));
    }
  }

  const placeholderOptions = options.filter((option) => PLACEHOLDER.test(option.text.trim()));
  if (placeholderOptions.length) {
    findings.push(finding('PLACEHOLDER_OPTION_TEXT', 'warning', question, {...where, optionIds: placeholderOptions.map((option) => option.id)}));
  }

  // --- Spreadsheet date conversion corruption -------------------------------
  const numericOptions = options.filter((option) => looksNumericOnly(option.text));
  const serialOptions = numericOptions.filter((option) => inExcelSerialRange(option.text));
  if (serialOptions.length >= Math.max(2, Math.ceil(options.length / 2))) {
    const cue = DATE_CUE.test(text);
    const values = serialOptions.map((option) => Number(String(option.text).trim()));
    const narrowBand = values.length > 1 && (Math.max(...values) - Math.min(...values)) <= 120;
    if (cue) {
      const proposals = serialOptions.map((option) => ({
        optionId: option.id,
        raw: option.text,
        proposedText: excelSerialToIsoDate(option.text),
        requiresSourceReview: true
      }));
      findings.push(finding('EXCEL_DATE_SERIAL_OPTION', 'error', question, {
        ...where,
        evidence: 'date-sensitive question with numeric options in the Excel serial range',
        repair: {kind: 'proposal-only', proposals}
      }));
    } else if (narrowBand) {
      // e.g. CPGET Mathematics options such as "45691" where a fraction/expression
      // was converted by the spreadsheet. The intended value cannot be guessed safely.
      findings.push(finding('EXCEL_DATE_SERIAL_OPTION', 'error', question, {
        ...where,
        evidence: 'numeric-only clustered options in the Excel serial range; original mathematical options were likely converted by the spreadsheet',
        repair: {
          kind: 'review-only',
          note: 'Restore the original option expressions from the source paper; do not guess the missing mathematics.'
        }
      }));
    }
  }

  // --- Placeholder stems ----------------------------------------------------
  if (/^(question|ques|q)\s*[:.]?$/i.test(text.trim())) {
    findings.push(finding('PLACEHOLDER_QUESTION_TEXT', 'error', question, where));
  }

  // --- Mathematical / markup integrity -------------------------------------
  if ((text.match(/\$/g) || []).length % 2 !== 0) {
    findings.push(finding('UNBALANCED_MATH_DELIMITER', 'error', question, where));
  }
  const openParens = (text.match(/\(/g) || []).length;
  const closeParens = (text.match(/\)/g) || []).length;
  if (openParens !== closeParens) {
    findings.push(finding('UNBALANCED_PARENTHESES', 'warning', question, {...where, openParens, closeParens}));
  }
  const leftBraces = (text.match(/\{/g) || []).length;
  const rightBraces = (text.match(/\}/g) || []).length;
  if (leftBraces !== rightBraces) {
    findings.push(finding('UNBALANCED_BRACES', 'warning', question, {...where, leftBraces, rightBraces}));
  }
  if (/\uFFFD/.test(text) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) {
    findings.push(finding('CORRUPT_CHARACTERS', 'error', question, where));
  } else if (/(Ã|â€|ï¿½|Â[°©®])/.test(text)) {
    findings.push(finding('MOJIBAKE_TEXT', 'warning', question, where));
  }
  if (/(&nbsp;|&amp;|&lt;|&gt;|<br\s*\/?>|<[a-z]+>)/i.test(text)) {
    findings.push(finding('RAW_HTML_IN_TEXT', 'warning', question, where));
  }
  if (/\\frac\s*\{[^}]*\}\s*(?!\{)/.test(text) || /\\sqrt\s*\{[^}]*\}\s*(?!\{)/.test(text)) {
    findings.push(finding('INCOMPLETE_LATEX_EXPRESSION', 'warning', question, where));
  }

  // --- Diagram dependency ---------------------------------------------------
  const asset = question?.sourceAsset || null;
  if (asset) {
    if (typeof asset !== 'string' || !/^https:\/\//.test(asset)) {
      findings.push(finding('BROKEN_SOURCE_IMAGE_REFERENCE', 'error', question, {...where, asset}));
    }
  } else if (VISUAL_CUE.test(text) && options.some((option) => /^[A-D]$/i.test(option.text.trim()))) {
    findings.push(finding('IMAGE_DEPENDENT_WITHOUT_ASSET', 'warning', question, where));
  }

  return findings;
}

/** Audit a normalized paper object (legacy draft or imported draft). */
export function auditPaper(paper) {
  const questions = Array.isArray(paper?.questions) ? paper.questions : [];
  const expectedOptions = 4;
  const findings = [];

  const marking = paper?.scheme?.default || {};
  if (!Number.isFinite(Number(marking.correct)) || Number(marking.correct) < 0) {
    findings.push(finding('INVALID_MARKING_SCHEME', 'error', null, {paperId: paper?.paperId || null, field: 'correct'}));
  }
  if (!Number.isFinite(Number(marking.incorrect)) || Number(marking.incorrect) < 0) {
    findings.push(finding('INVALID_MARKING_SCHEME', 'error', null, {paperId: paper?.paperId || null, field: 'incorrect'}));
  }
  if (Number.isFinite(Number(paper?.expectedQuestions)) && Number(paper.expectedQuestions) !== questions.length) {
    findings.push(finding('QUESTION_COUNT_MISMATCH', 'error', null, {
      paperId: paper?.paperId || null,
      expectedQuestions: Number(paper.expectedQuestions),
      questionCount: questions.length
    }));
  }
  if (Number.isFinite(Number(paper?.sourceConfiguredQuestions)) &&
      Number(paper.sourceConfiguredQuestions) !== questions.length) {
    findings.push(finding('SOURCE_COUNT_MISMATCH', 'warning', null, {
      paperId: paper?.paperId || null,
      sourceConfiguredQuestions: Number(paper.sourceConfiguredQuestions),
      questionCount: questions.length
    }));
  }
  if (!Number.isFinite(Number(paper?.durationSeconds)) || Number(paper.durationSeconds) <= 0) {
    findings.push(finding('INVALID_DURATION', 'error', null, {paperId: paper?.paperId || null}));
  }

  const idSeen = new Map();
  const textSeen = new Map();
  questions.forEach((question, index) => {
    const position = index + 1;
    for (const item of auditQuestion(question, {expectedOptions, paperId: paper?.paperId || null, position})) {
      findings.push(item);
    }

    const id = String(question?.id ?? '');
    if (!id) {
      findings.push(finding('MISSING_QUESTION_ID', 'error', question, {paperId: paper?.paperId || null, position}));
    } else if (idSeen.has(id)) {
      findings.push(finding('DUPLICATE_QUESTION_ID', 'error', question, {
        paperId: paper?.paperId || null,
        position,
        firstPosition: idSeen.get(id)
      }));
    } else {
      idSeen.set(id, position);
    }

    const normalizedText = normalizeOptionText(questionText(question));
    if (normalizedText.length > 20) {
      if (textSeen.has(normalizedText)) {
        findings.push(finding('DUPLICATE_QUESTION_TEXT', 'warning', question, {
          paperId: paper?.paperId || null,
          position,
          firstPosition: textSeen.get(normalizedText)
        }));
      } else {
        textSeen.set(normalizedText, position);
      }
    }
  });

  const bySeverity = {error: 0, warning: 0, info: 0};
  for (const item of findings) bySeverity[item.severity] = (bySeverity[item.severity] || 0) + 1;

  return {
    auditVersion: AUDIT_VERSION,
    paperId: paper?.paperId || null,
    kind: paper?.kind || null,
    title: paper?.title || null,
    questionCount: questions.length,
    findings,
    bySeverity
  };
}

export function summarizeAudit(papers) {
  const codes = {};
  const severity = {error: 0, warning: 0, info: 0};
  const affected = new Set();
  let questionFindings = 0;
  for (const paper of papers) {
    if (paper.findings.length) affected.add(paper.paperId);
    for (const item of paper.findings) {
      codes[item.code] = (codes[item.code] || 0) + 1;
      severity[item.severity] = (severity[item.severity] || 0) + 1;
      if (item.questionId) questionFindings++;
    }
  }
  return {
    auditVersion: AUDIT_VERSION,
    papers: papers.length,
    questions: papers.reduce((sum, paper) => sum + paper.questionCount, 0),
    papersWithFindings: affected.size,
    questionFindings,
    findings: severity.error + severity.warning + severity.info,
    severity,
    codes: Object.fromEntries(Object.entries(codes).sort((a, b) => b[1] - a[1]))
  };
}

/** Audit every paper in a migrate.js snapshot directory. */
export async function auditSnapshotDirectory(directory) {
  const base = resolve(directory);
  const manifest = JSON.parse(await readFile(join(base, 'manifest.json'), 'utf8'));
  const entries = await readdir(base);
  const snapshotFiles = entries.filter((name) => /^(mock|quiz)-[a-f0-9]{24}\.json$/.test(name));
  const audited = [];
  const skipped = [];

  for (const entry of manifest.items || []) {
    if (!snapshotFiles.includes(entry.name)) {
      skipped.push({sourceId: entry.sourceId, reason: 'snapshot file missing'});
      continue;
    }
    try {
      const saved = JSON.parse(await readFile(join(base, entry.name), 'utf8'));
      const paper = normalizeLegacyPaper(saved.kind, saved.item, saved.payload);
      audited.push(auditPaper(paper));
    } catch (error) {
      skipped.push({sourceId: entry.sourceId, reason: String(error?.message || error).slice(0, 160)});
    }
  }
  for (const failure of manifest.failed || []) {
    skipped.push({sourceId: failure.sourceId, reason: 'legacy response unusable: ' + failure.reason});
  }

  audited.sort((a, b) => String(a.paperId).localeCompare(String(b.paperId)));
  return {
    generatedAt: new Date().toISOString(),
    auditVersion: AUDIT_VERSION,
    directory: base,
    summary: summarizeAudit(audited),
    skipped,
    papers: audited
  };
}

const isMain = process.argv[1] && import.meta.url === new URL('file://' + process.argv[1].replace(/\\/g, '/')).href;

if (isMain) {
  const directory = process.argv[2];
  if (!directory) {
    console.error('Usage: node examenginex/quality-audit.js <snapshot-directory> [--out <report.json>]');
    process.exit(2);
  }
  const outIndex = process.argv.indexOf('--out');
  const outFile = outIndex > 0 ? process.argv[outIndex + 1] : null;

  const report = await auditSnapshotDirectory(directory);
  if (outFile) await writeFile(outFile, JSON.stringify(report, null, 2));

  const topCodes = Object.entries(report.summary.codes).slice(0, 12)
    .map(([code, count]) => `${code}=${count}`).join(' ');
  console.log(JSON.stringify({
    papers: report.summary.papers,
    questions: report.summary.questions,
    papersWithFindings: report.summary.papersWithFindings,
    errors: report.summary.severity.error,
    warnings: report.summary.severity.warning,
    skipped: report.skipped.length,
    codes: report.summary.codes,
    report: outFile || null
  }, null, 2));
  if (!outFile) console.log('top codes:', topCodes);
  process.exitCode = report.summary.severity.error > 0 ? 1 : 0;
}
