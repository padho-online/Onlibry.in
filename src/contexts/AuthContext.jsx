// src/contexts/AuthContext.jsx
import React, { createContext, useState, useContext, useEffect } from 'react';
import { auth, db } from '../config/firebase';
import {
  signInWithPopup,
  signInWithRedirect,
  signInWithCredential,
  getRedirectResult,
  GoogleAuthProvider,
  signOut,
  onAuthStateChanged,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { logUserLogin, logUserRegistration, logUserLogout, syncSavedFilesSnapshot } from '../services/loggerService';

const AUTH_SESSION_KEY = 'loggerx_auth_uid';

const AuthContext = createContext();

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [subscriptionType, setSubscriptionType] = useState(null);
  const [savedFiles, setSavedFiles] = useState([]);
  const [authError, setAuthError] = useState('');

  // Check subscription directly from Firestore
  const checkUserSubscription = async (userId) => {
    if (!userId) {
      setIsSubscribed(false);
      setSubscriptionType(null);
      return false;
    }
    
    try {
      const userDoc = await getDoc(doc(db, 'users', userId));
      if (userDoc.exists()) {
        const userData = userDoc.data();
        const subscription = userData.subscription || {};
        
        console.log('📊 Checking subscription for user:', userId);
        
        // Check if subscription is active and not expired
        if (subscription.isActive === true && subscription.endDate) {
          let endDate;
          if (subscription.endDate.toDate) {
            endDate = subscription.endDate.toDate();
          } else {
            endDate = new Date(subscription.endDate);
          }
          
          // Check if endDate is valid
          if (isNaN(endDate.getTime())) {
            console.log('⚠️ Invalid end date format');
            setIsSubscribed(false);
            setSubscriptionType(null);
            return false;
          }
          
          const now = new Date();
          
          if (endDate > now) {
            setIsSubscribed(true);
            setSubscriptionType(subscription.type || 'monthly');
            localStorage.setItem('isSubscribed', 'true');
            localStorage.setItem('subscriptionType', subscription.type || 'monthly');
            console.log('✅ User is subscribed until:', endDate);
            return true;
          } else {
            console.log('⚠️ Subscription expired on:', endDate);
          }
        }
      }
      
      setIsSubscribed(false);
      setSubscriptionType(null);
      localStorage.setItem('isSubscribed', 'false');
      localStorage.removeItem('subscriptionType');
      return false;
      
    } catch (error) {
      console.error('Error checking subscription:', error);
      setIsSubscribed(false);
      setSubscriptionType(null);
      return false;
    }
  };

  // Google Sign In
  // Popup first: the Firebase JS SDK's redirect flow needs the auth iframe on
  // the firebaseapp.com origin, and browsers that partition third-party
  // storage bounce it straight back to /login without ever showing Google's
  // account chooser. The popup is a top-level window on the auth domain, so it
  // keeps working there. Redirect stays as the fallback for blocked popups.
  const loginWithGoogle = async () => {
    setAuthError('');
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      const result = await signInWithPopup(auth, provider);
      await initializeUserProfile(result.user);
      return { success: true, user: result.user };
    } catch (error) {
      const code = error?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return { success: false, cancelled: true };
      }
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        try {
          await signInWithRedirect(auth, provider);
          return { success: true, redirecting: true };
        } catch (redirectError) {
          console.error('Google redirect sign-in error:', redirectError);
          setAuthError(redirectError.message || 'Google sign-in failed. Please try again.');
          return { success: false, error: redirectError.message };
        }
      }
      console.error('Google sign-in error:', error);
      setAuthError(error.message || 'Google sign-in failed. Please try again.');
      return { success: false, error: error.message };
    }
  };

  // Create the Firestore profile on first sign-in and refresh the local
  // snapshot for returning users. Shared by the popup and redirect paths.
  const initializeUserProfile = async (firebaseUser) => {
    if (!firebaseUser) return;
    const userDocRef = doc(db, 'users', firebaseUser.uid);
    const userDoc = await getDoc(userDocRef);

    if (!userDoc.exists()) {
      await setDoc(userDocRef, {
        email: firebaseUser.email,
        displayName: firebaseUser.displayName || firebaseUser.email.split('@')[0],
        createdAt: serverTimestamp(),
        savedFiles: [],
        purchasedFiles: [],
        purchasedMockTests: [],
        purchasedQuizzes: [],
        subscription: {
          type: 'free',
          startDate: null,
          endDate: null,
          isActive: false,
        },
      });
      setSavedFiles([]);
      logUserRegistration(firebaseUser);
    } else {
      setSavedFiles(userDoc.data().savedFiles || []);
    }

    await checkUserSubscription(firebaseUser.uid);
  };

  // Google Identity Services returns an ID token directly, so sign-in no longer
  // depends on Firebase's cross-origin auth handler, which fails in browsers
  // that partition third-party storage.
  const loginWithGoogleCredential = async (idToken) => {
    setAuthError('');
    try {
      const credential = GoogleAuthProvider.credential(idToken);
      const result = await signInWithCredential(auth, credential);
      await initializeUserProfile(result.user);
      return { success: true, user: result.user };
    } catch (error) {
      console.error('Google credential sign-in error:', error);
      setAuthError(error.message || 'Google sign-in failed. Please try again.');
      return { success: false, error: error.message };
    }
  };

  // Complete the Firebase redirect callback and preserve the existing
  // first-login profile initialization behavior.
  useEffect(() => {
    let active = true;
    getRedirectResult(auth).then(async (result) => {
      if (!active || !result?.user) return;
      await initializeUserProfile(result.user);
    }).catch((error) => {
      if (!active) return;
      console.error('Google redirect sign-in error:', error);
      setAuthError(error.message || 'Google sign-in failed. Please try again.');
    });
    return () => { active = false; };
  }, []);

  // Logout
  const logout = async () => {
    try {
      logUserLogout();
      await signOut(auth);
      try { sessionStorage.removeItem(AUTH_SESSION_KEY); } catch { /* ignore */ }
      setIsSubscribed(false);
      setSubscriptionType(null);
      setSavedFiles([]);
      localStorage.setItem('isSubscribed', 'false');
      localStorage.removeItem('subscriptionType');
      return { success: true };
    } catch (error) {
      console.error('Logout error:', error);
      return { success: false, error: error.message };
    }
  };

  // Update subscription (for admin/payment)
  const updateSubscription = async (userId, planType, durationInDays) => {
    console.log('📝 updateSubscription called with:', { userId, planType, durationInDays });
    
    if (!userId) {
      console.error('❌ No userId provided');
      return { success: false, error: 'No userId provided' };
    }
    
    // 🔥 FIX: Ensure planType is a string
    let finalPlanType = 'monthly'; // default fallback
    let finalDuration = 30; // default fallback
    
    if (planType && typeof planType === 'string' && planType !== 'undefined') {
      if (planType.toLowerCase().includes('yearly') || planType.toLowerCase().includes('annual')) {
        finalPlanType = 'yearly';
        finalDuration = 365;
      } else if (planType.toLowerCase().includes('monthly')) {
        finalPlanType = 'monthly';
        finalDuration = 30;
      } else if (planType.toLowerCase().includes('weekly')) {
        finalPlanType = 'weekly';
        finalDuration = 7;
      } else {
        finalPlanType = planType.toLowerCase();
      }
    }
    
    // Use durationDays if provided and valid
    if (durationInDays && !isNaN(parseInt(durationInDays))) {
      finalDuration = parseInt(durationInDays);
      if (finalDuration === 365) finalPlanType = 'yearly';
      else if (finalDuration === 30) finalPlanType = 'monthly';
      else if (finalDuration === 7) finalPlanType = 'weekly';
    }
    
    console.log('📝 Processed plan:', { finalPlanType, finalDuration });
    
    // Validate final values
    if (!finalPlanType || finalPlanType === 'undefined') {
      console.error('❌ Invalid planType:', finalPlanType);
      return { success: false, error: 'Invalid plan type' };
    }
    
    if (isNaN(finalDuration) || finalDuration <= 0) {
      console.error('❌ Invalid duration:', finalDuration);
      finalDuration = 30;
    }
    
    try {
      // Calculate end date
      const now = new Date();
      const endDate = new Date(now);
      endDate.setDate(now.getDate() + finalDuration);
      
      // Validate dates
      if (isNaN(now.getTime()) || isNaN(endDate.getTime())) {
        console.error('❌ Invalid date calculation');
        return { success: false, error: 'Invalid date calculation' };
      }
      
      const endDateISO = endDate.toISOString();
      console.log('📝 Start date:', now.toISOString());
      console.log('📝 End date:', endDateISO);
      
      const userRef = doc(db, 'users', userId);
      
      const updateData = {
        subscription: {
          type: finalPlanType,
          startDate: serverTimestamp(),
          endDate: endDateISO,
          isActive: true,
        },
        purchasedMockTests: 'all',
        purchasedQuizzes: 'all',
        lastSubscriptionAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };
      
      console.log('📝 Updating Firestore with:', updateData);
      await setDoc(userRef, updateData, { merge: true });
      console.log('✅ Firestore update successful');
      
      // Update local state
      setIsSubscribed(true);
      setSubscriptionType(finalPlanType);
      localStorage.setItem('isSubscribed', 'true');
      localStorage.setItem('subscriptionType', finalPlanType);
      
      // ❌ REMOVED: syncUserToSheet - Subscription update will be synced via hourly bulk sync
      
      return { success: true };
      
    } catch (error) {
      console.error('❌ Error updating subscription:', error);
      return { success: false, error: error.message };
    }
  };

  // Force refresh subscription status
  const refreshSubscription = async () => {
    if (user) {
      return await checkUserSubscription(user.uid);
    }
    return false;
  };

  // Auth state listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);

      if (currentUser) {
        console.log('✅ User logged in:', currentUser.email);

        // Firebase persists the session across reloads. Log a real `login` only
        // when the browser session has not already recorded this user, so a
        // refresh does not create endless login events.
        let seenUid = null;
        try { seenUid = sessionStorage.getItem(AUTH_SESSION_KEY); } catch { /* ignore */ }
        if (seenUid !== currentUser.uid) {
          logUserLogin(currentUser);
          try { sessionStorage.setItem(AUTH_SESSION_KEY, currentUser.uid); } catch { /* ignore */ }
        }

        try {
          const userDoc = await getDoc(doc(db, 'users', currentUser.uid));
          if (auth.currentUser?.uid !== currentUser.uid) return;
          setSavedFiles(userDoc.exists() ? userDoc.data().savedFiles || [] : []);
        } catch {
          if (auth.currentUser?.uid !== currentUser.uid) return;
          setSavedFiles([]);
        }

        await checkUserSubscription(currentUser.uid);

        // Keep LoggerX CRM's current saved-file snapshot in sync with the
        // authoritative D1 saved list. This is display state only, never an
        // entitlement source, and failures are ignored.
        import('../services/d1Service').then(({ getUserSavedFromD1 }) =>
          getUserSavedFromD1(currentUser.uid)
            .then((result) => {
              if (result?.success && Array.isArray(result.saved)) {
                syncSavedFilesSnapshot(result.saved.map((item) => ({
                  fileId: item.file_id,
                  fileName: item.file_name,
                  savedAt: item.saved_at
                })));
              }
            })
            .catch(() => {})
        ).catch(() => {});
      } else {
        try { sessionStorage.removeItem(AUTH_SESSION_KEY); } catch { /* ignore */ }
        setIsSubscribed(false);
        setSubscriptionType(null);
        setSavedFiles([]);
        localStorage.setItem('isSubscribed', 'false');
        localStorage.removeItem('subscriptionType');
      }

      setLoading(false);
    });

    return unsubscribe;
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isSubscribed,
        subscriptionType,
        savedFiles,
        setSavedFiles,
        loginWithGoogle,
        loginWithGoogleCredential,
        authError,
        logout,
        checkSubscription: checkUserSubscription,
        updateSubscription,
        refreshSubscription,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}
