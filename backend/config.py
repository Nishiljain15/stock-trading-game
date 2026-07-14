"""
Firebase Admin SDK Configuration
=================================
This module initializes the Firebase Admin SDK exactly ONCE when imported.
Every other module (REST endpoints, matching engine, etc.) imports `db`
from here to read/write Firestore.

Why firebase-admin (server SDK) and not the client SDK?
------------------------------------------------------
The client SDK is for browsers/mobile apps and uses user credentials.
Our FastAPI backend is a *trusted server* — it needs full admin access
to read any user's data, update balances, and execute trades on behalf
of users. The Admin SDK uses a service account (private key) for this.
"""

import os

import firebase_admin
from firebase_admin import credentials, firestore
from dotenv import load_dotenv

# Load environment variables from .env file
load_dotenv()

# ---------------------------------------------------------------------------
# Initialize Firebase Admin SDK
# ---------------------------------------------------------------------------
# We use a service account JSON file (downloaded from Firebase Console).
# The path comes from our .env file so it's never hardcoded.
# ---------------------------------------------------------------------------

_service_account_path = os.getenv(
    "FIREBASE_SERVICE_ACCOUNT_PATH",
    "./firebase-service-account.json",
)

_cred = credentials.Certificate(_service_account_path)
firebase_admin.initialize_app(_cred)

# ---------------------------------------------------------------------------
# Firestore client — this is the single database handle used everywhere.
# Import it as:  from config import db
# ---------------------------------------------------------------------------
db = firestore.client()
