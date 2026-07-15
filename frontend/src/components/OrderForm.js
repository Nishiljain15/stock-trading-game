/**
 * OrderForm — Place Buy/Sell Orders
 * ====================================
 * A glassmorphism form with:
 *   - Symbol input (e.g., RELIANCE.NS)
 *   - BUY/SELL toggle with color indicators
 *   - Quantity, Entry Price, Target, Stop-Loss fields
 *   - Client-side validation matching backend rules
 *   - Loading state and success/error feedback
 */

"use client";

import { useState } from "react";
import { placeOrder } from "@/lib/api";

const POPULAR_SYMBOLS = [
  "RELIANCE.NS",
  "TCS.NS",
  "INFY.NS",
  "HDFCBANK.NS",
  "ICICIBANK.NS",
  "SBIN.NS",
  "WIPRO.NS",
  "TATAMOTORS.NS",
];

export default function OrderForm({ onOrderPlaced }) {
  const [symbol, setSymbol] = useState("");
  const [side, setSide] = useState("BUY");
  const [quantity, setQuantity] = useState("");
  const [entryPrice, setEntryPrice] = useState("");
  const [targetPrice, setTargetPrice] = useState("");
  const [stopLoss, setStopLoss] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const resetForm = () => {
    setSymbol("");
    setQuantity("");
    setEntryPrice("");
    setTargetPrice("");
    setStopLoss("");
    setError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");

    // Client-side validation
    const qty = parseInt(quantity);
    const entry = parseFloat(entryPrice);
    const target = parseFloat(targetPrice);
    const sl = parseFloat(stopLoss);

    if (!symbol.trim()) {
      setError("Enter a stock symbol");
      return;
    }
    if (!qty || qty < 1 || qty > 1000) {
      setError("Quantity must be between 1 and 1000");
      return;
    }
    if (!entry || entry <= 0) {
      setError("Entry price must be positive");
      return;
    }
    if (!target || target <= 0) {
      setError("Target price must be positive");
      return;
    }
    if (!sl || sl <= 0) {
      setError("Stop-loss must be positive");
      return;
    }

    // Price logic validation
    if (side === "BUY") {
      if (target <= entry) {
        setError("BUY: Target must be above entry price");
        return;
      }
      if (sl >= entry) {
        setError("BUY: Stop-loss must be below entry price");
        return;
      }
    } else {
      if (target >= entry) {
        setError("SELL: Target must be below entry price");
        return;
      }
      if (sl <= entry) {
        setError("SELL: Stop-loss must be above entry price");
        return;
      }
    }

    setLoading(true);

    try {
      const order = await placeOrder({
        symbol: symbol.toUpperCase().trim(),
        side,
        quantity: qty,
        entryPrice: entry,
        targetPrice: target,
        stopLoss: sl,
      });

      setSuccess(`Order placed: ${side} ${order.symbol} × ${qty}`);
      resetForm();

      // Notify parent to refresh orders list
      if (onOrderPlaced) onOrderPlaced(order);

      // Clear success message after 3 seconds
      setTimeout(() => setSuccess(""), 3000);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="glass-card p-6 animate-fade-in-up">
      <h2 className="text-lg font-bold text-foreground mb-4 flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-accent-blue pulse-dot" />
        Place Order
      </h2>

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Symbol with quick picks */}
        <div>
          <label className="block text-xs font-medium text-muted mb-1.5">
            Symbol
          </label>
          <input
            type="text"
            placeholder="e.g. RELIANCE.NS"
            value={symbol}
            onChange={(e) => setSymbol(e.target.value.toUpperCase())}
            className="input-field font-mono text-sm"
            required
          />
          <div className="flex flex-wrap gap-1.5 mt-2">
            {POPULAR_SYMBOLS.slice(0, 4).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSymbol(s)}
                className="text-[10px] px-2 py-0.5 rounded-full bg-input-bg border border-input-border text-muted hover:text-accent-blue hover:border-accent-blue/30 transition-colors"
              >
                {s.replace(".NS", "")}
              </button>
            ))}
          </div>
        </div>

        {/* Side toggle */}
        <div>
          <label className="block text-xs font-medium text-muted mb-1.5">
            Side
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setSide("BUY")}
              className={`py-2.5 rounded-xl text-sm font-bold transition-all ${
                side === "BUY"
                  ? "bg-accent-green text-black shadow-lg shadow-accent-green/20"
                  : "bg-input-bg text-muted border border-input-border hover:border-accent-green/30"
              }`}
            >
              ▲ BUY
            </button>
            <button
              type="button"
              onClick={() => setSide("SELL")}
              className={`py-2.5 rounded-xl text-sm font-bold transition-all ${
                side === "SELL"
                  ? "bg-accent-red text-white shadow-lg shadow-accent-red/20"
                  : "bg-input-bg text-muted border border-input-border hover:border-accent-red/30"
              }`}
            >
              ▼ SELL
            </button>
          </div>
        </div>

        {/* Quantity */}
        <div>
          <label className="block text-xs font-medium text-muted mb-1.5">
            Quantity
          </label>
          <input
            type="number"
            min="1"
            max="1000"
            placeholder="10"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            className="input-field font-mono text-sm"
            required
          />
        </div>

        {/* Price fields */}
        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="block text-[10px] font-medium text-muted mb-1">
              Entry ₹
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              placeholder="2850"
              value={entryPrice}
              onChange={(e) => setEntryPrice(e.target.value)}
              className="input-field font-mono text-sm py-2 px-3"
              required
            />
          </div>
          <div>
            <label className="block text-[10px] font-medium text-accent-green mb-1">
              Target ₹
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              placeholder="2900"
              value={targetPrice}
              onChange={(e) => setTargetPrice(e.target.value)}
              className="input-field font-mono text-sm py-2 px-3 focus:border-accent-green focus:shadow-[0_0_0_3px_rgba(0,230,118,0.15)]"
              required
            />
          </div>
          <div>
            <label className="block text-[10px] font-medium text-accent-red mb-1">
              Stop-Loss ₹
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              placeholder="2800"
              value={stopLoss}
              onChange={(e) => setStopLoss(e.target.value)}
              className="input-field font-mono text-sm py-2 px-3 focus:border-accent-red focus:shadow-[0_0_0_3px_rgba(255,23,68,0.15)]"
              required
            />
          </div>
        </div>

        {/* Risk/Reward preview */}
        {entryPrice && targetPrice && stopLoss && quantity && (
          <div className="p-3 rounded-lg bg-input-bg border border-input-border text-xs font-mono">
            <div className="flex justify-between text-muted">
              <span>Cost</span>
              <span>
                ₹
                {(parseFloat(entryPrice) * parseInt(quantity || 0)).toLocaleString("en-IN")}
              </span>
            </div>
            <div className="flex justify-between text-accent-green mt-1">
              <span>Max Profit</span>
              <span>
                ₹
                {Math.abs(
                  (parseFloat(targetPrice) - parseFloat(entryPrice)) *
                    parseInt(quantity || 0)
                ).toLocaleString("en-IN")}
              </span>
            </div>
            <div className="flex justify-between text-accent-red mt-1">
              <span>Max Loss</span>
              <span>
                ₹
                {Math.abs(
                  (parseFloat(stopLoss) - parseFloat(entryPrice)) *
                    parseInt(quantity || 0)
                ).toLocaleString("en-IN")}
              </span>
            </div>
          </div>
        )}

        {/* Submit */}
        <button
          type="submit"
          disabled={loading}
          className={`btn-glow w-full py-3 rounded-xl font-bold text-sm transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
            side === "BUY"
              ? "bg-accent-green text-black"
              : "bg-accent-red text-white"
          }`}
        >
          {loading ? (
            <span className="flex items-center justify-center gap-2">
              <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
              Placing...
            </span>
          ) : (
            `Place ${side} Order`
          )}
        </button>

        {/* ⚠️ No undo warning */}
        <p className="text-[10px] text-center text-muted">
          ⚠️ Orders are final and cannot be cancelled or modified.
        </p>
      </form>

      {/* Messages */}
      {error && (
        <div className="mt-3 p-2.5 rounded-lg bg-accent-red/10 border border-accent-red/20 text-accent-red text-xs text-center">
          {error}
        </div>
      )}
      {success && (
        <div className="mt-3 p-2.5 rounded-lg bg-accent-green/10 border border-accent-green/20 text-accent-green text-xs text-center">
          {success}
        </div>
      )}
    </div>
  );
}
