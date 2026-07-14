"""
StockGame Backend — FastAPI Entry Point
========================================
This is the main application module that ties everything together:
  - Initializes Firebase (via config import)
  - Configures CORS for frontend communication
  - Includes API routers (orders, etc.)
  - Provides a health check endpoint

Architecture:
  main.py          → App setup, CORS, router registration
  config.py        → Firebase Admin SDK init, Firestore client
  auth.py          → Token verification dependency
  models.py        → Pydantic request/response schemas
  routes/orders.py → REST endpoints for trading
"""

import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv

# Load .env BEFORE importing config (which needs FIREBASE_SERVICE_ACCOUNT_PATH)
load_dotenv()

# This import triggers Firebase Admin SDK initialization
from config import db  # noqa: E402
from routes.orders import router as orders_router  # noqa: E402


# ---------------------------------------------------------------------------
# Lifespan — runs on startup and shutdown
# ---------------------------------------------------------------------------
# In FastAPI, the lifespan context manager replaces the old @app.on_event
# pattern. It's the modern way to handle startup/shutdown logic.
# We'll add the Yahoo Finance WebSocket connection here in Step 7.
# ---------------------------------------------------------------------------

@asynccontextmanager
async def lifespan(app: FastAPI):
    # ── STARTUP ──
    print("🚀 StockGame Engine starting up...")
    print(f"✅ Firestore connected: {db is not None}")

    yield  # App is running — handles requests between startup and shutdown

    # ── SHUTDOWN ──
    print("🛑 StockGame Engine shutting down...")


# ---------------------------------------------------------------------------
# Create the FastAPI app
# ---------------------------------------------------------------------------

app = FastAPI(
    title="StockGame Engine",
    version="0.2.0",
    description="Real-time virtual stock trading engine with Firebase & WebSockets",
    lifespan=lifespan,
)


# ---------------------------------------------------------------------------
# CORS — allow our Next.js frontend to call this API
# ---------------------------------------------------------------------------
# Without CORS, the browser blocks cross-origin requests.
# In development: frontend is localhost:3000, backend is localhost:8000.
# In production: replace with your actual Vercel domain.
# ---------------------------------------------------------------------------

frontend_url = os.getenv("FRONTEND_URL", "http://localhost:3000")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        frontend_url,
        "http://localhost:3000",  # Dev fallback
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Register routers
# ---------------------------------------------------------------------------

app.include_router(orders_router)


# ---------------------------------------------------------------------------
# Health check — always keep this for load balancers & uptime monitors
# ---------------------------------------------------------------------------

@app.get("/health")
async def health_check():
    return {
        "status": "ok",
        "service": "stockgame-engine",
        "version": "0.2.0",
        "firebase": db is not None,
    }
