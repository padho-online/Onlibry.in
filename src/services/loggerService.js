// src/services/loggerService.js - GOOGLE SHEET + LOGGERX
// Sheet logs stay as the backup/analytics sheet. Every event is also sent to
// LoggerX (/api/loggerx) which stores it in SubscriptionX D1 for CRM/analytics.
// Logging is always non-blocking: it must never break a user flow.

const LOGS_SHEET_API_URL = import.meta.env.VITE_LOGS_SHEET_API_URL;
const LOGGERX_API_URL = '/api/loggerx';

let sessionId = null;
let pageViewStartTime = null;
let currentPagePath = null;
let lastLoggedPath = null;
let lastLoggedTime = 0;

function getSessionId() {
  if (!sessionId) {
    sessionId = 'session_' + Date.now() + '_' + Math.random().toString(36).substring(2, 10);
  }
  return sessionId;
}

async function getCurrentUser() {
  try {
    const { getAuth } = await import('firebase/auth');
    await import('../config/firebase');
    return getAuth().currentUser;
  } catch {
    return null;
  }
}

async function sendToLogsSheet(action, data) {
  if (!LOGS_SHEET_API_URL) return false;

  try {
    await fetch(LOGS_SHEET_API_URL, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...data, timestamp: new Date().toISOString() })
    });
    return true;
  } catch (error) {
    console.error(`Error sending log to sheet (${action}):`, error);
    return false;
  }
}

// Fire-and-forget LoggerX ingestion. Never throws into the caller.
export function sendToLoggerX(eventType, module, data = {}) {
  try {
    getCurrentUser().then((user) => {
      const payload = {
        event_type: eventType,
        module,
        user_id: user?.uid || null,
        user_email: user?.email || null,
        session_id: getSessionId(),
        resource_type: data.resource_type || null,
        resource_id: data.resource_id || null,
        category: data.category || null,
        source: 'web',
        metadata: {
          ...data,
          page_path: data.page_path || currentPagePath || window.location.pathname
        },
        timestamp: Date.now()
      };

      fetch(`${LOGGERX_API_URL}?action=log_event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        keepalive: true
      }).catch(() => {});
    }).catch(() => {});
  } catch {
    // LoggerX must never break the page.
  }
}

// ============================================
// PAGE VIEW LOGGING
// ============================================

export async function logPageView(pagePath, pageTitle) {
  try {
    const user = await getCurrentUser();
    const now = Date.now();

    if (lastLoggedPath === pagePath && (now - lastLoggedTime) < 500) return;

    if (currentPagePath && pageViewStartTime && currentPagePath !== pagePath) {
      const timeSpent = Math.floor((now - pageViewStartTime) / 1000);
      if (timeSpent > 0) {
        await sendToLogsSheet('pageView', {
          user_id: user?.uid || 'guest',
          user_email: user?.email || 'guest',
          page_path: currentPagePath,
          page_title: document.title,
          time_spent: timeSpent,
          session_id: getSessionId()
        });
        sendToLoggerX('page_leave', 'engagement', {
          page_path: currentPagePath,
          time_spent: timeSpent
        });
      }
    }

    currentPagePath = pagePath;
    pageViewStartTime = now;
    lastLoggedPath = pagePath;
    lastLoggedTime = now;

    await sendToLogsSheet('pageView', {
      user_id: user?.uid || 'guest',
      user_email: user?.email || 'guest',
      page_path: pagePath,
      page_title: pageTitle || document.title,
      time_spent: 0,
      session_id: getSessionId()
    });

    sendToLoggerX('page_view', 'engagement', {
      page_path: pagePath,
      page_title: pageTitle || document.title
    });
  } catch (error) {
    console.error('Error logging page view:', error);
  }
}

export function logCurrentPageView() {
  logPageView(window.location.pathname, document.title);
}

export function initPageViewLogger() {
  logPageView(window.location.pathname, document.title);

  window.addEventListener('popstate', () => {
    setTimeout(() => {
      logPageView(window.location.pathname, document.title);
    }, 100);
  });

  window.addEventListener('beforeunload', async () => {
    if (currentPagePath && pageViewStartTime) {
      const timeSpent = Math.floor((Date.now() - pageViewStartTime) / 1000);
      if (timeSpent > 0) {
        const user = await getCurrentUser();
        await sendToLogsSheet('pageView', {
          user_id: user?.uid || 'guest',
          user_email: user?.email || 'guest',
          page_path: currentPagePath,
          page_title: document.title,
          time_spent: timeSpent,
          session_id: getSessionId()
        });
      }
    }
  });
}

// ============================================
// SEARCH LOGGING
// ============================================

export async function logSearch(query, resultCount, pagePath = '') {
  try {
    const user = await getCurrentUser();
    await sendToLogsSheet('searchLog', {
      user_id: user?.uid || 'guest',
      search_query: query,
      result_count: resultCount,
      page_path: pagePath || window.location.pathname
    });

    sendToLoggerX('search_query', 'search', {
      search_query: query,
      result_count: resultCount,
      page_path: pagePath || window.location.pathname
    });
  } catch (error) {
    console.error('Error logging search:', error);
  }
}

// ============================================
// FILE VIEW/READ LOGGING
// ============================================

let fileReadStartTime = null;
let currentFileId = null;
let currentFileName = null;
let currentFileCategory = null;

export async function logFileViewStart(fileId, fileName, isPremium = false, hasAccess = false, category = '') {
  try {
    currentFileId = fileId;
    currentFileName = fileName;
    currentFileCategory = category;
    fileReadStartTime = Date.now();

    sendToLoggerX('file_view', 'files', {
      resource_type: 'file',
      resource_id: fileId,
      file_name: fileName,
      category,
      is_premium: isPremium,
      has_access: hasAccess
    });
  } catch (error) {
    console.error('Error logging file view start:', error);
  }
}

export async function logFileViewClose() {
  try {
    if (currentFileId && fileReadStartTime) {
      const timeSpent = Math.floor((Date.now() - fileReadStartTime) / 1000);
      if (timeSpent > 0) {
        const user = await getCurrentUser();
        await sendToLogsSheet('fileReadLog', {
          user_id: user?.uid || 'guest',
          file_id: currentFileId,
          file_name: currentFileName || 'File',
          pages_read: Math.floor(timeSpent / 60),
          time_spent: timeSpent
        });

        sendToLoggerX('file_read', 'files', {
          resource_type: 'file',
          resource_id: currentFileId,
          file_name: currentFileName,
          category: currentFileCategory,
          time_spent: timeSpent
        });
      }
    }
  } catch (error) {
    console.error('Error logging file view close:', error);
  } finally {
    currentFileId = null;
    currentFileName = null;
    currentFileCategory = null;
    fileReadStartTime = null;
  }
}

// Legacy helper still used by a few pages.
export async function logFileRead(fileId, fileName, category, timeSpentSeconds = 0) {
  sendToLoggerX('file_read', 'files', {
    resource_type: 'file',
    resource_id: fileId,
    file_name: fileName,
    category,
    time_spent: timeSpentSeconds
  });
}

// ============================================
// MOCK TEST RESULT LOGGING
// ============================================

export async function logMockTestResult(data) {
  try {
    const user = await getCurrentUser();
    await sendToLogsSheet('mockTestResult', {
      user_id: user?.uid || 'guest',
      test_name: data.testName,
      total_questions: data.totalQuestions,
      correct: data.correct,
      incorrect: data.incorrect,
      unanswered: data.unanswered,
      score: data.score,
      time_taken: data.timeTaken
    });

    sendToLoggerX('mock_complete', 'exams', {
      resource_type: 'mock',
      resource_id: data.testName,
      test_name: data.testName,
      category: data.category,
      total_questions: data.totalQuestions,
      correct: data.correct,
      score: data.score,
      time_taken: data.timeTaken
    });
  } catch (error) {
    console.error('Error logging mock test result:', error);
  }
}

// ============================================
// QUIZ RESULT LOGGING
// ============================================

export async function logQuizResult(data) {
  try {
    const user = await getCurrentUser();
    await sendToLogsSheet('quizResult', {
      user_id: user?.uid || 'guest',
      quiz_name: data.quizName,
      total_questions: data.totalQuestions,
      correct: data.correct,
      incorrect: data.incorrect,
      unanswered: data.unanswered,
      score: data.score,
      time_taken: data.timeTaken
    });

    sendToLoggerX('quiz_complete', 'quizzes', {
      resource_type: 'quiz',
      resource_id: data.quizName,
      quiz_name: data.quizName,
      category: data.category,
      total_questions: data.totalQuestions,
      correct: data.correct,
      score: data.score,
      time_taken: data.timeTaken
    });
  } catch (error) {
    console.error('Error logging quiz result:', error);
  }
}

// ============================================
// USER / CART / PURCHASE / PAYMENT EVENTS
// ============================================

export async function logUserLogin(user) {
  try {
    sendToLoggerX('login', 'account', {
      user_email: user?.email || null
    });
    await logPageView('/login-success', 'Login Success');
  } catch (error) {
    console.error('Error logging user login:', error);
  }
}

export async function logCartAction(userId, fileId, fileName, price, action) {
  sendToLoggerX(action || 'cart_action', 'commerce', {
    user_id: userId,
    resource_type: 'file',
    resource_id: fileId,
    file_name: fileName,
    price
  });
  return true;
}

export async function logSavedFile(data) {
  sendToLoggerX('file_saved', 'files', {
    resource_type: 'file',
    resource_id: data?.fileId,
    file_name: data?.fileName
  });
  return true;
}

export async function logUserPurchase(data) {
  sendToLoggerX('purchase_complete', 'commerce', {
    resource_type: data?.itemType || 'file',
    resource_id: data?.fileId,
    item_name: data?.itemName,
    price: data?.price,
    payment_id: data?.paymentId,
    order_id: data?.orderId
  });
  return true;
}

export async function logPaymentEvent(event, plan, amount, status, paymentId = null, orderId = null, error = null) {
  sendToLoggerX('payment_' + (status || event || 'event'), 'commerce', {
    plan,
    amount,
    status,
    payment_id: paymentId,
    order_id: orderId,
    error
  });
  return true;
}

// ============================================
// LEGACY EXPORTS (for compatibility)
// ============================================

export function setCurrentUserGetter() {
  // Kept for callers that still import it; user lookup is handled internally.
}
