"""
Authentication Dependency
==========================
This module provides a FastAPI dependency that verifies Firebase ID tokens.

How it works:
1. The frontend gets an ID token from Firebase Auth after OTP login.
2. It sends this token in the Authorization header: "Bearer <token>"
3. This dependency extracts and verifies the token using firebase-admin.
4. If valid, it returns the decoded token dict (contains uid, phone, etc.)
5. If invalid, it raises HTTP 401.

Usage in any endpoint:
    @app.get("/protected")
    async def protected_route(user: dict = Depends(get_current_user)):
        uid = user["uid"]
        ...

Why verify on the backend?
--------------------------
The frontend Firebase SDK confirms the user is logged in on the CLIENT.
But anyone can send a fake request to our API with curl. The backend
MUST independently verify the token to ensure the request is legitimate.
Firebase Admin SDK does this by checking the token's cryptographic
signature against Google's public keys.
"""

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from firebase_admin import auth

# HTTPBearer extracts the token from "Authorization: Bearer <token>" header.
# It also auto-generates the 🔒 lock icon in FastAPI's /docs page.
security_scheme = HTTPBearer()


async def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security_scheme),
) -> dict:
    """
    Verify the Firebase ID token and return the decoded payload.

    Returns a dict like:
    {
        "uid": "abc123",
        "phone_number": "+919876543210",
        "firebase": { "sign_in_provider": "phone" },
        ...
    }
    """
    token = credentials.credentials

    try:
        decoded_token = auth.verify_id_token(token)
        return decoded_token

    except auth.ExpiredIdTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token has expired. Please login again.",
        )
    except auth.InvalidIdTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token.",
        )
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials.",
        )
