"""Quick script to test if Firebase Admin SDK can verify tokens at all."""
import os
import sys
from dotenv import load_dotenv
load_dotenv()

import firebase_admin
from firebase_admin import credentials, auth

# Check if already initialized
if not firebase_admin._apps:
    _service_account_path = os.getenv(
        "FIREBASE_SERVICE_ACCOUNT_PATH",
        "./firebase-service-account.json",
    )
    print(f"Service account path: {_service_account_path}")
    print(f"File exists: {os.path.exists(_service_account_path)}")
    _cred = credentials.Certificate(_service_account_path)
    app = firebase_admin.initialize_app(_cred)
else:
    app = firebase_admin.get_app()

print(f"Firebase app name: {app.name}")
print(f"Firebase project ID: {app.project_id}")

# List some users to verify Firebase Admin SDK works
print("\n--- Listing Firebase Auth users ---")
try:
    page = auth.list_users(max_results=5)
    for user in page.users:
        print(f"  UID: {user.uid}, Email: {user.email}, Phone: {user.phone_number}, Provider: {[p.provider_id for p in user.provider_data]}")
    if not page.users:
        print("  (no users found)")
except Exception as e:
    print(f"  ERROR listing users: {type(e).__name__}: {e}")

# If a token is provided as arg, try to verify it
if len(sys.argv) > 1:
    token = sys.argv[1]
    print(f"\n--- Verifying token ---")
    print(f"Token length: {len(token)}")
    print(f"Token prefix: {token[:80]}...")
    try:
        decoded = auth.verify_id_token(token, check_revoked=False)
        print(f"✅ Token is VALID!")
        print(f"  UID: {decoded.get('uid')}")
        print(f"  Email: {decoded.get('email')}")
        print(f"  Phone: {decoded.get('phone_number')}")
        print(f"  Provider: {decoded.get('firebase', {}).get('sign_in_provider')}")
    except Exception as e:
        print(f"❌ Token verification FAILED: {type(e).__name__}: {e}")
