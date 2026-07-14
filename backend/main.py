"""
StockGame Backend — FastAPI Entry Point

This is the main application module. Right now it's a skeleton
with a single health-check endpoint. We'll layer in:
  - REST endpoints (Step 5)
  - Client WebSockets (Step 6)
  - Yahoo Finance WebSocket consumer (Step 7)
  - The Matching Engine (Step 8)
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(
    title="StockGame Engine",
    version="0.1.0",
    description="Real-time virtual stock trading engine",
)

# ---------------------------------------------------------------------------
# CORS — allow our Next.js frontend to talk to this API.
# In production, replace the wildcard with your actual Vercel domain.
# ---------------------------------------------------------------------------
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Will lock down in Step 11 (deployment)
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Health check — the simplest possible endpoint to verify the server is alive.
# Every production service needs one; load balancers & uptime monitors hit it.
# ---------------------------------------------------------------------------
@app.get("/health")
async def health_check():
    return {"status": "ok", "service": "stockgame-engine"}
