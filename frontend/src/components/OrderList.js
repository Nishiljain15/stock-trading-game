/**
 * OrderList — User's Orders with Status & P&L
 * =============================================
 * Displays all orders for the logged-in user with:
 *   - Color-coded status badges (PENDING, ENTRY_HIT, TARGET_HIT, STOPLOSS_HIT)
 *   - Green/red P&L values
 *   - Auto-refreshes when new orders are placed or trades execute
 */

"use client";

import { useEffect, useState } from "react";
import { getOrders } from "@/lib/api";

const STATUS_STYLES = {
  PENDING: {
    bg: "bg-accent-amber/10",
    border: "border-accent-amber/20",
    text: "text-accent-amber",
    label: "⏳ Pending",
  },
  ENTRY_HIT: {
    bg: "bg-accent-blue/10",
    border: "border-accent-blue/20",
    text: "text-accent-blue",
    label: "🎯 Active",
  },
  TARGET_HIT: {
    bg: "bg-accent-green/10",
    border: "border-accent-green/20",
    text: "text-accent-green",
    label: "🟢 Target Hit",
  },
  STOPLOSS_HIT: {
    bg: "bg-accent-red/10",
    border: "border-accent-red/20",
    text: "text-accent-red",
    label: "🔴 Stop-Loss Hit",
  },
};

export default function OrderList({ refreshTrigger }) {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);

  const fetchOrders = async () => {
    try {
      const data = await getOrders();
      setOrders(data);
    } catch (err) {
      console.error("Failed to fetch orders:", err);
    } finally {
      setLoading(false);
    }
  };

  // Fetch on mount and when refreshTrigger changes
  useEffect(() => {
    fetchOrders();
  }, [refreshTrigger]);

  return (
    <div className="glass-card p-6 animate-fade-in-up">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-accent-amber pulse-dot" />
          Your Orders
        </h2>
        <button
          onClick={fetchOrders}
          className="text-xs text-muted hover:text-accent-blue transition-colors"
        >
          ↻ Refresh
        </button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-8">
          <div className="w-6 h-6 border-2 border-accent-blue border-t-transparent rounded-full animate-spin" />
        </div>
      ) : orders.length === 0 ? (
        <div className="text-center py-8">
          <div className="text-3xl mb-2">📋</div>
          <p className="text-sm text-muted">No orders yet</p>
          <p className="text-xs text-muted mt-1">
            Place your first order to start trading!
          </p>
        </div>
      ) : (
        <div className="space-y-3 max-h-[500px] overflow-y-auto pr-1">
          {orders.map((order) => {
            const style = STATUS_STYLES[order.status] || STATUS_STYLES.PENDING;
            const isBuy = order.side === "BUY";

            return (
              <div
                key={order.id}
                className="p-3 rounded-xl bg-input-bg border border-input-border hover:border-card-border transition-colors"
              >
                {/* Top row: symbol + side + status */}
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-sm text-foreground">
                      {order.symbol.replace(".NS", "")}
                    </span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                        isBuy
                          ? "bg-accent-green/10 text-accent-green"
                          : "bg-accent-red/10 text-accent-red"
                      }`}
                    >
                      {order.side}
                    </span>
                  </div>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full ${style.bg} ${style.border} border ${style.text}`}
                  >
                    {style.label}
                  </span>
                </div>

                {/* Price details */}
                <div className="grid grid-cols-4 gap-2 text-[10px] font-mono">
                  <div>
                    <span className="text-muted block">Qty</span>
                    <span className="text-foreground">{order.quantity}</span>
                  </div>
                  <div>
                    <span className="text-muted block">Entry</span>
                    <span className="text-foreground">
                      ₹{Number(order.entryPrice).toLocaleString("en-IN")}
                    </span>
                  </div>
                  <div>
                    <span className="text-accent-green block">Target</span>
                    <span className="text-foreground">
                      ₹{Number(order.targetPrice).toLocaleString("en-IN")}
                    </span>
                  </div>
                  <div>
                    <span className="text-accent-red block">SL</span>
                    <span className="text-foreground">
                      ₹{Number(order.stopLoss).toLocaleString("en-IN")}
                    </span>
                  </div>
                </div>

                {/* P&L if executed */}
                {order.pnl !== null && order.pnl !== undefined && (
                  <div
                    className={`mt-2 pt-2 border-t border-input-border text-xs font-mono font-bold ${
                      order.pnl >= 0 ? "text-accent-green" : "text-accent-red"
                    }`}
                  >
                    P&L: {order.pnl >= 0 ? "+" : ""}₹
                    {Number(order.pnl).toLocaleString("en-IN")}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
