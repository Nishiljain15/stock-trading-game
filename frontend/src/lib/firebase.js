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
  apiKey: "AIzaSyDGzkgmXDiqZ6tNBTS6mX0fADS9gX3X2hU",
  authDomain: "myproj-16779.firebaseapp.com",
  databaseURL: "https://myproj-16779-default-rtdb.firebaseio.com",
  projectId: "myproj-16779",
  storageBucket: "myproj-16779.firebasestorage.app",
  messagingSenderId: "271380128918",
  appId: "1:271380128918:web:b32eb9ac7eba98aed90eb7",
  measurementId: "G-9LGC8VY0C4"
};


const app = initializeApp(firebaseConfig);

// Auth instance — used in the OTP login flow (Step 3)
export const auth = getAuth(app);

// Firestore instance — used for real-time listeners on the frontend
export const db = getFirestore(app);
