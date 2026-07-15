"""
Matching Engine — The Core Trade Execution Logic
===================================================
This is the brain of the trading game. It:

1. Maintains an in-memory cache of all active orders (PENDING + ENTRY_HIT)
2. Receives live price ticks from the Yahoo Finance WebSocket
3. Compares each tick against cached orders for that symbol
4. Triggers entries, targets, and stop-losses when prices match
5. Updates Firestore (order status, user balance, global log)
6. Broadcasts events to all connected frontends via WebSocket

Order Lifecycle:
    PENDING ──(LTP hits entryPrice)──→ ENTRY_HIT ──(LTP hits target)──→ TARGET_HIT
                                          │
                                          └──(LTP hits stopLoss)──→ STOPLOSS_HIT

Balance Accounting:
    ENTRY HIT:  balance -= entryPrice × quantity
    EXIT  HIT:  balance += entryPrice × quantity + pnl
    BUY  P&L:   (exitPrice - entryPrice) × quantity
    SELL P&L:   (entryPrice - exitPrice) × quantity

Performance:
    Orders are cached in memory as {symbol: [orders]} for O(1) lookup.
    Firestore is only written to on state transitions (not every tick).
"""

from datetime import datetime, timezone
from typing import Any

from google.cloud.firestore_v1 import FieldFilter

from config import db
from ws_manager import manager


class MatchingEngine:
    """
    Real-time trade matching engine.

    Caches active orders in memory and compares them against live price
    ticks. When a price level is hit, executes the trade and updates
    Firestore + broadcasts to frontends.
    """

    def __init__(self):
        # In-memory cache: {symbol: [order_dict, ...]}
        # Each order_dict includes an "id" field with the Firestore doc ID.
        self._orders: dict[str, list[dict[str, Any]]] = {}
        # Track the last seen price for each symbol (for debugging)
        self._last_prices: dict[str, float] = {}

    # ───────────────────────────────────────────────────────────────────
    # CACHE MANAGEMENT
    # ───────────────────────────────────────────────────────────────────

    def load_from_firestore(self):
        """
        Load all PENDING and ENTRY_HIT orders from Firestore into memory.
        Called once on startup. After that, the cache is maintained
        incrementally via add_order() and removals after execution.
        """
        self._orders.clear()

        active_orders = db.collection("orders").where(
            filter=FieldFilter("status", "in", ["PENDING", "ENTRY_HIT"])
        ).stream()

        count = 0
        for doc in active_orders:
            data = doc.to_dict()
            data["id"] = doc.id
            symbol = data.get("symbol", "")
            if symbol:
                self._orders.setdefault(symbol, []).append(data)
                count += 1

        print(f"⚡ Engine loaded {count} active orders across "
              f"{len(self._orders)} symbols.")

    def add_order(self, order_id: str, order_data: dict):
        """
        Add a newly placed order to the in-memory cache.
        Called by the REST endpoint after writing to Firestore.
        """
        order_data["id"] = order_id
        symbol = order_data.get("symbol", "")
        if symbol:
            self._orders.setdefault(symbol, []).append(order_data)
            print(f"⚡ Added order {order_id} for {symbol} to engine cache.")

    def _remove_order(self, symbol: str, order_id: str):
        """Remove an order from the cache after full execution."""
        if symbol in self._orders:
            self._orders[symbol] = [
                o for o in self._orders[symbol] if o.get("id") != order_id
            ]
            # Clean up empty symbol entries
            if not self._orders[symbol]:
                del self._orders[symbol]

    # ───────────────────────────────────────────────────────────────────
    # TICK HANDLER — called for every price tick from Yahoo Finance
    # ───────────────────────────────────────────────────────────────────

    async def on_tick(self, tick: dict):
        """
        Process a single price tick against all active orders for that symbol.

        This is the hot path — called potentially hundreds of times per second.
        Must be fast. All Firestore writes happen only on state transitions.
        """
        symbol = tick.get("symbol", "")
        price = tick.get("price", 0.0)

        if not symbol or price <= 0:
            return

        self._last_prices[symbol] = price

        # Get active orders for this symbol
        orders = self._orders.get(symbol)
        if not orders:
            return

        # Iterate over a copy — we may modify the list during iteration
        for order in orders.copy():
            status = order.get("status")
            order_id = order.get("id")

            try:
                if status == "PENDING":
                    await self._check_entry(order_id, order, price)
                elif status == "ENTRY_HIT":
                    await self._check_exit(order_id, order, price)
            except Exception as e:
                print(f"⚠️  Engine error on order {order_id}: {e}")

    # ───────────────────────────────────────────────────────────────────
    # ENTRY CHECK — has the price reached the entry level?
    # ───────────────────────────────────────────────────────────────────

    async def _check_entry(self, order_id: str, order: dict, price: float):
        """
        Check if the current price triggers an order's entry.

        BUY:  triggers when price ≤ entryPrice (price drops to buy level)
        SELL: triggers when price ≥ entryPrice (price rises to sell level)
        """
        side = order.get("side")
        entry_price = order.get("entryPrice", 0)

        triggered = False
        if side == "BUY" and price <= entry_price:
            triggered = True
        elif side == "SELL" and price >= entry_price:
            triggered = True

        if triggered:
            await self._execute_entry(order_id, order, price)

    # ───────────────────────────────────────────────────────────────────
    # EXIT CHECK — has the price hit target or stop-loss?
    # ───────────────────────────────────────────────────────────────────

    async def _check_exit(self, order_id: str, order: dict, price: float):
        """
        Check if the current price triggers target (profit) or stop-loss.

        BUY positions:
            Target:    price ≥ targetPrice (price rose to profit level)
            Stop-loss: price ≤ stopLoss   (price dropped to loss level)

        SELL positions:
            Target:    price ≤ targetPrice (price dropped to profit level)
            Stop-loss: price ≥ stopLoss   (price rose to loss level)
        """
        side = order.get("side")
        target_price = order.get("targetPrice", 0)
        stop_loss = order.get("stopLoss", 0)

        if side == "BUY":
            if price >= target_price:
                await self._execute_exit(
                    order_id, order, price, "TARGET_HIT", target_price
                )
            elif price <= stop_loss:
                await self._execute_exit(
                    order_id, order, price, "STOPLOSS_HIT", stop_loss
                )
        elif side == "SELL":
            if price <= target_price:
                await self._execute_exit(
                    order_id, order, price, "TARGET_HIT", target_price
                )
            elif price >= stop_loss:
                await self._execute_exit(
                    order_id, order, price, "STOPLOSS_HIT", stop_loss
                )

    # ───────────────────────────────────────────────────────────────────
    # EXECUTE ENTRY — entry price was hit
    # ───────────────────────────────────────────────────────────────────

    async def _execute_entry(self, order_id: str, order: dict, price: float):
        """
        Entry price triggered. Actions:
        1. Deduct entryPrice × quantity from user's balance
        2. Update order status to ENTRY_HIT in Firestore
        3. Write to globalLog
        4. Update in-memory cache
        5. Broadcast to frontends
        """
        uid = order["userId"]
        user_name = order["userName"]
        symbol = order["symbol"]
        side = order["side"]
        quantity = order["quantity"]
        entry_price = order["entryPrice"]
        now = datetime.now(timezone.utc)

        cost = entry_price * quantity

        print(f"🎯 ENTRY HIT: {side} {symbol} × {quantity} @ ₹{entry_price} "
              f"(LTP: ₹{price}) | User: {user_name}")

        # ── 1. Deduct balance ──
        user_ref = db.collection("users").document(uid)
        user_doc = user_ref.get()

        if not user_doc.exists:
            print(f"⚠️  User {uid} not found, skipping entry execution.")
            return

        current_balance = user_doc.to_dict().get("balance", 0)

        if current_balance < cost:
            # Insufficient balance at execution time — cancel the order
            print(f"⚠️  Insufficient balance for {user_name}. "
                  f"Need ₹{cost:,.2f}, have ₹{current_balance:,.2f}. "
                  f"Marking order as STOPLOSS_HIT.")
            # Mark as stoploss to indicate it couldn't execute
            db.collection("orders").document(order_id).update({
                "status": "STOPLOSS_HIT",
                "executedAt": now,
                "pnl": 0,
            })
            self._remove_order(symbol, order_id)
            return

        new_balance = current_balance - cost
        user_ref.update({"balance": new_balance})

        # ── 2. Update order status ──
        db.collection("orders").document(order_id).update({
            "status": "ENTRY_HIT",
            "executedAt": now,
        })

        # ── 3. Update in-memory cache ──
        order["status"] = "ENTRY_HIT"
        order["executedAt"] = now

        # ── 4. Write to globalLog ──
        log_entry = {
            "orderId": order_id,
            "userId": uid,
            "userName": user_name,
            "symbol": symbol,
            "side": side,
            "event": "ENTRY_HIT",
            "price": entry_price,
            "pnl": None,
            "timestamp": now,
        }
        db.collection("globalLog").add(log_entry)

        # ── 5. Broadcast to all connected frontends ──
        await manager.broadcast({
            "type": "TRADE_EVENT",
            "event": "ENTRY_HIT",
            "orderId": order_id,
            "userId": uid,
            "userName": user_name,
            "symbol": symbol,
            "side": side,
            "quantity": quantity,
            "price": entry_price,
            "newBalance": new_balance,
            "pnl": None,
            "timestamp": now.isoformat(),
        })

    # ───────────────────────────────────────────────────────────────────
    # EXECUTE EXIT — target or stop-loss was hit
    # ───────────────────────────────────────────────────────────────────

    async def _execute_exit(
        self,
        order_id: str,
        order: dict,
        price: float,
        event: str,
        exit_price: float,
    ):
        """
        Target or stop-loss triggered. Actions:
        1. Calculate P&L
        2. Credit entryPrice × quantity + pnl back to user's balance
        3. Update order status and pnl in Firestore
        4. Write to globalLog
        5. Remove from in-memory cache
        6. Broadcast to frontends
        """
        uid = order["userId"]
        user_name = order["userName"]
        symbol = order["symbol"]
        side = order["side"]
        quantity = order["quantity"]
        entry_price = order["entryPrice"]
        now = datetime.now(timezone.utc)

        # ── 1. Calculate P&L ──
        if side == "BUY":
            pnl = (exit_price - entry_price) * quantity
        else:  # SELL
            pnl = (entry_price - exit_price) * quantity

        pnl = round(pnl, 2)

        # Credit back: original cost + profit (or minus loss)
        credit = (entry_price * quantity) + pnl

        emoji = "🟢" if pnl >= 0 else "🔴"
        print(f"{emoji} {event}: {side} {symbol} × {quantity} | "
              f"Entry: ₹{entry_price} → Exit: ₹{exit_price} | "
              f"P&L: ₹{pnl:+,.2f} | User: {user_name}")

        # ── 2. Credit balance ──
        user_ref = db.collection("users").document(uid)
        user_doc = user_ref.get()

        if not user_doc.exists:
            print(f"⚠️  User {uid} not found, skipping exit execution.")
            return

        current_balance = user_doc.to_dict().get("balance", 0)
        new_balance = round(current_balance + credit, 2)
        user_ref.update({"balance": new_balance})

        # ── 3. Update order in Firestore ──
        db.collection("orders").document(order_id).update({
            "status": event,
            "executedAt": now,
            "pnl": pnl,
        })

        # ── 4. Remove from cache (order is fully settled) ──
        self._remove_order(symbol, order_id)

        # ── 5. Write to globalLog ──
        log_entry = {
            "orderId": order_id,
            "userId": uid,
            "userName": user_name,
            "symbol": symbol,
            "side": side,
            "event": event,
            "price": exit_price,
            "pnl": pnl,
            "timestamp": now,
        }
        db.collection("globalLog").add(log_entry)

        # ── 6. Broadcast to all connected frontends ──
        await manager.broadcast({
            "type": "TRADE_EVENT",
            "event": event,
            "orderId": order_id,
            "userId": uid,
            "userName": user_name,
            "symbol": symbol,
            "side": side,
            "quantity": quantity,
            "entryPrice": entry_price,
            "exitPrice": exit_price,
            "price": exit_price,
            "newBalance": new_balance,
            "pnl": pnl,
            "timestamp": now.isoformat(),
        })

    # ───────────────────────────────────────────────────────────────────
    # UTILITY
    # ───────────────────────────────────────────────────────────────────

    @property
    def active_order_count(self) -> int:
        """Total number of active orders across all symbols."""
        return sum(len(orders) for orders in self._orders.values())

    @property
    def tracked_symbols(self) -> set[str]:
        """Set of symbols currently being tracked."""
        return set(self._orders.keys())


# ═══════════════════════════════════════════════════════════════════════════
# Singleton instance — shared across the app
# ═══════════════════════════════════════════════════════════════════════════

engine = MatchingEngine()
