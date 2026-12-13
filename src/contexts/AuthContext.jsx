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

export const AuthContext = createContext();

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [subscriptionType, setSubscriptionType] = useState(null);
  const [savedFiles, setSavedFiles] = useState([]);
  const [authError, setAuthError] = useState('');

  // Check subscription directly from Firestore
  // Legacy subscription flags must not grant commercial access.
  const checkUserSubscription = async () => {
    setIsSubscribed(false);
    setSubscriptionType(null);

    try {
      localStorage.removeItem('isSubscribed');
      localStorage.removeItem('subscriptionType');
    } catch {}

    return false;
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
  // Commercial entitlements are managed by SubscriptionX.
  const updateSubscription = async () => {
    return {
      success: false,
      error: 'Manage subscriptions through SubscriptionX'
    };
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
      if (import.meta.env.VITE_BOOKS_ENGINE_ENABLED === 'true') {
        import('../booksenginex/offline-storage').then(({ discardOtherAccounts }) => discardOtherAccounts(currentUser?.uid ?? null)).catch(() => {});
      }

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
