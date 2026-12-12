import { isRetiredExam } from '../../examenginex/retired-papers';
import { examFreeMark, examPriceLabel, examSalePrice } from '../../lib/content-price.js';
import { getQuizzesFromD1 } from './d1Service';
import { getCatalog } from './examEngineService';

const QUIZ_API_URL = 'https://script.google.com/macros/s/AKfycbw_EQodhlBjNO4sEdCftz-n7WYtIvLbbJsKxVMEkp-g7EtyqJszETsSiKjSQisel8DC4A/exec';

let questionCache = new Map();
let cachedPapers = null;
let lastFetchTime = null;
let pendingRequest = null;
const CACHE_DURATION = 10 * 60 * 1000;
const QUESTION_CACHE_DURATION = 60 * 60 * 1000;

function isCacheValid() {
  if (!cachedPapers || !lastFetchTime) return false;
  return (Date.now() - lastFetchTime) < CACHE_DURATION;
}

export function invalidateQuizCache() {
  cachedPapers = null;
  lastFetchTime = null;
  pendingRequest = null;
  questionCache.clear();
}

export async function getAllPapers(forceRefresh = false) {
  if (forceRefresh) invalidateQuizCache();

  if (isCacheValid() && cachedPapers) {
    return cachedPapers;
  }

  if (pendingRequest) {
    return pendingRequest;
  }

  pendingRequest = (async () => {
    try {
      // If ExamEngineX student cutover is active, prefer its catalog
      try {
        const enginePapers = await getCatalog('quiz');
        if (Array.isArray(enginePapers) && enginePapers.length > 0) {
          cachedPapers = enginePapers;
          lastFetchTime = Date.now();
          return enginePapers;
        }
      } catch {
        // Cutover disabled or engine unavailable; fall through to D1 catalog
      }

      const quizzes = await getQuizzesFromD1(forceRefresh);
      if (Array.isArray(quizzes) && quizzes.length > 0) {
        const papers = quizzes
          .filter(quiz => !isRetiredExam('quiz', quiz.id))
          .map(quiz => ({
            id: quiz.id,
            originalName: quiz.name,
            displayName: quiz.display_name || quiz.name,
            category: quiz.category || 'General',
            subject: quiz.subject || quiz.category || 'General',
            subCategory: quiz.sub_category || '',
            duration: quiz.duration || 30,
            positiveMark: quiz.positive_mark || 1,
            negativeMark: quiz.negative_mark || 0,
            isFree: examFreeMark(quiz) === true,
            price: examSalePrice(quiz),
            totalQuestions: quiz.total_questions || 0,
            sheetName: quiz.sheet_name || quiz.name,
            instructions: quiz.instructions || '',
            displayPrice: examPriceLabel(quiz),
            link: quiz.Link || null
          }));
        cachedPapers = papers;
        lastFetchTime = Date.now();
        return papers;
      }
      return [];
    } catch (error) {
      console.error('Error loading quizzes:', error);
      return cachedPapers || [];
    } finally {
      pendingRequest = null;
    }
  })();

  return pendingRequest;
}

export async function getQuizData(quizName, forceRefresh = false) {
  try {
    if (!forceRefresh && questionCache.has(quizName)) {
      return questionCache.get(quizName);
    }

    const url = `${QUIZ_API_URL}?action=getExamData&examName=${encodeURIComponent(quizName)}`;
    const response = await fetch(url);
    const data = await response.json();

    if (data.status !== 'success') {
      throw new Error(data.message || 'Failed to load quiz data');
    }

    const quizData = {
      questions: data.questions || [],
      config: data.config || { Duration: 30, PositiveMark: 1, NegativeMark: 0 }
    };

    questionCache.set(quizName, quizData);
    setTimeout(() => questionCache.delete(quizName), QUESTION_CACHE_DURATION);
    return quizData;
  } catch (error) {
    console.error('Error fetching quiz data:', error);
    return { questions: [], config: { Duration: 30, PositiveMark: 1, NegativeMark: 0 } };
  }
}

export async function getAllCategories() {
  const papers = await getAllPapers();
  const categories = [...new Set(papers.map(p => p.category))];
  return categories.sort();
}

export async function getSubCategoriesForCategory(categoryName) {
  const papers = await getAllPapers();
  const subCategories = [...new Set(
    papers.filter(p => p.category === categoryName && p.subCategory)
          .map(p => p.subCategory)
  )];
  return subCategories.sort();
}

export async function refreshQuizzes() {
  invalidateQuizCache();
  return await getAllPapers(true);
}
