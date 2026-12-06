// examenginex/quality-audit.js
// Deterministic Legacy Question Quality Audit (Node CLI + snapshot directory runner).
//
// The audit rules live in `audit-rules.js` so the same deterministic checks run inside
// the Cloudflare Worker (`GET /admin/audit?version=<id>`) without any Node imports.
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
import {AUDIT_VERSION, auditPaper, summarizeAudit} from './audit-rules.js';

export {
  AUDIT_VERSION,
  auditPaper,
  auditQuestion,
  excelSerialToIsoDate,
  normalizeOptionText,
  summarizeAudit
} from './audit-rules.js';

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
