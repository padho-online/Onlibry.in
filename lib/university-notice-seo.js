import {
  examDetailUrl, examNoticeMetadata, rankExamUpdates, recentExamUpdates, safeUrl,
} from '../src/services/examFetchService.js';

export function universityNoticeRecords(rows) {
  const notices = new Map();
  for (const row of rows) {
    if (row?.id && typeof row.title === 'string' && row.title.trim()) {
      notices.set(String(row.id), row);
    }
  }
  return [...notices.values()];
}

export function universityNoticePage(path, rows, escape) {
  const notices = universityNoticeRecords(rows);
  if (path === '/exam-updates') {
    const recent = rankExamUpdates(recentExamUpdates(notices), '').slice(0, 30);
    const links = recent.map(notice =>
      `<li><a href="${escape(examDetailUrl(notice))}">${escape(notice.title)}</a></li>`).join('');
    return {
      body: `<main><h1>Exam Updates</h1><ul>${links}</ul></main>`,
    };
  }

  let id;
  try {
    id = decodeURIComponent(path.slice('/notification/'.length)).slice('examfetch:'.length);
  } catch {
    return null;
  }
  const notice = notices.find(row => String(row.id) === id);
  if (!notice) return null;

  const fields = [
    ['University', notice.university],
    ['Course', notice.courses],
    ['Semester', notice.semester],
    ['Notice type', notice.type],
    ['Published', notice.published],
    ['Exam period (inferred)', notice.examPeriod],
  ].filter(([, value]) => value).map(([label, value]) => `<dt>${label}</dt><dd>${escape(value)}</dd>`).join('');
  const links = [['Official notice', notice.url], ['University source', notice.source]]
    .map(([label, value]) => [label, safeUrl(value)])
    .filter(([, url]) => url)
    .map(([label, url]) => `<li><a href="${escape(url)}">${label}</a></li>`).join('');

  return {
    ...examNoticeMetadata(notice),
    body: `<main><a href="/exam-updates">Exam Updates</a><article><h1>${escape(notice.title)}</h1><dl>${fields}</dl><ul>${links}</ul></article></main>`,
  };
}
