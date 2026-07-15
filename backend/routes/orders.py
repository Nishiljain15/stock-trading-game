"""
Order Routes — REST Endpoints for Trading
===========================================
Endpoints:
  POST /api/orders       → Place a new immutable order
  GET  /api/orders       → List current user's orders
  GET  /api/balance      → Get current user's balance & profile
  GET  /api/global-log   → Get the global trade feed (all players)

Key design decisions:
  1. Orders are IMMUTABLE — once written, they cannot be edited or deleted.
  2. Balance check is a soft validation at placement time. The actual
     deduction happens in the Matching Engine (Step 8) when entry is hit.
  3. All endpoints require a valid Firebase ID token.
"""

from fastapi import APIRouter, Depends, HTTPException, status
from google.cloud.firestore_v1 import FieldFilter
from datetime import datetime, timezone

from config import db
from auth import get_current_user
from market_data import yahoo_client
from engine import engine
from models import (
    PlaceOrderRequest,
    OrderResponse,
    BalanceResponse,
    TradeLogEntry,
    OrderStatus,
)

router = APIRouter(prefix="/api", tags=["trading"])


# ---------------------------------------------------------------------------
# POST /api/orders — Place a new order
# ---------------------------------------------------------------------------
# This is the most critical endpoint. It:
#   1. Verifies the user is authenticated
#   2. Validates the request body via Pydantic
#   3. Checks the user's balance
#   4. Validates price logic (target vs stop-loss vs entry)
#   5. Writes the order to Firestore
#   6. Returns the created order
# ---------------------------------------------------------------------------

@router.post("/orders", response_model=OrderResponse, status_code=201)
async def place_order(
    order: PlaceOrderRequest,
    user: dict = Depends(get_current_user),
):
    uid = user["uid"]

    # ── 1. Fetch user profile from Firestore ──
    user_doc = db.collection("users").document(uid).get()
    if not user_doc.exists:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User profile not found. Complete registration first.",
        )

    user_data = user_doc.to_dict()
    balance = user_data.get("balance", 0)
    user_name = user_data.get("name", "Unknown")

    # ── 2. Validate price logic ──
    # For a BUY order:
    #   - Target should be ABOVE entry (you buy low, sell high)
    #   - Stop-loss should be BELOW entry (cut loss if it drops)
    # For a SELL (short) order:
    #   - Target should be BELOW entry (you sell high, buy low)
    #   - Stop-loss should be ABOVE entry (cut loss if it rises)

    if order.side == "BUY":
        if order.targetPrice <= order.entryPrice:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="BUY order: Target price must be above entry price.",
            )
        if order.stopLoss >= order.entryPrice:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="BUY order: Stop-loss must be below entry price.",
            )
    else:  # SELL
        if order.targetPrice >= order.entryPrice:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="SELL order: Target price must be below entry price.",
            )
        if order.stopLoss <= order.entryPrice:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="SELL order: Stop-loss must be above entry price.",
            )

    # ── 3. Soft balance check ──
    # The order's maximum risk is entry_price * quantity.
    # We check if the user can AFFORD to enter this position.
    required_amount = order.entryPrice * order.quantity
    if required_amount > balance:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Insufficient balance. Required: ₹{required_amount:,.2f}, "
                   f"Available: ₹{balance:,.2f}",
        )

    # ── 4. Write order to Firestore ──
    now = datetime.now(timezone.utc)
    order_data = {
        "userId": uid,
        "userName": user_name,
        "symbol": order.symbol.upper(),
        "side": order.side.value,
        "quantity": order.quantity,
        "entryPrice": order.entryPrice,
        "targetPrice": order.targetPrice,
        "stopLoss": order.stopLoss,
        "status": OrderStatus.PENDING.value,
        "createdAt": now,
        "executedAt": None,
        "pnl": None,
    }

    # add() auto-generates a unique document ID
    doc_ref = db.collection("orders").add(order_data)

    # doc_ref is a tuple: (timestamp, document_reference)
    order_id = doc_ref[1].id

    # ── 5. Notify Yahoo client to subscribe to this symbol ──
    # If this is a new symbol we weren't tracking, the Yahoo WS
    # will add it to the subscription in real-time.
    await yahoo_client.add_symbol(order.symbol.upper())

    # ── 6. Add to engine's in-memory cache for immediate matching ──
    engine.add_order(order_id, order_data)

    return OrderResponse(
        id=order_id,
        **order_data,
    )


# ---------------------------------------------------------------------------
# GET /api/orders — List current user's orders
# ---------------------------------------------------------------------------
# Returns all orders for the authenticated user, newest first.
# This lets the user see their pending, active, and completed orders.
# ---------------------------------------------------------------------------

@router.get("/orders", response_model=list[OrderResponse])
async def get_user_orders(
    user: dict = Depends(get_current_user),
):
    uid = user["uid"]

    orders_ref = (
        db.collection("orders")
        .where(filter=FieldFilter("userId", "==", uid))
        .order_by("createdAt", direction="DESCENDING")
        .limit(50)
    )

    orders = []
    for doc in orders_ref.stream():
        data = doc.to_dict()
        orders.append(OrderResponse(id=doc.id, **data))

    return orders


# ---------------------------------------------------------------------------
# GET /api/balance — Get current user's balance & profile
# ---------------------------------------------------------------------------

@router.get("/balance", response_model=BalanceResponse)
async def get_balance(
    user: dict = Depends(get_current_user),
):
    uid = user["uid"]

    user_doc = db.collection("users").document(uid).get()
    if not user_doc.exists:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User profile not found.",
        )

    data = user_doc.to_dict()
    return BalanceResponse(
        uid=uid,
        name=data.get("name", "Unknown"),
        balance=data.get("balance", 0),
    )


# ---------------------------------------------------------------------------
# GET /api/global-log — Global trade feed (all players)
# ---------------------------------------------------------------------------
# This powers the "live scoreboard" on the dashboard.
# Returns the most recent executed trades across ALL players.
# ---------------------------------------------------------------------------

@router.get("/global-log", response_model=list[TradeLogEntry])
async def get_global_log():
    # This endpoint is PUBLIC — no auth required.
    # Anyone can see the global trade feed (it's a scoreboard).
    log_ref = (
        db.collection("globalLog")
        .order_by("timestamp", direction="DESCENDING")
        .limit(50)
    )

    entries = []
    for doc in log_ref.stream():
        data = doc.to_dict()
        entries.append(TradeLogEntry(id=doc.id, **data))

    return entries
