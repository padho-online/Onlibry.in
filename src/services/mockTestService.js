// src/services/mockTestService.js
// Mock-test catalog and legacy review now come from the single ExamEngineX
// backend. No Google Apps Script or Google Sheets examination calls remain.
import {
  getCatalog,
  invalidateExamCatalog
} from './examEngineService';

export function invalidateMockTestCache() {
  invalidateExamCatalog();
}

export async function getAllPapers(forceRefresh = false) {
  if (forceRefresh) invalidateExamCatalog();
  return getCatalog('mock');
}

export async function getAllCategories() {
  const papers = await getAllPapers();
  return [...new Set(papers.map((paper) => paper.category))].sort();
}

export async function getSubCategoriesForCategory(categoryName) {
  const papers = await getAllPapers();
  return [...new Set(
    papers.filter((paper) => paper.category === categoryName && paper.subCategory)
      .map((paper) => paper.subCategory)
  )].sort();
}

export async function processExamPapersWithCache() {
  return getAllPapers();
}

export async function getExamCategories() {
  return getAllCategories();
}

export async function getSubCategories(categoryName) {
  return getSubCategoriesForCategory(categoryName);
}

export async function refreshMockTests() {
  invalidateExamCatalog();
  return getAllPapers(true);
}

export async function logExamResult(resultData) {
  // Result history is now stored server-side by ExamEngineX. Keep this helper so
  // older call sites do not break; it no longer writes to a Google Sheet.
  console.log('Result stored by ExamEngineX:', resultData?.testName || resultData?.name || 'attempt');
}
