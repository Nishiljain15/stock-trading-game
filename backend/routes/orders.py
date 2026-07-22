"""
Trading API — open/close/cancel, portfolio, watchlist, leaderboard, chart.
"""

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from google.cloud.firestore_v1 import FieldFilter

from config import db
from auth import get_current_user
from market_data import yahoo_client
from engine import engine, unrealized_pnl
from models import (
    PlaceOrderRequest,
    ClosePositionRequest,
    WatchlistRequest,
    OrderResponse,
    PositionResponse,
    PortfolioSummary,
    BalanceResponse,
    TradeLogEntry,
    LeaderboardEntry,
    ChartResponse,
    ChartBar,
    OrderStatus,
    OrderAction,
    PositionType,
    PositionStatus,
)

router = APIRouter(prefix="/api", tags=["trading"])

INITIAL_BALANCE = 100_000


def _live_price(symbol: str) -> Optional[float]:
    # A silent/disconnected Yahoo stream must not leave portfolio valuation
    # pinned to its final tick forever. Fresh ticks are preferred; after three
    # seconds, fall back to a new REST quote.
    cached = engine.last_price(symbol, max_age=3)
    if cached:
        return cached
    try:
        import yfinance as yf

        price = getattr(yf.Ticker(symbol).fast_info, "last_price", None)
        if price and price > 0:
            price = float(price)
            engine.record_price(symbol, price)
            return price
    except Exception:
        pass
    return None


def _enrich_position(doc_id: str, data: dict) -> PositionResponse:
    symbol = data["symbol"]
    entry = float(data["entryPrice"])
    qty = int(data["quantity"])
    ptype = data["positionType"]
    price = _live_price(symbol) if data.get("status") == "OPEN" else None
    pnl = None
    pnl_pct = None
    mv = None
    if price and qty > 0:
        pnl = unrealized_pnl(ptype, entry, price, qty)
        cost = entry * qty
        pnl_pct = round((pnl / cost) * 100, 2) if cost else 0.0
        mv = round(price * qty, 2)

    clean = {k: v for k, v in data.items() if k != "id"}
    return PositionResponse(
        id=doc_id,
        currentPrice=price,
        pnl=pnl,
        pnlPercent=pnl_pct,
        marketValue=mv,
        **clean,
    )


def _order_response(doc_id: str, data: dict) -> OrderResponse:
    clean = {k: v for k, v in data.items() if k != "id"}
    # Drop non-schema fields
    clean.pop("cancelReason", None)
    return OrderResponse(id=doc_id, **clean)


# ── Place open order ─────────────────────────────────────────────────────

@router.post("/orders", response_model=OrderResponse, status_code=201)
async def place_order(
    body: PlaceOrderRequest,
    user: dict = Depends(get_current_user),
):
    uid = user["uid"]
    user_doc = db.collection("users").document(uid).get()
    if not user_doc.exists:
        raise HTTPException(404, "User profile not found. Complete registration first.")

    user_data = user_doc.to_dict()
    balance = float(user_data.get("balance", 0))
    user_name = user_data.get("name", "Unknown")
    symbol = body.symbol.upper().strip()
    notional = body.entryPrice * body.quantity

    if notional > balance:
        raise HTTPException(
            400,
            f"Insufficient cash. Need ₹{notional:,.2f}, available ₹{balance:,.2f}",
        )

    now = datetime.now(timezone.utc)
    order_data = {
        "userId": uid,
        "userName": user_name,
        "symbol": symbol,
        "action": OrderAction.OPEN.value,
        "positionType": body.positionType.value,
        "quantity": body.quantity,
        "limitPrice": body.entryPrice,
        "targetPrice": body.targetPrice,
        "stopLoss": body.stopLoss,
        "status": OrderStatus.PENDING.value,
        "positionId": None,
        "filledPrice": None,
        "createdAt": now,
        "executedAt": None,
        "canceledAt": None,
    }

    _, doc_ref = db.collection("orders").add(order_data)
    order_id = doc_ref.id

    await yahoo_client.add_symbol(symbol)
    engine.add_pending_order(order_id, order_data)

    # Immediate fill if market already through limit
    price = _live_price(symbol)
    if price:
        await engine.on_tick({"symbol": symbol, "price": price})

    fresh = db.collection("orders").document(order_id).get().to_dict() or order_data
    return _order_response(order_id, fresh)


# ── Cancel pending order ─────────────────────────────────────────────────

@router.post("/orders/{order_id}/cancel", response_model=OrderResponse)
async def cancel_order(order_id: str, user: dict = Depends(get_current_user)):
    uid = user["uid"]
    doc = db.collection("orders").document(order_id).get()
    if not doc.exists:
        raise HTTPException(404, "Order not found")

    data = doc.to_dict()
    if data.get("userId") != uid:
        raise HTTPException(403, "Not your order")
    if data.get("status") != OrderStatus.PENDING.value:
        raise HTTPException(400, "Only pending orders can be canceled")

    now = datetime.now(timezone.utc)
    db.collection("orders").document(order_id).update({
        "status": OrderStatus.CANCELED.value,
        "canceledAt": now,
        "cancelReason": "User canceled",
    })
    engine.remove_pending(data["symbol"], order_id)

    data["status"] = OrderStatus.CANCELED.value
    data["canceledAt"] = now
    return _order_response(order_id, data)


# ── Close position (market) ──────────────────────────────────────────────

@router.post("/positions/{position_id}/close")
async def close_position(
    position_id: str,
    body: ClosePositionRequest,
    user: dict = Depends(get_current_user),
):
    uid = user["uid"]
    doc = db.collection("positions").document(position_id).get()
    if not doc.exists:
        raise HTTPException(404, "Position not found")

    data = doc.to_dict()
    if data.get("userId") != uid:
        raise HTTPException(403, "Not your position")
    if data.get("status") != PositionStatus.OPEN.value:
        raise HTTPException(400, "Position is not open")

    qty = body.quantity or int(data["quantity"])
    price = _live_price(data["symbol"])
    if not price:
        raise HTTPException(400, "No live price available — try again")

    try:
        result = await engine.close_position(
            position_id=position_id,
            quantity=qty,
            exit_price=price,
            reason="MANUAL_EXIT",
            position={**data, "id": position_id},
        )
    except ValueError as e:
        raise HTTPException(400, str(e))

    return result


# ── Portfolio ────────────────────────────────────────────────────────────

@router.get("/portfolio", response_model=PortfolioSummary)
async def get_portfolio(user: dict = Depends(get_current_user)):
    uid = user["uid"]
    user_doc = db.collection("users").document(uid).get()
    if not user_doc.exists:
        raise HTTPException(404, "User profile not found")

    user_data = user_doc.to_dict()
    cash = float(user_data.get("balance", 0))

    positions = []
    open_pnl = 0.0
    long_exp = 0.0
    short_exp = 0.0

    for doc in (
        db.collection("positions")
        .where(filter=FieldFilter("userId", "==", uid))
        .stream()
    ):
        raw = doc.to_dict()
        if raw.get("status") != "OPEN":
            continue
        pos = _enrich_position(doc.id, raw)
        positions.append(pos)
        if pos.pnl is not None:
            open_pnl += pos.pnl
        notional = pos.entryPrice * pos.quantity
        if pos.positionType == PositionType.LONG:
            long_exp += pos.marketValue or notional
        else:
            short_exp += notional

    pending = []
    for doc in (
        db.collection("orders")
        .where(filter=FieldFilter("userId", "==", uid))
        .stream()
    ):
        raw = doc.to_dict()
        if raw.get("status") != "PENDING":
            continue
        pending.append(_order_response(doc.id, raw))

    # Net worth = cash + long MV + short residual equity (collateral + uPnL)
    nw = cash
    for pos in positions:
        price = pos.currentPrice or pos.entryPrice
        if pos.positionType == PositionType.LONG:
            nw += price * pos.quantity
        else:
            # collateral returned mark-to-market: entry*qty + (entry-price)*qty
            nw += (2 * pos.entryPrice - price) * pos.quantity

    return PortfolioSummary(
        uid=uid,
        name=user_data.get("name", "Unknown"),
        cashBalance=round(cash, 2),
        netWorth=round(nw, 2),
        openPnl=round(open_pnl, 2),
        longExposure=round(long_exp, 2),
        shortExposure=round(short_exp, 2),
        positions=positions,
        pendingOrders=pending,
    )


@router.get("/balance", response_model=BalanceResponse)
async def get_balance(user: dict = Depends(get_current_user)):
    uid = user["uid"]
    user_doc = db.collection("users").document(uid).get()
    if not user_doc.exists:
        raise HTTPException(404, "User profile not found")
    data = user_doc.to_dict()
    return BalanceResponse(
        uid=uid,
        name=data.get("name", "Unknown"),
        balance=float(data.get("balance", 0)),
        watchlist=list(data.get("watchlist") or []),
    )


@router.get("/orders", response_model=list[OrderResponse])
async def list_orders(user: dict = Depends(get_current_user)):
    uid = user["uid"]
    orders = []
    for doc in (
        db.collection("orders")
        .where(filter=FieldFilter("userId", "==", uid))
        .stream()
    ):
        orders.append(_order_response(doc.id, doc.to_dict()))
    orders.sort(
        key=lambda o: o.createdAt or datetime.min.replace(tzinfo=timezone.utc),
        reverse=True,
    )
    return orders[:100]


@router.get("/positions", response_model=list[PositionResponse])
async def list_positions(user: dict = Depends(get_current_user)):
    uid = user["uid"]
    out = []
    for doc in (
        db.collection("positions")
        .where(filter=FieldFilter("userId", "==", uid))
        .stream()
    ):
        out.append(_enrich_position(doc.id, doc.to_dict()))
    out.sort(
        key=lambda p: p.openedAt or datetime.min.replace(tzinfo=timezone.utc),
        reverse=True,
    )
    return out


# ── Watchlist (private) ──────────────────────────────────────────────────

@router.get("/watchlist")
async def get_watchlist(user: dict = Depends(get_current_user)):
    uid = user["uid"]
    doc = db.collection("users").document(uid).get()
    if not doc.exists:
        raise HTTPException(404, "User not found")
    symbols = list(doc.to_dict().get("watchlist") or [])
    items = []
    for sym in symbols:
        price = _live_price(sym)
        items.append({"symbol": sym, "price": price})
    return items


@router.post("/watchlist")
async def add_watchlist(body: WatchlistRequest, user: dict = Depends(get_current_user)):
    uid = user["uid"]
    symbol = body.symbol.upper().strip()
    ref = db.collection("users").document(uid)
    doc = ref.get()
    if not doc.exists:
        raise HTTPException(404, "User not found")
    wl = list(doc.to_dict().get("watchlist") or [])
    if symbol not in wl:
        wl.append(symbol)
        ref.update({"watchlist": wl})
    return {"watchlist": wl}


@router.delete("/watchlist/{symbol}")
async def remove_watchlist(symbol: str, user: dict = Depends(get_current_user)):
    uid = user["uid"]
    symbol = symbol.upper().strip()
    ref = db.collection("users").document(uid)
    doc = ref.get()
    if not doc.exists:
        raise HTTPException(404, "User not found")
    wl = [s for s in (doc.to_dict().get("watchlist") or []) if s != symbol]
    ref.update({"watchlist": wl})
    return {"watchlist": wl}


# ── Global log + leaderboard ─────────────────────────────────────────────

@router.get("/global-log", response_model=list[TradeLogEntry])
async def get_global_log():
    entries = []
    for doc in (
        db.collection("globalLog")
        .order_by("timestamp", direction="DESCENDING")
        .limit(80)
        .stream()
    ):
        data = doc.to_dict()
        entries.append(TradeLogEntry(id=doc.id, **data))
    return entries


@router.get("/leaderboard", response_model=list[LeaderboardEntry])
async def get_leaderboard():
    rows = []
    for user_doc in db.collection("users").stream():
        uid = user_doc.id
        udata = user_doc.to_dict()
        cash = float(udata.get("balance", 0))
        positions = []
        open_pnl = 0.0
        nw = cash

        for pdoc in (
            db.collection("positions")
            .where(filter=FieldFilter("userId", "==", uid))
            .stream()
        ):
            raw = pdoc.to_dict()
            if raw.get("status") != "OPEN":
                continue
            pos = _enrich_position(pdoc.id, raw)
            positions.append(pos)
            if pos.pnl is not None:
                open_pnl += pos.pnl
            price = pos.currentPrice or pos.entryPrice
            if pos.positionType == PositionType.LONG:
                nw += price * pos.quantity
            else:
                nw += (2 * pos.entryPrice - price) * pos.quantity

        rows.append({
            "uid": uid,
            "name": udata.get("name", "Unknown"),
            "netWorth": round(nw, 2),
            "cashBalance": round(cash, 2),
            "openPnl": round(open_pnl, 2),
            "positions": positions,
        })

    rows.sort(key=lambda r: r["netWorth"], reverse=True)
    return [
        LeaderboardEntry(rank=i + 1, **row) for i, row in enumerate(rows[:50])
    ]


# ── Price + chart ────────────────────────────────────────────────────────

@router.get("/price/{symbol}")
async def get_stock_price(symbol: str):
    import yfinance as yf

    symbol = symbol.upper().strip()
    try:
        # A price lookup also opts the symbol into the real-time Yahoo stream,
        # allowing the trade ticket to keep moving after its initial REST quote.
        await yahoo_client.add_symbol(symbol)
        ticker = yf.Ticker(symbol)
        info = ticker.fast_info
        price = getattr(info, "last_price", None)
        if price is None or price <= 0:
            raise HTTPException(404, f"No price data for {symbol}")
        quote = {
            "symbol": symbol,
            "price": round(float(price), 2),
            "dayHigh": round(float(getattr(info, "day_high", 0) or 0), 2),
            "dayLow": round(float(getattr(info, "day_low", 0) or 0), 2),
            "previousClose": round(
                float(getattr(info, "previous_close", 0) or 0), 2
            ),
        }
        # REST quotes use the same engine/browser path as Yahoo stream ticks.
        # This keeps portfolio P&L synchronized even if the upstream WS is quiet.
        await engine.on_tick({
            "symbol": symbol,
            "price": quote["price"],
            "dayHigh": quote["dayHigh"],
            "dayLow": quote["dayLow"],
        })
        return quote
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(400, f"Failed to fetch price: {e}")


@router.get("/chart/{symbol}", response_model=ChartResponse)
async def get_chart(symbol: str, range: str = "5d", interval: str = "15m"):
    import yfinance as yf

    symbol = symbol.upper()
    try:
        ticker = yf.Ticker(symbol)
        hist = ticker.history(period=range, interval=interval)
        if hist is None or hist.empty:
            raise HTTPException(404, f"No chart data for {symbol}")

        bars = []
        for ts, row in hist.iterrows():
            bars.append(
                ChartBar(
                    time=ts.isoformat(),
                    open=round(float(row["Open"]), 2),
                    high=round(float(row["High"]), 2),
                    low=round(float(row["Low"]), 2),
                    close=round(float(row["Close"]), 2),
                    volume=float(row.get("Volume") or 0),
                )
            )
        return ChartResponse(symbol=symbol, interval=interval, bars=bars)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(400, f"Chart fetch failed: {e}")


# ── Wipe / reset game ────────────────────────────────────────────────────

@router.post("/admin/reset-game")
async def reset_game(user: dict = Depends(get_current_user)):
    """
    Wipe orders, positions, globalLog and reset all balances.
    Authenticated call — use carefully in multiplayer.
    """
    deleted = {"orders": 0, "positions": 0, "globalLog": 0, "usersReset": 0}

    for name in ("orders", "positions", "globalLog"):
        refs = list(db.collection(name).stream())
        for doc in refs:
            doc.reference.delete()
            deleted[name if name != "globalLog" else "globalLog"] += 1

    for doc in db.collection("users").stream():
        doc.reference.update({
            "balance": INITIAL_BALANCE,
            "watchlist": [],
        })
        deleted["usersReset"] += 1

    engine.load_from_firestore()
    return {"ok": True, "deleted": deleted, "resetBy": user.get("uid")}
