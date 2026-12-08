import React, { useState, useEffect } from 'react';
import { SlidersHorizontal, CheckCircle2, AlertCircle, X, RotateCcw, Sparkles } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { guestState, updateGuestPreferences } from './guest';
import { clearDiscovery, requestAlgorithm } from './service';

export default function RecommendationPreferencesModal({ isOpen, onClose }) {
  const { user } = useAuth();
  const [active, setActive] = useState(true);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(null);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setMessage(null);
      setConfirmReset(false);
      return;
    }
    // Read current state
    if (!user) {
      setActive(guestState().enabled);
    }
  }, [isOpen, user]);

  if (!isOpen) return null;

  async function handleToggle(nextValue) {
    setLoading(true);
    setMessage(null);
    try {
      if (user) {
        await requestAlgorithm('algorithm_preferences', {
          method: 'POST',
          requireAuth: true,
          body: { enabled: nextValue }
        });
      } else {
        updateGuestPreferences({ enabled: nextValue });
      }
      setActive(nextValue);
      clearDiscovery();
      setMessage({
        type: 'success',
        text: nextValue
          ? 'Personalization enabled. Recommendations will adapt to your activity.'
          : 'Personalization disabled. Standard trending content will be shown.'
      });
    } catch {
      setMessage({ type: 'error', text: 'Could not update preferences. Please try again.' });
    } finally {
      setLoading(false);
    }
  }

  async function handleResetInterests() {
    setLoading(true);
    setMessage(null);
    try {
      if (user) {
        await requestAlgorithm('algorithm_preferences', {
          method: 'POST',
          requireAuth: true,
          body: { reset: true }
        });
      } else {
        updateGuestPreferences({ reset: true });
      }
      clearDiscovery();
      setConfirmReset(false);
      setMessage({
        type: 'success',
        text: 'Your interest history has been reset. Fresh recommendations will now load.'
      });
    } catch {
      setMessage({ type: 'error', text: 'Could not reset interests. Please try again.' });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs transition-opacity"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rec-pref-title"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-md w-full p-6 text-slate-800 space-y-5 animate-in fade-in zoom-in-95 duration-150"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="p-2 bg-emerald-100 text-emerald-800 rounded-xl">
              <SlidersHorizontal size={20} />
            </span>
            <div>
              <h2 id="rec-pref-title" className="text-lg font-bold text-slate-900">
                Recommendation Preferences
              </h2>
              <p className="text-xs text-slate-500">
                Customize your personalized study and reading feeds
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        {/* Status notification */}
        {message && (
          <div
            role="status"
            className={`p-3 rounded-xl text-xs font-medium flex items-center gap-2 ${
              message.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-red-50 text-red-800 border border-red-200'
            }`}
          >
            {message.type === 'success' ? (
              <CheckCircle2 size={16} className="shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle size={16} className="shrink-0 text-red-600" />
            )}
            <span>{message.text}</span>
          </div>
        )}

        {/* Personalization Toggle */}
        <div className="border border-slate-200 rounded-xl p-4 flex items-center justify-between gap-4 bg-slate-50/60">
          <div className="space-y-0.5">
            <span className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <Sparkles size={15} className="text-emerald-700" />
              Personalized Recommendations
            </span>
            <p className="text-xs text-slate-500 leading-relaxed">
              Tailors suggested files, mocks, and notes to your courses, subjects, and study progress.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={active}
            disabled={loading}
            onClick={() => handleToggle(!active)}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:ring-offset-2 ${
              active ? 'bg-emerald-600' : 'bg-slate-300'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                active ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Reset Interests Section */}
        <div className="border border-slate-200 rounded-xl p-4 space-y-3 bg-white">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Reset Interest History</h3>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              Clear your recorded topic preferences, view patterns, and category exploration to start fresh with default recommendations.
            </p>
          </div>

          {!confirmReset ? (
            <button
              type="button"
              disabled={loading}
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 transition"
            >
              <RotateCcw size={13} />
              Reset My Interests
            </button>
          ) : (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-2">
              <p className="text-xs font-medium text-amber-900">
                Are you sure you want to reset your interest profile? This cannot be undone.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleResetInterests}
                  className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-semibold transition"
                >
                  Yes, Reset
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => setConfirmReset(false)}
                  className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-medium transition"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end pt-1 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold transition"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
