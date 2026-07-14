/**
 * Home Page (Dashboard)
 * ======================
 * This is the protected main page. It:
 *   1. Redirects unauthenticated users to /login
 *   2. Shows the NameModal if it's a first-time user
 *   3. Displays a placeholder dashboard (we'll build the real UI in Step 9)
 *
 * The auth check + redirect pattern here is the standard way to protect
 * pages in Next.js App Router with client-side auth.
 */

"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import NameModal from "@/components/NameModal";

export default function HomePage() {
  const router = useRouter();
  const { user, profile, loading, needsName, logout } = useAuth();

  // Redirect to login if not authenticated
  useEffect(() => {
    if (!loading && !user) {
      router.push("/login");
    }
  }, [user, loading, router]);

  // Loading state
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4">
          <div className="w-10 h-10 border-2 border-accent-blue border-t-transparent rounded-full animate-spin" />
          <p className="text-muted text-sm font-mono">Loading...</p>
        </div>
      </div>
    );
  }

  // Not logged in (will redirect via useEffect)
  if (!user) return null;

  return (
    <div className="min-h-screen bg-background">
      {/* Name modal for first-time users */}
      {needsName && <NameModal />}

      {/* Top bar */}
      <header className="border-b border-card-border bg-card-bg/50 backdrop-blur-sm sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-2 h-2 rounded-full bg-accent-green pulse-dot" />
            <h1 className="text-lg font-bold bg-gradient-to-r from-accent-blue to-accent-green bg-clip-text text-transparent">
              StockGame
            </h1>
          </div>

          {profile && (
            <div className="flex items-center gap-4">
              <div className="text-right">
                <p className="text-sm font-medium text-foreground">
                  {profile.name}
                </p>
                <p className="text-xs font-mono text-accent-green">
                  ₹{Number(profile.balance).toLocaleString("en-IN")}
                </p>
              </div>
              <button
                onClick={logout}
                className="text-xs text-muted hover:text-accent-red transition-colors px-3 py-1.5 rounded-lg border border-card-border hover:border-accent-red/30"
              >
                Logout
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Dashboard placeholder — real UI comes in Step 9 */}
      {profile && (
        <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
          <div className="glass-card p-8 text-center animate-fade-in-up">
            <div className="text-5xl mb-4">📈</div>
            <h2 className="text-2xl font-bold text-foreground mb-2">
              Welcome, {profile.name}!
            </h2>
            <p className="text-muted mb-4">
              Your trading terminal is almost ready.
            </p>
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-accent-green/10 border border-accent-green/20">
              <span className="w-2 h-2 rounded-full bg-accent-green pulse-dot" />
              <span className="text-sm font-mono text-accent-green">
                Balance: ₹{Number(profile.balance).toLocaleString("en-IN")}
              </span>
            </div>
          </div>
        </main>
      )}
    </div>
  );
}
