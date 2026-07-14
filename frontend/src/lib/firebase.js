/**
 * Firebase Client SDK Configuration
 * ===================================
 * This runs in the BROWSER (client-side). It uses the public Firebase config
 * (API key, project ID, etc.) — these are NOT secrets. They're designed to be
 * public; Firebase Security Rules protect your data, not these keys.
 *
 * We export two things:
 *   1. `auth` — for Phone OTP authentication
 *   2. `db`   — for Firestore reads (e.g., listening to globalLog in real-time)
 *
 * ⚠️  REPLACE the placeholder values below with YOUR config from:
 *     Firebase Console → Project Settings → General → Your Apps → Web
 */

import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.firebasestorage.app",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID",
};

const app = initializeApp(firebaseConfig);

// Auth instance — used in the OTP login flow (Step 3)
export const auth = getAuth(app);

// Firestore instance — used for real-time listeners on the frontend
export const db = getFirestore(app);
