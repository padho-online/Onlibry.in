// src/services/quizService.js
// Quiz catalog and legacy review now come from the single ExamEngineX backend.
// No Google Apps Script or Google Sheets examination calls remain.
import {
  getCatalog,
  invalidateExamCatalog
} from './examEngineService';

export function invalidateQuizCache() {
  invalidateExamCatalog();
}

export async function getAllPapers(forceRefresh = false) {
  if (forceRefresh) invalidateExamCatalog();
  return getCatalog('quiz');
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

export async function getQuizCategories() {
  return getAllCategories();
}

export async function refreshQuizzes() {
  invalidateExamCatalog();
  return getAllPapers(true);
}
