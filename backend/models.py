"""
Pydantic Models — Request & Response Schemas
==============================================
Pydantic models serve two purposes:
1. VALIDATION — FastAPI automatically rejects requests that don't match
   the schema (wrong types, missing fields, values out of range).
2. DOCUMENTATION — FastAPI uses these to generate the /docs page with
   exact request/response examples.

Why is this important for a trading app?
----------------------------------------
Imagine a user sends quantity: -5 or entryPrice: "hello". Without
validation, that garbage data goes straight into Firestore and corrupts
the game. Pydantic catches it at the API boundary.
"""

from enum import Enum
from typing import Optional
from pydantic import BaseModel, Field
from datetime import datetime


# ---------------------------------------------------------------------------
# Enums — constrain values to a fixed set
# ---------------------------------------------------------------------------

class OrderSide(str, Enum):
    """BUY or SELL — no other values allowed."""
    BUY = "BUY"
    SELL = "SELL"


class OrderStatus(str, Enum):
    """
    Order lifecycle:
    PENDING     → waiting for entry price to be hit
    ENTRY_HIT   → position is active (entry price was touched)
    TARGET_HIT  → profit booked (target price was touched)
    STOPLOSS_HIT → loss cut (stop-loss price was touched)
    """
    PENDING = "PENDING"
    ENTRY_HIT = "ENTRY_HIT"
    TARGET_HIT = "TARGET_HIT"
    STOPLOSS_HIT = "STOPLOSS_HIT"


# ---------------------------------------------------------------------------
# Request Models — what the frontend sends us
# ---------------------------------------------------------------------------

class PlaceOrderRequest(BaseModel):
    """
    Request body for placing a new order.

    Example for a BUY order on Reliance:
    - symbol: "RELIANCE.NS"
    - side: "BUY"
    - quantity: 10
    - entryPrice: 2450.00  (buy when price drops to this)
    - targetPrice: 2500.00 (sell for profit at this)
    - stopLoss: 2420.00    (sell to cut loss at this)
    """
    symbol: str = Field(
        ...,
        min_length=1,
        max_length=30,
        description="NSE stock symbol, e.g. RELIANCE.NS",
        examples=["RELIANCE.NS", "TCS.NS", "INFY.NS"],
    )
    side: OrderSide = Field(
        ...,
        description="BUY or SELL",
    )
    quantity: int = Field(
        ...,
        gt=0,
        le=1000,
        description="Number of shares (1-1000)",
    )
    entryPrice: float = Field(
        ...,
        gt=0,
        description="Price at which the order triggers",
    )
    targetPrice: float = Field(
        ...,
        gt=0,
        description="Price at which profit is booked",
    )
    stopLoss: float = Field(
        ...,
        gt=0,
        description="Price at which loss is cut",
    )


# ---------------------------------------------------------------------------
# Response Models — what we send back to the frontend
# ---------------------------------------------------------------------------

class OrderResponse(BaseModel):
    """Full order object returned after placement or in listings."""
    id: str
    userId: str
    userName: str
    symbol: str
    side: OrderSide
    quantity: int
    entryPrice: float
    targetPrice: float
    stopLoss: float
    status: OrderStatus
    createdAt: Optional[datetime] = None
    executedAt: Optional[datetime] = None
    pnl: Optional[float] = None


class BalanceResponse(BaseModel):
    """User's current wallet balance."""
    uid: str
    name: str
    balance: float


class TradeLogEntry(BaseModel):
    """A single entry in the global trade feed."""
    id: str
    orderId: str
    userId: str
    userName: str
    symbol: str
    side: str
    event: str
    price: float
    pnl: Optional[float] = None
    timestamp: Optional[datetime] = None
