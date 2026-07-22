/**
 * AuthContext — Global Authentication State
 * ===========================================
 * This React Context does three things:
 *
 * 1. Listens to Firebase's `onAuthStateChanged` — fires whenever the user
 *    logs in, logs out, or their token refreshes. This keeps our UI in sync.
 *
 * 2. When a user is authenticated, it checks Firestore for their profile
 *    (`users/{uid}`). If the doc doesn't exist, they're a first-timer and
 *    need to enter their name.
 *
 * 3. Exposes `user`, `profile`, `loading`, and `needsName` to every
 *    component via useAuth() hook — no prop drilling needed.
 *
 * Why "use client"?
 * -----------------
 * Next.js App Router defaults to Server Components. But Firebase Auth and
 * React Context both require browser APIs (localStorage, window, useState),
 * so this must be a Client Component.
 */

"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { doc, getDoc, setDoc, serverTimestamp } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";

const AuthContext = createContext({});

// Initial balance for every new player: ₹1,00,000
const INITIAL_BALANCE = 100000;

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);       // Firebase Auth user object
  const [profile, setProfile] = useState(null);  // Firestore user document
  const [loading, setLoading] = useState(true);  // True until first auth check
  const [needsName, setNeedsName] = useState(false); // True for first-time users

  useEffect(() => {
    // Subscribe to auth state changes.
    // This fires ONCE on mount (with current state) and again on login/logout.
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        setUser(firebaseUser);

        // Check if this user already has a Firestore profile
        const userDocRef = doc(db, "users", firebaseUser.uid);
        const userSnap = await getDoc(userDocRef);

        if (userSnap.exists()) {
          setProfile(userSnap.data());
          setNeedsName(false);
        } else {
          // First-time user — no profile yet.
          // If they signed in with Google, we can use their display name
          // to auto-create the profile (skip the name modal).
          if (firebaseUser.displayName) {
            const profileData = {
              name: firebaseUser.displayName,
              balance: INITIAL_BALANCE,
              email: firebaseUser.email || null,
              watchlist: [],
              createdAt: serverTimestamp(),
            };
            await setDoc(userDocRef, profileData);
            setProfile(profileData);
            setNeedsName(false);
          } else {
            // No display name (e.g., phone auth) — show the name modal
            setProfile(null);
            setNeedsName(true);
          }
        }
      } else {
        // Logged out
        setUser(null);
        setProfile(null);
        setNeedsName(false);
      }

      setLoading(false);
    });

    // Cleanup: unsubscribe when component unmounts
    return () => unsubscribe();
  }, []);

  /**
   * Called when a first-time user submits their name.
   * Creates the Firestore user document with initial balance.
   */
  const saveUserName = async (name) => {
    if (!user) return;

    const userDocRef = doc(db, "users", user.uid);
    const profileData = {
      name: name.trim(),
      balance: INITIAL_BALANCE,
      phone: user.phoneNumber,
      watchlist: [],
      createdAt: serverTimestamp(),
    };

    await setDoc(userDocRef, profileData);
    setProfile(profileData);
    setNeedsName(false);
  };

  /**
   * Logout — clears Firebase session and all local state.
   */
  const logout = async () => {
    await signOut(auth);
    // onAuthStateChanged listener above will handle clearing state
  };

  return (
    <AuthContext.Provider
      value={{ user, profile, loading, needsName, saveUserName, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

/**
 * useAuth() hook — use this in any component to access auth state.
 *
 * Example:
 *   const { user, profile, loading, logout } = useAuth();
 */
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
