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
from engine import engine  # noqa: E402


# ---------------------------------------------------------------------------
# Lifespan — runs on startup and shutdown
# ---------------------------------------------------------------------------
# On startup:
#   1. Load active orders from Firestore into the engine's in-memory cache
#   2. Wire the engine's on_tick as the Yahoo client's callback
#   3. Launch the Yahoo Finance WebSocket as a background task
#
# This is the moment where all the pieces connect:
#   Yahoo WS tick → engine.on_tick() → check orders → execute trades
#                                                    → update Firestore
#                                                    → broadcast to frontends
# ---------------------------------------------------------------------------

@asynccontextmanager
async def lifespan(app: FastAPI):
    # ── STARTUP ──
    print("🚀 StockGame Engine starting up...")
    print(f"✅ Firestore connected: {db is not None}")

    # 1. Load active orders into the matching engine's in-memory cache
    engine.load_from_firestore()

    # 2. Wire the engine as the tick handler (replaces the placeholder)
    yahoo_client.on_tick = engine.on_tick

    # 2b. Evaluate pending orders against current REST prices in the background
    # so a slow/unavailable Yahoo response never blocks API startup.
    async def _seed_prices():
        import yfinance as yf

        remaining = set(engine.tracked_symbols)
        max_attempts = 3

        for attempt in range(1, max_attempts + 1):
            if not remaining:
                return

            for symbol in list(remaining):
                try:
                    price = await asyncio.wait_for(
                        asyncio.to_thread(
                            lambda sym=symbol: getattr(
                                yf.Ticker(sym).fast_info, "last_price", None
                            )
                        ),
                        timeout=5,
                    )
                    if price and price > 0:
                        await engine.on_tick({"symbol": symbol, "price": float(price)})
                        remaining.remove(symbol)
                        print(f"⚡ Seeded {symbol} @ {price}")
                    else:
                        print(f"⚠️  No seed price available for {symbol}")
                except asyncio.TimeoutError:
                    print(
                        f"⚠️  Seed price timed out for {symbol} "
                        f"(attempt {attempt}/{max_attempts})"
                    )
                except Exception as e:
                    print(
                        f"⚠️  Seed price failed for {symbol} "
                        f"(attempt {attempt}/{max_attempts}): {e}"
                    )

            if remaining and attempt < max_attempts:
                await asyncio.sleep(10)

        if remaining:
            print(
                f"⚠️  Initial price unavailable for {sorted(remaining)}; "
                "the live Yahoo stream will keep retrying."
            )

    seed_task = asyncio.create_task(_seed_prices())

    # 3. Launch Yahoo Finance WebSocket as a background task
    yahoo_task = asyncio.create_task(yahoo_client.start())
    print("📊 Yahoo Finance background task launched.")

    yield  # App is running — handles requests between startup and shutdown

    # ── SHUTDOWN ──
    print("🛑 StockGame Engine shutting down...")
    await yahoo_client.stop()
    seed_task.cancel()
    yahoo_task.cancel()
    try:
        await seed_task
    except asyncio.CancelledError:
        pass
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
    version="0.5.0",
    description="Spot + short trading simulator with live NSE prices",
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

# Browsers treat localhost and 127.0.0.1 as different origins — allow both in dev.
_dev_origins = {
    frontend_url,
    "http://localhost:3000",
    "http://127.0.0.1:3000",
}

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(_dev_origins),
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
        "version": "0.5.0",
        "firebase": db is not None,
        "ws_clients": manager.client_count,
        "active_orders": engine.active_order_count,
        "tracked_symbols": list(engine.tracked_symbols),
    }
