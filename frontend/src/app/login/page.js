/**
 * Login Page — Phone OTP Authentication
 * =======================================
 * Two-phase flow:
 *   Phase 1: User enters phone number → Firebase sends SMS
 *   Phase 2: User enters 6-digit OTP → Firebase verifies → redirect to home
 *
 * Firebase requires a reCAPTCHA verifier for phone auth (prevents abuse).
 * We use "invisible" mode so the user never sees a CAPTCHA challenge.
 *
 * If the user is already logged in, we redirect them to "/" immediately.
 */

"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { RecaptchaVerifier, signInWithPhoneNumber } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";

export default function LoginPage() {
  const router = useRouter();
  const { user, loading } = useAuth();

  // Form state
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [step, setStep] = useState("phone"); // "phone" | "otp"
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  // Store the confirmation result from Firebase
  const confirmationRef = useRef(null);
  const recaptchaRef = useRef(null);

  // Redirect if already logged in
  useEffect(() => {
    if (!loading && user) {
      router.push("/");
    }
  }, [user, loading, router]);

  /**
   * Initialize invisible reCAPTCHA verifier.
   * Must be called before signInWithPhoneNumber.
   */
  const setupRecaptcha = () => {
    if (recaptchaRef.current) return; // Already initialized

    recaptchaRef.current = new RecaptchaVerifier(auth, "recaptcha-container", {
      size: "invisible",
      callback: () => {
        // reCAPTCHA solved — will proceed with phone auth
      },
    });
  };

  /**
   * Phase 1: Send OTP to the entered phone number.
   */
  const handleSendOtp = async (e) => {
    e.preventDefault();
    setError("");

    // Validate: must be a valid Indian phone number
    const formatted = phone.startsWith("+") ? phone : `+91${phone}`;
    if (formatted.length < 12) {
      setError("Enter a valid 10-digit phone number");
      return;
    }

    setSending(true);

    try {
      setupRecaptcha();
      const confirmation = await signInWithPhoneNumber(
        auth,
        formatted,
        recaptchaRef.current
      );
      confirmationRef.current = confirmation;
      setStep("otp");
    } catch (err) {
      console.error("OTP send error:", err);
      if (err.code === "auth/too-many-requests") {
        setError("Too many attempts. Please wait a few minutes.");
      } else if (err.code === "auth/invalid-phone-number") {
        setError("Invalid phone number format.");
      } else {
        setError("Failed to send OTP. Please try again.");
      }
      // Reset reCAPTCHA on error so it can be retried
      if (recaptchaRef.current) {
        recaptchaRef.current.clear();
        recaptchaRef.current = null;
      }
    } finally {
      setSending(false);
    }
  };

  /**
   * Phase 2: Verify the OTP code entered by the user.
   */
  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setError("");

    if (otp.length !== 6) {
      setError("Enter the 6-digit code from your SMS");
      return;
    }

    setSending(true);

    try {
      await confirmationRef.current.confirm(otp);
      // Success! onAuthStateChanged in AuthContext will handle the rest.
      // The useEffect above will redirect to "/".
    } catch (err) {
      console.error("OTP verify error:", err);
      if (err.code === "auth/invalid-verification-code") {
        setError("Incorrect code. Please check and try again.");
      } else if (err.code === "auth/code-expired") {
        setError("Code expired. Please request a new one.");
        setStep("phone");
      } else {
        setError("Verification failed. Please try again.");
      }
    } finally {
      setSending(false);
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

        {/* Phone step */}
        {step === "phone" && (
          <form onSubmit={handleSendOtp} className="space-y-5">
            <div>
              <label
                htmlFor="phone-input"
                className="block text-sm font-medium text-muted mb-2"
              >
                Phone Number
              </label>
              <div className="flex gap-2">
                <span className="input-field w-16 text-center text-muted flex items-center justify-center shrink-0">
                  +91
                </span>
                <input
                  id="phone-input"
                  type="tel"
                  maxLength={10}
                  placeholder="9876543210"
                  value={phone}
                  onChange={(e) =>
                    setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))
                  }
                  className="input-field font-mono tracking-wider"
                  autoFocus
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={sending || phone.length < 10}
              className="btn-glow w-full py-3 px-6 rounded-xl bg-accent-blue text-white font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed disabled:transform-none transition-all"
            >
              {sending ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Sending OTP…
                </span>
              ) : (
                "Send OTP"
              )}
            </button>
          </form>
        )}

        {/* OTP step */}
        {step === "otp" && (
          <form onSubmit={handleVerifyOtp} className="space-y-5">
            <div>
              <label
                htmlFor="otp-input"
                className="block text-sm font-medium text-muted mb-2"
              >
                Enter 6-digit OTP
              </label>
              <input
                id="otp-input"
                type="text"
                maxLength={6}
                placeholder="● ● ● ● ● ●"
                value={otp}
                onChange={(e) =>
                  setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
                className="input-field text-center text-2xl font-mono tracking-[0.5em]"
                autoFocus
                required
              />
              <p className="text-xs text-muted mt-2">
                Sent to +91{phone}
                <button
                  type="button"
                  onClick={() => {
                    setStep("phone");
                    setOtp("");
                    setError("");
                    // Reset reCAPTCHA for retry
                    if (recaptchaRef.current) {
                      recaptchaRef.current.clear();
                      recaptchaRef.current = null;
                    }
                  }}
                  className="text-accent-blue ml-2 hover:underline"
                >
                  Change
                </button>
              </p>
            </div>

            <button
              type="submit"
              disabled={sending || otp.length < 6}
              className="btn-glow w-full py-3 px-6 rounded-xl bg-accent-green text-black font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed disabled:transform-none transition-all"
            >
              {sending ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="w-4 h-4 border-2 border-black border-t-transparent rounded-full animate-spin" />
                  Verifying…
                </span>
              ) : (
                "Verify & Login"
              )}
            </button>
          </form>
        )}

        {/* Error message */}
        {error && (
          <div className="mt-4 p-3 rounded-lg bg-accent-red/10 border border-accent-red/20 text-accent-red text-sm text-center">
            {error}
          </div>
        )}

        {/* Invisible reCAPTCHA container — required by Firebase */}
        <div id="recaptcha-container" />
      </div>
    </div>
  );
}
