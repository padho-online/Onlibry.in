import { isRetiredExam } from '../../examenginex/retired-papers';
import { examFreeMark, examPriceLabel, examSalePrice } from '../../lib/content-price.js';
import { getMockTestsFromD1 } from './d1Service';
import { getCatalog } from './examEngineService';

const MOCK_TEST_API_URL = 'https://script.google.com/macros/s/AKfycby8lS5Mmxh8oDkXvgMSBp1iLyMAG1RUI0l_t_JfMxD6yAyMmHZ5do01KeRXAHcLl4s/exec';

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

export function invalidateMockTestCache() {
  cachedPapers = null;
  lastFetchTime = null;
  pendingRequest = null;
  questionCache.clear();
}

export async function getAllPapers(forceRefresh = false) {
  if (forceRefresh) invalidateMockTestCache();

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
        const enginePapers = await getCatalog('mock');
        if (Array.isArray(enginePapers) && enginePapers.length > 0) {
          cachedPapers = enginePapers;
          lastFetchTime = Date.now();
          return enginePapers;
        }
      } catch {
        // Cutover disabled or engine unavailable; fall through to D1 catalog
      }

      const tests = await getMockTestsFromD1(forceRefresh);
      if (Array.isArray(tests) && tests.length > 0) {
        const papers = tests
          .filter(test => !isRetiredExam('mock', test.id))
          .map(test => ({
            id: test.id,
            originalName: test.name,
            displayName: test.display_name || test.name,
            category: test.category || 'General',
            subject: test.subject || test.category || 'General',
            subCategory: test.sub_category || '',
            duration: test.duration || 90,
            positiveMark: test.positive_mark || 1,
            negativeMark: test.negative_mark || 0,
            isFree: examFreeMark(test) === true,
            price: examSalePrice(test),
            totalQuestions: test.total_questions || 0,
            sheetName: test.sheet_name || test.name,
            instructions: test.instructions || '',
            displayPrice: examPriceLabel(test),
            link: test.Link || null
          }));
        cachedPapers = papers;
        lastFetchTime = Date.now();
        return papers;
      }
      return [];
    } catch (error) {
      console.error('Error loading mock tests:', error);
      return cachedPapers || [];
    } finally {
      pendingRequest = null;
    }
  })();

  return pendingRequest;
}

export async function getExamData(examName, forceRefresh = false) {
  try {
    if (!forceRefresh && questionCache.has(examName)) {
      return questionCache.get(examName);
    }

    const url = `${MOCK_TEST_API_URL}?action=getExamData&examName=${encodeURIComponent(examName)}`;
    const response = await fetch(url);
    const data = await response.json();

    if (data.status !== 'success') {
      throw new Error(data.message || 'Failed to load exam data');
    }

    const examData = {
      questions: data.questions || [],
      config: data.config || { Duration: 90, PositiveMark: 1, NegativeMark: 0 }
    };

    questionCache.set(examName, examData);
    setTimeout(() => questionCache.delete(examName), QUESTION_CACHE_DURATION);
    return examData;
  } catch (error) {
    console.error('Error fetching exam data:', error);
    return { questions: [], config: { Duration: 90, PositiveMark: 1, NegativeMark: 0 } };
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

export async function refreshMockTests() {
  invalidateMockTestCache();
  return await getAllPapers(true);
}
