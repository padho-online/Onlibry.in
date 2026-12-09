import { contentPrice } from '../../lib/content-price.js';
// src/services/examEngineService.js
// Student-facing client for the single ExamEngineX backend.
// The browser never receives correct answers before submission, and never sees
// the Gemini key. Explanations are requested on demand and reused for everyone.
import { auth } from '../config/firebase';
import { sendToLoggerX } from './loggerService';

const ENDPOINT = '/api/exam-engine';
const GUEST_KEY = 'onlibry_exam_guest';
const CATALOG_TTL = 5 * 60 * 1000;

const catalogCache = { mock: null, quiz: null };
let pending = { mock: null, quiz: null };

function guestToken() {
  try { return localStorage.getItem(GUEST_KEY) || ''; } catch { return ''; }
}

function storeGuestToken(token) {
  if (!token) return;
  try { localStorage.setItem(GUEST_KEY, token); } catch { /* ignore */ }
}

async function headers() {
  const result = { 'Content-Type': 'application/json' };
  const token = await auth.currentUser?.getIdToken().catch(() => null);
  if (token) result.Authorization = 'Bearer ' + token;
  else if (guestToken()) result['X-Exam-Guest'] = guestToken();
  return result;
}

async function call(payload) {
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: await headers(),
    cache: 'no-store',
    body: JSON.stringify(payload)
  });
  const data = await response.json().catch(() => ({}));
  storeGuestToken(data?.guestToken);
  if (!response.ok) {
    const error = Error(data?.error || 'Exam service temporarily unavailable');
    error.status = response.status;
    error.code = data.code;
    error.freeAllowance = data.freeAllowance;
    error.resetPolicy = data.resetPolicy;
    error.kind = data.kind;
    error.paperId = data.paperId;
    throw error;
  }
  return data;
}

async function get(query) {
  const response = await fetch(`${ENDPOINT}?${new URLSearchParams(query)}`, {
    headers: await headers(),
    cache: 'no-store'
  });
  const data = await response.json().catch(() => ({}));
  storeGuestToken(data?.guestToken);
  if (!response.ok) {
    const error = Error(data?.error || 'Exam service temporarily unavailable');
    error.status = response.status;
    error.code = data.code;
    error.freeAllowance = data.freeAllowance;
    error.resetPolicy = data.resetPolicy;
    error.kind = data.kind;
    error.paperId = data.paperId;
    throw error;
  }
  return data;
}

function markingNumber(value, fallback) {
  const parsed = typeof value === 'string' && value.includes('/')
    ? Number(value.split('/')[0]) / Number(value.split('/')[1] || 1)
    : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function mapCatalogItem(item) {
  const metadata = item.metadata || {};
  const kind = item.kind === 'quiz' ? 'quiz' : 'mock';
  const duration = Math.max(1, Math.round((Number(item.durationSeconds) || (kind === 'quiz' ? 1800 : 5400)) / 60));
  const isFree = item.free === true;
  const price = contentPrice(metadata.price);
  return {
    id: item.id,
    originalName: item.slug,
    displayName: item.title,
    category: metadata.category || '',
    subject: metadata.subject || '',
    subCategory: metadata.subCategory || '',
    duration,
    positiveMark: markingNumber(item.markingDefault?.correct, 1),
    negativeMark: markingNumber(item.markingDefault?.incorrect, 0),
    isFree,
    price,
    totalQuestions: Number(item.questionCount) || 0,
    instructions: metadata.instructions || '',
    classificationReview: typeof item.free !== 'boolean',
    displayPrice: isFree ? 'Free' : item.free === false && price > 0 ? '₹'+price : 'Administrator review'
  };
}

export async function getExamForResume(attemptId, kind, slug) {
  if (!attemptId) return null;
  try {
    const attempt = await getAttempt(attemptId);
    if (attempt.exam?.kind !== kind || attempt.exam?.slug !== slug) return null;
    return mapCatalogItem({...attempt.exam,questionCount:attempt.questions?.length});
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}

export async function getCatalog(kind) {
  const key = kind === 'quiz' ? 'quiz' : 'mock';
  const cached = catalogCache[key];
  if (cached && Date.now() < cached.expiresAt) return cached.items;
  if (pending[key]) return pending[key];
  pending[key] = (async () => {
    try {
      const data = await get({ action: 'catalog', kind: key });
      if (!Array.isArray(data.items)) throw Error('The exam service returned an invalid catalog');
      const items = data.items.map(mapCatalogItem);
      catalogCache[key] = { items, expiresAt: Date.now() + CATALOG_TTL };
      return items;
    } finally {
      pending[key] = null;
    }
  })();
  return pending[key];
}

export async function getPaperBySlug(kind, slug) {
  const items = await getCatalog(kind);
  return items.find((paper) => paper.originalName === slug) || null;
}

export function startAttempt(kind, paperId, attemptId) {
  const start = () => call({ action: 'start', data: { kind, paperId, attemptId } });
  if (!auth.currentUser && !guestToken() && navigator.locks) {
    return navigator.locks.request('onlibry-exam-guest-session', start);
  }
  return start();
}

export async function getAttempt(attemptId) {
  return get({ action: 'attempt', id: attemptId });
}

export async function saveAttemptAnswers(attemptId, revision, answers) {
  return call({ action: 'save', id: attemptId, data: { revision, answers } });
}

export async function submitAttempt(attemptId, revision, answers) {
  const guest = !auth.currentUser;
  const result = await call({ action: 'submit', id: attemptId, data: { revision, answers } });
  const kind = result.exam?.kind;
  if (guest && !auth.currentUser && result.submittedAt && ['mock','quiz'].includes(kind)) {
    sendToLoggerX(kind + '_complete', 'exams', {
      resource_type:kind, resource_id:result.exam.slug, resource_name:result.title,
      page_path:kind === 'mock' ? '/mock-test-results' : '/quiz-results',
      score:result.score?.score, max_marks:result.score?.maxMarks, status:'completed'
    });
  }
  return result;
}

export async function requestExplanation(attemptId, questionId, language = 'en') {
  return call({ action: 'explanation', id: attemptId, data: { questionId, language } });
}

export function fetchResultCrop(attemptId,asset){
  return get({action:'result_asset',id:attemptId,asset});
}

export async function fetchExplanation(attemptId, questionId, language = 'en') {
  return get({ action: 'explanation', id: attemptId, questionId, language });
}

/** Player shape: server candidate questions already match ExamPlayerShell. */
export function playerQuestions(attempt) {
  const titles=new Map((attempt?.sections||[]).map(section=>[section.id,section.title]));
  return (attempt?.questions || []).map((question) => ({
    ...question,
    sectionTitle:titles.get(question.sectionId),
    image: question.sourceAsset || question.image || null
  }));
}

/** Result shape used by ExamResultsShell (it expects A/B/C/D keyed options). */
export function shellQuestions(questions) {
  return (questions || []).map((question) => {
    const options = {};
    const optionAssets = {};
    for (const option of question.options || []) {
      options[option.id] = option.text;
      if(option.sourceAsset)optionAssets[option.id]=option.sourceAsset;
    }
    return {
      id: question.id,
      text: question.text,
      options,
      optionAssets,
      correct: question.correctOptionId ?? question.correct,
      image: question.sourceAsset || question.image || null,
      passage: question.passage,
      passageTitle: question.passageTitle,
      translations: question.translations,
      sectionId: question.sectionId
    };
  });
}

export function answerMapByIndex(serverAnswers, questions) {
  const byId = serverAnswers || {};
  const result = {};
  (questions || []).forEach((question, index) => {
    if (byId[question.id] != null) result[index] = byId[question.id];
  });
  return result;
}

export function answersById(answers, questions) {
  const result = {};
  for (const [index, value] of Object.entries(answers || {})) {
    const question = questions?.[Number(index)];
    if (question && value != null) result[question.id] = value;
  }
  return result;
}

/** Convert a server result into the legacy shell result payload. */
export function shellResult(attempt, questions, config, kind) {
  const total = questions.length;
  const answered = Object.keys(answerMapByIndex(attempt.answers, questions)).length;
  const elapsedSeconds = Math.max(0, Math.round((Number(attempt.submittedAt || Date.now()) - Number(attempt.startedAt || Date.now())) / 1000));
  return {
    paperTitle: attempt.title,
    score: Number(attempt.score?.correct) || 0,
    answeredCount: answered,
    unansweredCount: Math.max(0, total - answered),
    totalQuestions: total,
    timeTaken: kind === 'quiz' ? elapsedSeconds : Math.max(0, Math.round(elapsedSeconds / 60)),
    answers: answerMapByIndex(attempt.answers, questions),
    config,
    attemptId: attempt.id,
    serverScore: attempt.score || null
  };
}

export function resultConfig(paper) {
  return {
    Duration: paper?.duration || 90,
    PositiveMark: markingNumber(paper?.positiveMark, 1),
    NegativeMark: markingNumber(paper?.negativeMark, 0)
  };
}

export function invalidateExamCatalog() {
  catalogCache.mock = null;
  catalogCache.quiz = null;
}
