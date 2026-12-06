import { gradePaper } from '../../examenginex/scoring.js';
import katex from 'katex';

const mathToken=/(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$[^$\n]+?\$)/g;

function validateQuestionMath(question) {
  try {
    for (const text of [question.text, ...question.options.map((option) => option.text)]) {
      for (const [index, fragment] of String(text || '').split(mathToken).entries()) {
        if (index % 2 === 0) continue;
        const width = fragment.startsWith('$$') || fragment.startsWith('\\') ? 2 : 1;
        katex.renderToString(fragment.slice(width, -width), {throwOnError:true,trust:false,maxExpand:100,maxSize:20});
      }
    }
    return question;
  } catch {
    return {...question,reviewStatus:'pending',conflicts:[
      ...new Set([...(question.conflicts||[]),'A formula failed to render. Compare its notation with the PDF.'])
    ]};
  }
}

function asMarkingEvidence(value) {
  if (typeof value === 'string') return value.trim();
  if (!Array.isArray(value)) return '';
  return value
    .filter((item) => typeof item?.sourceInstruction === 'string' && item.sourceInstruction.trim())
    .map(({ sourceInstruction, pdfPage }) => Number.isInteger(pdfPage)
      ? `PDF page ${pdfPage} — ${sourceInstruction.trim()}`
      : sourceInstruction.trim())
    .join('\n');
}

export function buildExtractedDraft(job, meta) {
  const source = job.draft;
  const title = typeof source.title === 'string' && source.title.trim() ? source.title.trim().slice(0, 160) : 'Extracted Paper';
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-+|-+$/g, '') || job.id;
  const sections = source.sections?.length
    ? source.sections.map((s) => ({ id: String(s?.id || 'general'), title: String(s?.title || 'General') }))
    : [{ id: 'general', title: 'General' }];
  const markingEvidence = asMarkingEvidence(source.markingEvidence);
  const questions = source.questions.map((q) => validateQuestionMath({
    ...q,
    sectionId: String(q.sectionId || sections[0].id),
    correctOptionId: q.correctOptionId ?? '',
    reviewStatus: job.mimeType==='application/pdf' && !markingEvidence ? 'pending' : q.reviewStatus
  }));
  return {
    kind: meta.kind,
    paperId: slug,
    slug,
    title,
    free: meta.free,
    durationSeconds: job.sourceAudit?.durationSeconds ||
      (Number.isInteger(source.durationSeconds) && source.durationSeconds > 0 ? source.durationSeconds : meta.durationMinutes * 60),
    expectedQuestions: questions.length,
    origin: job.mimeType==='application/pdf' ? 'original' : 'ai',
    sourceKey: source.sourceKey,
    scheme: {
      scoreFloor: 'zero',
      sectionSelection: 'all',
      markingEvidence,
      default: { correct: meta.positiveMark, incorrect: meta.negativeMark, unanswered: 0 },
      sections,
      metadata: { category: meta.category, subCategory: meta.subCategory }
    },
    questions
  };
}

export function checkImportedScoring(draft, sourceAudit) {
  const allCorrect = Object.fromEntries(draft.questions.map((q) => [q.id, q.correctOptionId]));
  const answered = gradePaper(draft.scheme, draft.questions, allCorrect);
  const blank = gradePaper(draft.scheme, draft.questions, {});
  if (answered.correct !== draft.questions.length || answered.netMarks !== answered.maxMarks ||
      blank.unanswered !== draft.questions.length || blank.netMarks !== 0 ||
      (sourceAudit && Math.abs(sourceAudit.maxMarks - answered.maxMarks) > 1e-8)) {
    throw Error('Draft scoring does not match the source. Review the answers and marking rules.');
  }
  return answered.maxMarks;
}
