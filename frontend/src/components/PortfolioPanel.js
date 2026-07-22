/**
 * Portfolio list + position drawer (exit / cancel).
 */

"use client";

import { useState } from "react";
import { cancelOrder, closePosition } from "@/lib/api";

function fmt(n) {
  if (n == null || Number.isNaN(n)) return "—";
  return `₹${Number(n).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function pnlClass(n) {
  if (n == null) return "text-muted";
  return n >= 0 ? "text-accent-green" : "text-accent-red";
}

export default function PortfolioPanel({ portfolio, onChanged }) {
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const [exitQty, setExitQty] = useState("");
  const [msg, setMsg] = useState("");

  const positions = portfolio?.positions || [];
  const pending = portfolio?.pendingOrders || [];
  const selectedPosition =
    selected?.kind === "position"
      ? positions.find((position) => position.id === selected.id) || selected
      : selected;

  const openDrawer = (item, kind) => {
    setSelected({ ...item, kind });
    setExitQty(item.quantity ? String(item.quantity) : "");
    setMsg("");
  };

  const handleCancel = async () => {
    if (!selected || selected.kind !== "order") return;
    setBusy(true);
    setMsg("");
    try {
      await cancelOrder(selected.id);
      setSelected(null);
      onChanged?.();
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleExit = async (full = false) => {
    if (!selected || selected.kind !== "position") return;
    const qty = full ? selected.quantity : parseInt(exitQty, 10);
    if (!qty || qty < 1 || qty > selected.quantity) {
      setMsg("Enter a valid exit quantity");
      return;
    }
    setBusy(true);
    setMsg("");
    try {
      await closePosition(selected.id, qty);
      setSelected(null);
      onChanged?.();
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="glass-card p-5 animate-fade-in-up relative">
      <h2 className="text-lg font-bold mb-4 flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-accent-amber pulse-dot" />
        Your Portfolio
      </h2>

      <div className="space-y-4 max-h-[560px] overflow-y-auto pr-1">
        <section>
          <p className="text-[10px] uppercase tracking-wider text-muted mb-2">
            Open positions
          </p>
          {positions.length === 0 ? (
            <p className="text-sm text-muted py-4 text-center">No open positions</p>
          ) : (
            <ul className="space-y-2">
              {positions.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => openDrawer(p, "position")}
                    className="w-full text-left p-3 rounded-xl bg-input-bg border border-input-border hover:border-accent-blue/40 transition-colors"
                  >
                    <div className="flex justify-between items-start">
                      <div>
                        <span className="font-mono font-bold text-sm">{p.symbol}</span>
                        <span
                          className={`ml-2 text-[10px] font-bold px-1.5 py-0.5 rounded ${
                            p.positionType === "LONG"
                              ? "bg-accent-green/15 text-accent-green"
                              : "bg-accent-red/15 text-accent-red"
                          }`}
                        >
                          {p.positionType}
                        </span>
                      </div>
                      <span className={`font-mono text-sm ${pnlClass(p.pnl)}`}>
                        {p.pnl >= 0 ? "+" : ""}
                        {fmt(p.pnl)}
                      </span>
                    </div>
                    <div className="mt-1 text-[10px] font-mono text-muted flex justify-between">
                      <span>
                        {p.quantity} @ {fmt(p.entryPrice)}
                      </span>
                      <span>LTP {fmt(p.currentPrice)}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <p className="text-[10px] uppercase tracking-wider text-muted mb-2">
            Pending orders
          </p>
          {pending.length === 0 ? (
            <p className="text-sm text-muted py-2 text-center">No pending orders</p>
          ) : (
            <ul className="space-y-2">
              {pending.map((o) => (
                <li key={o.id}>
                  <button
                    type="button"
                    onClick={() => openDrawer(o, "order")}
                    className="w-full text-left p-3 rounded-xl bg-input-bg border border-accent-amber/20 hover:border-accent-amber/50 transition-colors"
                  >
                    <div className="flex justify-between">
                      <div>
                        <span className="font-mono font-bold text-sm">{o.symbol}</span>
                        <span className="ml-2 text-[10px] text-accent-amber">PENDING</span>
                      </div>
                      <span className="text-[10px] font-mono text-muted">
                        {o.positionType} · {o.quantity} @ {fmt(o.limitPrice)}
                      </span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Drawer */}
      {selected && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-md h-full bg-card-bg border-l border-card-border p-6 overflow-y-auto animate-fade-in-up shadow-2xl">
            <div className="flex justify-between items-start mb-6">
              <div>
                <h3 className="text-xl font-bold font-mono">{selected.symbol}</h3>
                <p className="text-xs text-muted mt-1">
                  {selected.kind === "position" ? "Open position" : "Pending order"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="text-muted hover:text-foreground text-sm px-2"
              >
                Close
              </button>
            </div>

            {selected.kind === "position" ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div className="p-3 rounded-xl bg-input-bg border border-input-border">
                    <p className="text-[10px] text-muted">Type</p>
                    <p className="font-bold">{selectedPosition.positionType}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-input-bg border border-input-border">
                    <p className="text-[10px] text-muted">Qty</p>
                    <p className="font-mono font-bold">{selectedPosition.quantity}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-input-bg border border-input-border">
                    <p className="text-[10px] text-muted">Avg entry</p>
                    <p className="font-mono">{fmt(selectedPosition.entryPrice)}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-input-bg border border-input-border">
                    <p className="text-[10px] text-muted">Current</p>
                    <p className="font-mono">{fmt(selectedPosition.currentPrice)}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-input-bg border border-input-border">
                    <p className="text-[10px] text-muted">Market value</p>
                    <p className="font-mono">{fmt(selectedPosition.marketValue)}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-input-bg border border-input-border">
                    <p className="text-[10px] text-muted">Open P&L</p>
                    <p className={`font-mono font-bold ${pnlClass(selectedPosition.pnl)}`}>
                      {fmt(selectedPosition.pnl)}
                      {selectedPosition.pnlPercent != null && (
                        <span className="text-[10px] ml-1">
                          ({selectedPosition.pnlPercent.toFixed(2)}%)
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-input-bg border border-input-border">
                    <p className="text-[10px] text-muted">Target</p>
                    <p className="font-mono text-accent-green">{fmt(selectedPosition.targetPrice)}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-input-bg border border-input-border">
                    <p className="text-[10px] text-muted">Stop-loss</p>
                    <p className="font-mono text-accent-red">{fmt(selectedPosition.stopLoss)}</p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-muted mb-1">
                    Exit quantity (partial or full)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max={selectedPosition.quantity}
                    className="input-field font-mono text-sm"
                    value={exitQty}
                    onChange={(e) => setExitQty(e.target.value)}
                  />
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleExit(false)}
                  className="w-full py-3 rounded-xl font-bold text-sm bg-accent-amber text-black disabled:opacity-40"
                >
                  {selectedPosition.positionType === "LONG"
                    ? "Sell to Close"
                    : "Buy to Cover"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleExit(true)}
                  className="w-full py-2.5 rounded-xl font-bold text-sm border border-accent-red/40 text-accent-red disabled:opacity-40"
                >
                  Exit entire position
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div className="p-3 rounded-xl bg-input-bg border border-input-border">
                    <p className="text-[10px] text-muted">Side</p>
                    <p className="font-bold">{selected.positionType}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-input-bg border border-input-border">
                    <p className="text-[10px] text-muted">Qty</p>
                    <p className="font-mono">{selected.quantity}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-input-bg border border-input-border col-span-2">
                    <p className="text-[10px] text-muted">Limit entry</p>
                    <p className="font-mono text-lg">{fmt(selected.limitPrice)}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-input-bg border border-input-border">
                    <p className="text-[10px] text-muted">Target</p>
                    <p className="font-mono text-accent-green">{fmt(selected.targetPrice)}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-input-bg border border-input-border">
                    <p className="text-[10px] text-muted">Stop</p>
                    <p className="font-mono text-accent-red">{fmt(selected.stopLoss)}</p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleCancel}
                  className="w-full py-3 rounded-xl font-bold text-sm bg-accent-red text-white disabled:opacity-40"
                >
                  Cancel Order
                </button>
              </div>
            )}

            {msg && (
              <p className="mt-4 text-xs text-center text-accent-red">{msg}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
