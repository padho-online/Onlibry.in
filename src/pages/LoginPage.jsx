import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import logo from '../assets/logo.png';

// Google Identity Services client for the Firebase project. This is a public
// OAuth client id (it already appears in Firebase's own sign-in URL).
const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;

function LoginPage() {
  const { user, loginWithGoogle, loginWithGoogleCredential, loading, authError } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [gsiReady, setGsiReady] = useState(false);
  const gsiContainer = useRef(null);

  // Google's own button completes the OAuth dance in a first-party window and
  // returns an ID token, so it keeps working in browsers that block Firebase's
  // cross-origin auth handler. The Firebase popup/redirect flow stays as the
  // fallback when Google Identity Services cannot initialise.
  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return undefined;
    let cancelled = false;
    let timer;

    const init = () => {
      const gsi = window.google?.accounts?.id;
      if (!gsi || !gsiContainer.current) return false;
      try {
        gsi.initialize({
          client_id: GOOGLE_CLIENT_ID,
          ux_mode: 'popup',
          auto_select: false,
          cancel_on_tap_outside: true,
          callback: async (response) => {
            if (!response?.credential) return;
            setIsLoading(true);
            setError('');
            const result = await loginWithGoogleCredential(response.credential);
            setIsLoading(false);
            if (!result.success) setError(result.error || 'Google sign-in failed. Please try again.');
          },
        });
        gsiContainer.current.innerHTML = '';
        gsi.renderButton(gsiContainer.current, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          shape: 'pill',
          text: 'continue_with',
          logo_alignment: 'left',
          width: 320,
        });
        setGsiReady(true);
        return true;
      } catch (gsiError) {
        console.error('Google Identity Services unavailable:', gsiError);
        return false;
      }
    };

    if (!init()) {
      timer = setInterval(() => {
        if (cancelled || init()) clearInterval(timer);
      }, 300);
    }

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [loginWithGoogleCredential]);

  // Redirect if already logged in
  useEffect(() => {
    if (user && !loading) {
      const from = location.state?.from?.pathname || '/';
      navigate(from, { replace: true });
    }
  }, [user, loading, navigate, location]);

  useEffect(() => {
    if (authError) {
      setError(authError);
      setIsLoading(false);
    }
  }, [authError]);

  const handleGoogleLogin = async () => {
    setIsLoading(true);
    setError('');
    
    const result = await loginWithGoogle();

    if (result.success) {
      // A popup sign-in resolves here; the auth effect performs the redirect.
      // A redirect sign-in leaves the page, so keep the pending state.
      if (!result.redirecting) setIsLoading(false);
      return;
    }
    if (result.cancelled) {
      setIsLoading(false);
      return;
    }
    setError(result.error || 'Login failed. Please try again.');
    setIsLoading(false);
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center min-h-[60vh]">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-green-500 border-t-transparent rounded-full animate-spin mx-auto"></div>
          <p className="mt-4 text-gray-600 dark:text-gray-400">Loading...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex justify-center items-center min-h-[60vh]">
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl p-8 max-w-md w-full mx-4">
        <div className="text-center mb-8">
          <img 
            src={logo} 
            alt="Onlibry" 
            className="h-16 mx-auto mb-4"
          />
          <h1 className="text-2xl font-bold text-gray-800 dark:text-white">Welcome to Onlibry</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-2">
            Login to access educational resources, save files, and more
          </p>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400 rounded-lg text-sm">
            {error}
          </div>
        )}

        <div ref={gsiContainer} className={gsiReady ? 'flex justify-center' : 'hidden'} />

        {!gsiReady && (
          <button
            onClick={handleGoogleLogin}
            disabled={isLoading}
            className="w-full flex items-center justify-center gap-3 px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-700 dark:text-white hover:bg-gray-50 dark:hover:bg-gray-600 transition disabled:opacity-50"
          >
            <img
              src="https://www.google.com/favicon.ico"
              alt="Google"
              className="w-5 h-5"
            />
            <span>{isLoading ? 'Signing in...' : 'Continue with Google'}</span>
          </button>
        )}

        <div className="mt-6 text-center text-sm text-gray-500 dark:text-gray-400">
          <p>By continuing, you agree to our Terms of Service and Privacy Policy.</p>
        </div>

        {/* Benefits Section */}
        <div className="mt-8 p-4 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
          <h3 className="font-semibold text-gray-800 dark:text-white mb-3">Benefits of logging in:</h3>
          <ul className="space-y-2 text-sm text-gray-600 dark:text-gray-400">
            <li>✓ Unlimited access to all free resources</li>
            <li>✓ Save and bookmark your favorite files</li>
            <li>✓ Track your progress in mock tests</li>
            <li>✓ Get personalized recommendations</li>
            <li>✓ Subscribe to premium for full access</li>
          </ul>
        </div>
      </div>
    </div>
  );
}

export default LoginPage;
