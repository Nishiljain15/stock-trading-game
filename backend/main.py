"""
StockGame Backend — FastAPI Entry Point
========================================
This is the main application module that ties everything together:
  - Initializes Firebase (via config import)
  - Configures CORS for frontend communication
  - Includes API routers (orders, etc.)
  - WebSocket endpoint for real-time trade events
  - Provides a health check endpoint

Architecture:
  main.py          → App setup, CORS, router registration, WebSocket endpoint
  config.py        → Firebase Admin SDK init, Firestore client
  auth.py          → Token verification dependency
  models.py        → Pydantic request/response schemas
  routes/orders.py → REST endpoints for trading
  ws_manager.py    → ConnectionManager for WebSocket broadcast
"""

import asyncio
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv

# Load .env BEFORE importing config (which needs FIREBASE_SERVICE_ACCOUNT_PATH)
load_dotenv()

# This import triggers Firebase Admin SDK initialization
from config import db  # noqa: E402
from routes.orders import router as orders_router  # noqa: E402
from ws_manager import manager  # noqa: E402
from market_data import yahoo_client  # noqa: E402


# ---------------------------------------------------------------------------
# Lifespan — runs on startup and shutdown
# ---------------------------------------------------------------------------
# The lifespan context manager is the modern way to handle startup/shutdown.
# On startup, we launch the Yahoo Finance WebSocket as a background task.
# On shutdown, we gracefully stop it.
#
# KEY CONCEPT: asyncio.create_task()
# This schedules the yahoo_client.start() coroutine to run concurrently
# with the FastAPI request handlers. It does NOT block — the server
# starts accepting requests immediately while the Yahoo WS runs in
# the background on the same event loop.
# ---------------------------------------------------------------------------

@asynccontextmanager
async def lifespan(app: FastAPI):
    # ── STARTUP ──
    print("🚀 StockGame Engine starting up...")
    print(f"✅ Firestore connected: {db is not None}")

    # Launch Yahoo Finance WebSocket as a background task.
    # asyncio.create_task() returns immediately — the task runs concurrently.
    yahoo_task = asyncio.create_task(yahoo_client.start())
    print("📊 Yahoo Finance background task launched.")

    yield  # App is running — handles requests between startup and shutdown

    # ── SHUTDOWN ──
    print("🛑 StockGame Engine shutting down...")
    await yahoo_client.stop()
    yahoo_task.cancel()
    try:
        await yahoo_task
    except asyncio.CancelledError:
        pass
    print("✅ Yahoo Finance client stopped.")


# ---------------------------------------------------------------------------
# Create the FastAPI app
# ---------------------------------------------------------------------------

app = FastAPI(
    title="StockGame Engine",
    version="0.3.0",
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
# WebSocket Endpoint — /ws/trades
# ---------------------------------------------------------------------------
# Frontend clients connect here to receive real-time trade events.
#
# How it works:
#   1. Browser opens: new WebSocket("ws://localhost:8000/ws/trades")
#   2. Server accepts and adds to ConnectionManager's set
#   3. Connection stays open (keep-alive loop)
#   4. When Matching Engine executes a trade → manager.broadcast(event)
#   5. This endpoint's send_text pushes it to the browser
#   6. On disconnect (browser close, network drop) → cleanup
# ---------------------------------------------------------------------------

@app.websocket("/ws/trades")
async def websocket_trades(websocket: WebSocket):
    await manager.connect(websocket)
    try:
        while True:
            # Keep the connection alive by waiting for any client message.
            # The frontend can send "ping" or anything — we just need the
            # receive loop to detect disconnects.
            await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(websocket)
    except Exception:
        # Catch-all for unexpected errors (network resets, etc.)
        manager.disconnect(websocket)


# ---------------------------------------------------------------------------
# Health check — always keep this for load balancers & uptime monitors
# ---------------------------------------------------------------------------

@app.get("/health")
async def health_check():
    return {
        "status": "ok",
        "service": "stockgame-engine",
        "version": "0.3.0",
        "firebase": db is not None,
        "ws_clients": manager.client_count,
    }
