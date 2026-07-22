/**
 * Login Page — Google Sign-In
 * =============================
 * Simple one-click Google login using Firebase Auth.
 *
 * Flow:
 *   1. User clicks "Sign in with Google"
 *   2. Firebase opens Google's OAuth popup
 *   3. User selects their Google account
 *   4. Firebase returns the authenticated user (with uid)
 *   5. onAuthStateChanged in AuthContext picks it up
 *   6. Redirect to dashboard (AuthContext checks for name)
 *
 * Why Google instead of Phone OTP?
 *   - No SMS costs or daily OTP limits
 *   - Faster UX (one click vs two steps)
 *   - Works on all devices without phone number
 *   - Backend doesn't care — verify_id_token works for any auth method
 */

"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { GoogleAuthProvider, signInWithPopup } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";

const googleProvider = new GoogleAuthProvider();

export default function LoginPage() {
  const router = useRouter();
  const { user, loading } = useAuth();

  const [error, setError] = useState("");
  const [signing, setSigning] = useState(false);

  // Redirect if already logged in
  useEffect(() => {
    if (!loading && user) {
      router.push("/");
    }
  }, [user, loading, router]);

  /**
   * Trigger Google Sign-In popup.
   * Firebase handles the entire OAuth flow — we just call signInWithPopup.
   */
  const handleGoogleSignIn = async () => {
    setError("");
    setSigning(true);

    try {
      await signInWithPopup(auth, googleProvider);
      // Success! onAuthStateChanged in AuthContext handles the rest.
      // The useEffect above will redirect to "/".
    } catch (err) {
      console.error("Google sign-in error:", err);

      if (err.code === "auth/popup-closed-by-user") {
        setError("Sign-in cancelled. Please try again.");
      } else if (err.code === "auth/popup-blocked") {
        setError("Popup blocked by browser. Please allow popups.");
      } else if (err.code === "auth/api-key-not-valid.-please-pass-a-valid-api-key.") {
        setError("Firebase API key is invalid. Check your config.");
      } else {
        setError(err.message || "Sign-in failed. Please try again.");
      }
    } finally {
      setSigning(false);
    }
  };

  // Show nothing while checking auth state
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="w-8 h-8 border-2 border-accent-blue border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4 relative overflow-hidden">
      {/* Background gradient orbs */}
      <div className="absolute top-[-20%] left-[-10%] w-[500px] h-[500px] rounded-full bg-accent-blue/5 blur-3xl pointer-events-none" />
      <div className="absolute bottom-[-20%] right-[-10%] w-[500px] h-[500px] rounded-full bg-accent-green/5 blur-3xl pointer-events-none" />

      <div className="glass-card p-8 sm:p-10 w-full max-w-md animate-fade-in-up relative z-10">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 mb-4">
            <div className="w-3 h-3 rounded-full bg-accent-green pulse-dot" />
            <span className="text-xs font-mono text-muted uppercase tracking-widest">
              Live Trading
            </span>
          </div>
          <h1 className="text-3xl font-bold tracking-tight bg-gradient-to-r from-accent-blue to-accent-green bg-clip-text text-transparent">
            StockGame
          </h1>
          <p className="text-muted mt-2 text-sm">
            Virtual NSE trading with real-time prices
          </p>
        </div>

        {/* Google Sign-In Button */}
        <button
          onClick={handleGoogleSignIn}
          disabled={signing}
          className="btn-glow w-full py-3.5 px-6 rounded-xl bg-white text-gray-800 font-semibold text-sm flex items-center justify-center gap-3 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
        >
          {signing ? (
            <span className="flex items-center gap-2">
              <span className="w-5 h-5 border-2 border-gray-400 border-t-transparent rounded-full animate-spin" />
              Signing in…
            </span>
          ) : (
            <>
              {/* Google "G" logo */}
              <svg width="20" height="20" viewBox="0 0 24 24">
                <path
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
                  fill="#4285F4"
                />
                <path
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  fill="#34A853"
                />
                <path
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  fill="#FBBC05"
                />
                <path
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  fill="#EA4335"
                />
              </svg>
              Sign in with Google
            </>
          )}
        </button>

        {/* Divider */}
        <div className="flex items-center gap-3 my-6">
          <div className="flex-1 h-px bg-card-border" />
          <span className="text-xs text-muted">secure login via Firebase</span>
          <div className="flex-1 h-px bg-card-border" />
        </div>

        {/* Info */}
        <div className="text-center space-y-2">
          <p className="text-xs text-muted">
            🏦 Start with <span className="text-accent-green font-mono font-semibold">₹1,00,000</span> virtual money
          </p>
          <p className="text-xs text-muted">
            📈 Trade NSE stocks with real-time prices
          </p>
          <p className="text-xs text-muted">
            🏆 Compete on the live scoreboard
          </p>
        </div>

        {/* Error message */}
        {error && (
          <div className="mt-4 p-3 rounded-lg bg-accent-red/10 border border-accent-red/20 text-accent-red text-sm text-center">
            {error}
          </div>
        )}
      </div>
    </div>
  );
}
