// src/services/purchaseService.js
// READ-ONLY purchase/subscription helpers.
//
// Purchase and subscription grants are no longer written from the browser.
// Razorpay orders, signature verification, amount checks and the entitlement
// writes (users/{uid} purchased* + subscription) happen in the server endpoint
// /api/payments (lib/payment-core.js). See src/services/paymentService.js.
//
// Do not re-add client-side arrayUnion/updateDoc grants here: that would let any
// signed-in user unlock paid content without paying.

import { doc, getDoc } from 'firebase/firestore';
import { db } from '../config/firebase';

/**
 * Check if user has purchased a specific item
 * @param {string} userId - User UID
 * @param {string} itemId - Item ID
 * @param {string} type - 'file', 'mocktest', or 'quiz'
 * @returns {Promise<boolean>} - True if purchased
 */
export async function hasPurchasedItem(userId, itemId, type) {
  if (!userId || !itemId) return false;

  try {
    const userRef = doc(db, 'users', userId);
    const userDoc = await getDoc(userRef);
    const userData = userDoc.data() || {};

    // Check subscription first (subscription gives access to all)
    const isSubscribed = userData.subscription?.isActive === true;
    if (isSubscribed && (type === 'mocktest' || type === 'quiz')) {
      return true;
    }

    // Check specific purchases
    if (type === 'file') {
      const purchasedFiles = userData.purchasedFiles || [];
      return purchasedFiles.includes(itemId);
    } else if (type === 'mocktest') {
      const purchasedMockTests = userData.purchasedMockTests || [];
      return purchasedMockTests === 'all' || purchasedMockTests.includes(itemId);
    } else if (type === 'quiz') {
      const purchasedQuizzes = userData.purchasedQuizzes || [];
      return purchasedQuizzes === 'all' || purchasedQuizzes.includes(itemId);
    }

    return false;
  } catch (error) {
    console.error('Error checking purchased item:', error);
    return false;
  }
}

/**
 * Get all purchased items for a user
 * @param {string} userId - User UID
 * @returns {Promise<Object>} - Object with purchasedFiles, purchasedMockTests, purchasedQuizzes
 */
export async function getUserPurchasedItems(userId) {
  if (!userId) {
    return { purchasedFiles: [], purchasedMockTests: [], purchasedQuizzes: [] };
  }

  try {
    const userRef = doc(db, 'users', userId);
    const userDoc = await getDoc(userRef);
    const userData = userDoc.data() || {};

    return {
      purchasedFiles: userData.purchasedFiles || [],
      purchasedMockTests: userData.purchasedMockTests || [],
      purchasedQuizzes: userData.purchasedQuizzes || []
    };
  } catch (error) {
    console.error('Error getting purchased items:', error);
    return { purchasedFiles: [], purchasedMockTests: [], purchasedQuizzes: [] };
  }
}

/**
 * Check if user has active subscription
 * @param {string} userId - User UID
 * @returns {Promise<boolean>} - True if subscription is active
 */
export async function hasActiveSubscription(userId) {
  if (!userId) return false;

  try {
    const userRef = doc(db, 'users', userId);
    const userDoc = await getDoc(userRef);
    const userData = userDoc.data() || {};
    const subscription = userData.subscription || {};

    if (subscription.isActive && subscription.endDate) {
      const endDate = subscription.endDate.toDate ? subscription.endDate.toDate() : new Date(subscription.endDate);
      if (endDate > new Date()) {
        return true;
      }
    }
    return false;
  } catch (error) {
    console.error('Error checking subscription:', error);
    return false;
  }
}
