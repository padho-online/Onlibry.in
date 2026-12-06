// src/services/recommendationService.js
// Personalised plans/packages recommendations (server-scored).

import { fetchRecommendations as fetchFromSubscriptionX } from './subscriptionService';

const EMPTY = {
  reason: 'Popular educational content and plans',
  recommendedPlans: [],
  recommendedPackages: [],
  topCategory: 'ALL',
  topCategories: []
};

export async function fetchRecommendations() {
  try {
    const data = await fetchFromSubscriptionX();
    return { ...EMPTY, ...(data || {}) };
  } catch (error) {
    console.error('Error fetching recommendations:', error);
    return EMPTY;
  }
}
