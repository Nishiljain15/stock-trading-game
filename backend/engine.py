"""
Matching Engine — Limit opens + SL/TP/liquidation on open positions.
"""

from datetime import datetime, timezone
from time import monotonic
from typing import Any, Optional

from google.cloud.firestore_v1 import FieldFilter

from config import db
from ws_manager import manager


def _now():
    return datetime.now(timezone.utc)


def unrealized_pnl(position_type: str, entry: float, price: float, qty: int) -> float:
    if position_type == "LONG":
        return round((price - entry) * qty, 2)
    return round((entry - price) * qty, 2)


class MatchingEngine:
    def __init__(self):
        # PENDING open orders awaiting limit fill: {symbol: [order, ...]}
        self._pending: dict[str, list[dict[str, Any]]] = {}
        # OPEN positions for SL/TP/liq: {symbol: [position, ...]}
        self._positions: dict[str, list[dict[str, Any]]] = {}
        self._last_prices: dict[str, float] = {}
        self._last_price_times: dict[str, float] = {}

    # ── Load / cache ─────────────────────────────────────────────────────

    def load_from_firestore(self):
        self._pending.clear()
        self._positions.clear()

        pending_docs = (
            db.collection("orders")
            .where(filter=FieldFilter("status", "==", "PENDING"))
            .stream()
        )
        pcount = 0
        for doc in pending_docs:
            data = doc.to_dict()
            if data.get("action") != "OPEN":
                continue
            data["id"] = doc.id
            sym = data.get("symbol", "")
            if sym:
                self._pending.setdefault(sym, []).append(data)
                pcount += 1

        opens = (
            db.collection("positions")
            .where(filter=FieldFilter("status", "==", "OPEN"))
            .stream()
        )
        ocount = 0
        for doc in opens:
            data = doc.to_dict()
            data["id"] = doc.id
            sym = data.get("symbol", "")
            if sym:
                self._positions.setdefault(sym, []).append(data)
                ocount += 1

        print(
            f"⚡ Engine loaded {pcount} pending orders, "
            f"{ocount} open positions across "
            f"{len(self.tracked_symbols)} symbols."
        )

    def add_pending_order(self, order_id: str, order_data: dict):
        cached = {**order_data, "id": order_id}
        sym = cached.get("symbol", "")
        if sym:
            self._pending.setdefault(sym, []).append(cached)
            print(f"⚡ Pending order {order_id} for {sym}")

    def add_position(self, position_id: str, position_data: dict):
        cached = {**position_data, "id": position_id}
        sym = cached.get("symbol", "")
        if sym:
            self._positions.setdefault(sym, []).append(cached)
            print(f"⚡ Open position {position_id} for {sym}")

    def remove_pending(self, symbol: str, order_id: str):
        if symbol in self._pending:
            self._pending[symbol] = [
                o for o in self._pending[symbol] if o.get("id") != order_id
            ]
            if not self._pending[symbol]:
                del self._pending[symbol]

    def remove_position(self, symbol: str, position_id: str):
        if symbol in self._positions:
            self._positions[symbol] = [
                p for p in self._positions[symbol] if p.get("id") != position_id
            ]
            if not self._positions[symbol]:
                del self._positions[symbol]

    def get_position(self, position_id: str) -> Optional[dict]:
        for positions in self._positions.values():
            for p in positions:
                if p.get("id") == position_id:
                    return p
        return None

    def last_price(self, symbol: str, max_age: Optional[float] = None) -> Optional[float]:
        price = self._last_prices.get(symbol)
        if price is None:
            return None
        if max_age is not None:
            updated_at = self._last_price_times.get(symbol, 0)
            if monotonic() - updated_at > max_age:
                return None
        return price

    def record_price(self, symbol: str, price: float):
        """Cache a valid quote and when it was observed."""
        if symbol and price > 0:
            self._last_prices[symbol] = price
            self._last_price_times[symbol] = monotonic()

    # ── Tick handler ─────────────────────────────────────────────────────

    async def on_tick(self, tick: dict):
        symbol = tick.get("symbol", "")
        price = float(tick.get("price", 0) or 0)
        if not symbol or price <= 0:
            return

        self.record_price(symbol, price)

        # Forward ordinary market ticks to connected dashboards. Previously the
        # browser only heard about executions, so LTP and unrealized P&L stayed
        # frozen between trades even though the engine had the latest price.
        await manager.broadcast({
            "type": "PRICE_TICK",
            "symbol": symbol,
            "price": price,
            "change": tick.get("change"),
            "changePercent": tick.get("changePercent"),
            "dayHigh": tick.get("dayHigh"),
            "dayLow": tick.get("dayLow"),
            "timestamp": tick.get("time"),
        })

        for order in list(self._pending.get(symbol, [])):
            try:
                await self._try_fill_open(order, price)
            except Exception as e:
                print(f"⚠️  Fill error {order.get('id')}: {e}")

        for position in list(self._positions.get(symbol, [])):
            try:
                await self._check_position_exits(position, price)
            except Exception as e:
                print(f"⚠️  Exit error {position.get('id')}: {e}")

    async def _try_fill_open(self, order: dict, price: float):
        if order.get("status") != "PENDING":
            return

        ptype = order.get("positionType")
        limit_price = float(order.get("limitPrice", 0))
        hit = False
        if ptype == "LONG" and price <= limit_price:
            hit = True
        elif ptype == "SHORT" and price >= limit_price:
            hit = True

        if hit:
            await self._execute_open(order, fill_price=limit_price, market_price=price)

    async def _execute_open(self, order: dict, fill_price: float, market_price: float):
        order_id = order["id"]
        uid = order["userId"]
        user_name = order["userName"]
        symbol = order["symbol"]
        ptype = order["positionType"]
        quantity = int(order["quantity"])
        target = float(order["targetPrice"])
        stop = float(order["stopLoss"])
        now = _now()
        notional = round(fill_price * quantity, 2)

        user_ref = db.collection("users").document(uid)
        user_doc = user_ref.get()
        if not user_doc.exists:
            await self._cancel_order(order, reason="User missing")
            return

        balance = float(user_doc.to_dict().get("balance", 0))
        if balance < notional:
            await self._cancel_order(
                order, reason=f"Insufficient cash (need ₹{notional:,.2f})"
            )
            return

        # Deduct cash: long cost OR short collateral (100%)
        new_balance = round(balance - notional, 2)
        user_ref.update({"balance": new_balance})

        pos_data = {
            "userId": uid,
            "userName": user_name,
            "symbol": symbol,
            "positionType": ptype,
            "quantity": quantity,
            "entryPrice": fill_price,
            "targetPrice": target,
            "stopLoss": stop,
            "status": "OPEN",
            "realizedPnl": 0.0,
            "openedAt": now,
            "closedAt": None,
            "openOrderId": order_id,
        }
        _, pos_ref = db.collection("positions").add(pos_data)
        position_id = pos_ref.id

        db.collection("orders").document(order_id).update({
            "status": "EXECUTED",
            "executedAt": now,
            "filledPrice": fill_price,
            "positionId": position_id,
        })

        order["status"] = "EXECUTED"
        self.remove_pending(symbol, order_id)
        self.add_position(position_id, pos_data)

        event = "OPEN_LONG" if ptype == "LONG" else "OPEN_SHORT"
        print(
            f"🎯 {event}: {symbol} × {quantity} @ ₹{fill_price} "
            f"(LTP ₹{market_price}) | {user_name}"
        )

        await self._log_and_broadcast(
            {
                "orderId": order_id,
                "positionId": position_id,
                "userId": uid,
                "userName": user_name,
                "symbol": symbol,
                "positionType": ptype,
                "event": event,
                "quantity": quantity,
                "price": fill_price,
                "pnl": None,
                "newBalance": new_balance,
            }
        )

    async def _check_position_exits(self, position: dict, price: float):
        if position.get("status") != "OPEN":
            return

        ptype = position.get("positionType")
        entry = float(position.get("entryPrice", 0))
        target = float(position.get("targetPrice", 0))
        stop = float(position.get("stopLoss", 0))
        qty = int(position.get("quantity", 0))

        reason = None
        exit_price = price

        if ptype == "LONG":
            if price >= target:
                reason, exit_price = "TARGET_HIT", target
            elif price <= stop:
                reason, exit_price = "STOPLOSS_HIT", stop
        else:  # SHORT
            if price <= target:
                reason, exit_price = "TARGET_HIT", target
            elif price >= stop:
                reason, exit_price = "STOPLOSS_HIT", stop
            # Collateral wiped: loss >= entry * qty  =>  price >= 2 * entry
            elif price >= entry * 2:
                reason, exit_price = "LIQUIDATED", price

        if reason:
            await self.close_position(
                position_id=position["id"],
                quantity=qty,
                exit_price=exit_price,
                reason=reason,
                position=position,
            )

    async def close_position(
        self,
        position_id: str,
        quantity: int,
        exit_price: float,
        reason: str,
        position: Optional[dict] = None,
    ) -> dict:
        """
        Close full or partial position at exit_price.
        Returns updated accounting snapshot.
        """
        if position is None:
            doc = db.collection("positions").document(position_id).get()
            if not doc.exists:
                raise ValueError("Position not found")
            position = {**doc.to_dict(), "id": doc.id}

        if position.get("status") != "OPEN":
            raise ValueError("Position is not open")

        open_qty = int(position["quantity"])
        if quantity < 1 or quantity > open_qty:
            raise ValueError(f"Invalid quantity (open: {open_qty})")

        uid = position["userId"]
        user_name = position["userName"]
        symbol = position["symbol"]
        ptype = position["positionType"]
        entry = float(position["entryPrice"])
        now = _now()
        pnl = unrealized_pnl(ptype, entry, exit_price, quantity)

        # Cash return:
        # LONG:  credit exit proceeds
        # SHORT: return collateral for closed qty + pnl
        #        collateral was entry*qty; pnl = (entry-exit)*qty
        #        credit = entry*qty + pnl = (2*entry - exit)*qty
        if ptype == "LONG":
            credit = round(exit_price * quantity, 2)
        else:
            credit = round((entry * quantity) + pnl, 2)

        user_ref = db.collection("users").document(uid)
        user_doc = user_ref.get()
        if not user_doc.exists:
            raise ValueError("User not found")

        balance = float(user_doc.to_dict().get("balance", 0))
        new_balance = round(balance + credit, 2)
        user_ref.update({"balance": new_balance})

        remaining = open_qty - quantity
        pos_ref = db.collection("positions").document(position_id)

        if remaining == 0:
            pos_ref.update({
                "quantity": 0,
                "status": "CLOSED",
                "closedAt": now,
                "realizedPnl": round(
                    float(position.get("realizedPnl") or 0) + pnl, 2
                ),
            })
            self.remove_position(symbol, position_id)
            position["status"] = "CLOSED"
            position["quantity"] = 0
        else:
            new_realized = round(float(position.get("realizedPnl") or 0) + pnl, 2)
            pos_ref.update({"quantity": remaining, "realizedPnl": new_realized})
            position["quantity"] = remaining
            position["realizedPnl"] = new_realized
            # refresh cache entry
            for i, p in enumerate(self._positions.get(symbol, [])):
                if p.get("id") == position_id:
                    self._positions[symbol][i] = position
                    break

        emoji = "🟢" if pnl >= 0 else "🔴"
        print(
            f"{emoji} {reason}: {ptype} {symbol} × {quantity} | "
            f"₹{entry} → ₹{exit_price} | P&L ₹{pnl:+,.2f} | {user_name}"
        )

        await self._log_and_broadcast(
            {
                "orderId": None,
                "positionId": position_id,
                "userId": uid,
                "userName": user_name,
                "symbol": symbol,
                "positionType": ptype,
                "event": reason,
                "quantity": quantity,
                "price": exit_price,
                "pnl": pnl,
                "newBalance": new_balance,
            }
        )

        return {
            "positionId": position_id,
            "quantityClosed": quantity,
            "remaining": remaining,
            "exitPrice": exit_price,
            "pnl": pnl,
            "newBalance": new_balance,
            "reason": reason,
        }

    async def _cancel_order(self, order: dict, reason: str = ""):
        order_id = order["id"]
        symbol = order["symbol"]
        now = _now()
        db.collection("orders").document(order_id).update({
            "status": "CANCELED",
            "canceledAt": now,
            "cancelReason": reason,
        })
        self.remove_pending(symbol, order_id)
        print(f"🚫 Canceled order {order_id}: {reason}")

        await manager.broadcast({
            "type": "TRADE_EVENT",
            "event": "ORDER_CANCELED",
            "orderId": order_id,
            "userId": order.get("userId"),
            "userName": order.get("userName"),
            "symbol": symbol,
            "reason": reason,
            "timestamp": now.isoformat(),
        })

    async def _log_and_broadcast(self, payload: dict):
        now = _now()
        log_entry = {
            "orderId": payload.get("orderId"),
            "positionId": payload.get("positionId"),
            "userId": payload["userId"],
            "userName": payload["userName"],
            "symbol": payload["symbol"],
            "positionType": payload.get("positionType"),
            "event": payload["event"],
            "quantity": payload.get("quantity"),
            "price": payload["price"],
            "pnl": payload.get("pnl"),
            "timestamp": now,
        }
        db.collection("globalLog").add(log_entry)

        await manager.broadcast({
            "type": "TRADE_EVENT",
            **payload,
            "timestamp": now.isoformat(),
        })

    @property
    def active_order_count(self) -> int:
        return sum(len(v) for v in self._pending.values()) + sum(
            len(v) for v in self._positions.values()
        )

    @property
    def tracked_symbols(self) -> set[str]:
        return set(self._pending.keys()) | set(self._positions.keys())


engine = MatchingEngine()
