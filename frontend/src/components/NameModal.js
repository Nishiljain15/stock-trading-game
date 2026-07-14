/**
 * NameModal — First-Time User Name Capture
 * ==========================================
 * When a user logs in via OTP for the very first time, their Firestore
 * document doesn't exist yet. This modal appears as an overlay, captures
 * their display name, and creates their profile with ₹1,00,000 balance.
 *
 * This is NOT a separate page — it's a modal overlay on top of the
 * dashboard, so the user feels like they're already "inside" the app.
 */

"use client";

import { useState } from "react";
import { useAuth } from "@/context/AuthContext";

export default function NameModal() {
  const { saveUserName } = useAuth();
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setError("Name must be at least 2 characters");
      return;
    }
    if (trimmed.length > 30) {
      setError("Name must be 30 characters or less");
      return;
    }

    setSaving(true);
    try {
      await saveUserName(trimmed);
    } catch (err) {
      console.error("Save name error:", err);
      setError("Failed to save. Please try again.");
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="glass-card p-8 w-full max-w-sm animate-fade-in-up">
        {/* Celebration icon */}
        <div className="text-center mb-6">
          <div className="text-4xl mb-3">🎉</div>
          <h2 className="text-xl font-bold text-foreground">
            Welcome to StockGame!
          </h2>
          <p className="text-sm text-muted mt-2">
            You start with{" "}
            <span className="text-accent-green font-semibold font-mono">
              ₹1,00,000
            </span>
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="name-input"
              className="block text-sm font-medium text-muted mb-2"
            >
              What should we call you?
            </label>
            <input
              id="name-input"
              type="text"
              placeholder="Enter your name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={30}
              className="input-field"
              autoFocus
              required
            />
          </div>

          {error && (
            <p className="text-accent-red text-sm text-center">{error}</p>
          )}

          <button
            type="submit"
            disabled={saving || name.trim().length < 2}
            className="btn-glow w-full py-3 px-6 rounded-xl bg-accent-green text-black font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed disabled:transform-none transition-all"
          >
            {saving ? (
              <span className="flex items-center justify-center gap-2">
                <span className="w-4 h-4 border-2 border-black border-t-transparent rounded-full animate-spin" />
                Creating account…
              </span>
            ) : (
              "Start Trading →"
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
