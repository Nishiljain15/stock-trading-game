/**
 * Trade ticket — Long / Short with limit entry, compulsory SL/TP, chart.
 */

"use client";

import { useEffect, useRef, useState } from "react";
import { placeOrder, getStockPrice, getChart, addWatchlist } from "@/lib/api";
import StockChart from "@/components/StockChart";

const POPULAR = [
  "RELIANCE.NS",
  "TCS.NS",
  "INFY.NS",
  "HDFCBANK.NS",
  "ICICIBANK.NS",
  "SBIN.NS",
];

export default function TradeTicket({ onPlaced, cashBalance, livePrices = {} }) {
  const [symbol, setSymbol] = useState("");
  const [positionType, setPositionType] = useState("LONG");
  const [quantity, setQuantity] = useState("");
  const [entryPrice, setEntryPrice] = useState("");
  const [targetPrice, setTargetPrice] = useState("");
  const [stopLoss, setStopLoss] = useState("");
  const [livePrice, setLivePrice] = useState(null);
  const [bars, setBars] = useState([]);
  const [priceLoading, setPriceLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const debounceRef = useRef(null);

  const loadSymbol = async (sym) => {
    if (!sym || sym.length < 3) {
      setLivePrice(null);
      setBars([]);
      return;
    }
    setPriceLoading(true);
    try {
      const [priceData, chartData] = await Promise.all([
        getStockPrice(sym),
        getChart(sym).catch(() => ({ bars: [] })),
      ]);
      setLivePrice(priceData);
      setEntryPrice(String(priceData.price));
      setBars(chartData.bars || []);
    } catch {
      setLivePrice(null);
      setBars([]);
    } finally {
      setPriceLoading(false);
    }
  };

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (symbol.length >= 3) {
      debounceRef.current = setTimeout(() => loadSymbol(symbol), 500);
    } else {
      setLivePrice(null);
      setBars([]);
    }
    return () => clearTimeout(debounceRef.current);
  }, [symbol]);

  const streamedTick = livePrices[symbol.toUpperCase().trim()];
  const displayedPrice = streamedTick
    ? {
        ...(livePrice || { symbol: streamedTick.symbol }),
        price: Number(streamedTick.price),
        dayHigh: streamedTick.dayHigh ?? livePrice?.dayHigh,
        dayLow: streamedTick.dayLow ?? livePrice?.dayLow,
      }
    : livePrice;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");

    const qty = parseInt(quantity, 10);
    const entry = parseFloat(entryPrice);
    const target = parseFloat(targetPrice);
    const sl = parseFloat(stopLoss);

    if (!symbol.trim()) return setError("Enter a symbol");
    if (!qty || qty < 1) return setError("Enter a valid quantity");
    if (!entry || !target || !sl) return setError("Entry, target and stop-loss are required");

    if (positionType === "LONG") {
      if (target <= entry) return setError("LONG: target must be above entry");
      if (sl >= entry) return setError("LONG: stop-loss must be below entry");
    } else {
      if (target >= entry) return setError("SHORT: target must be below entry");
      if (sl <= entry) return setError("SHORT: stop-loss must be above entry");
    }

    const cost = entry * qty;
    if (cashBalance != null && cost > cashBalance) {
      return setError(
        `Need ₹${cost.toLocaleString("en-IN")} cash (you have ₹${cashBalance.toLocaleString("en-IN")})`
      );
    }

    setLoading(true);
    try {
      const order = await placeOrder({
        symbol: symbol.toUpperCase().trim(),
        positionType,
        quantity: qty,
        entryPrice: entry,
        targetPrice: target,
        stopLoss: sl,
      });
      setSuccess(
        order.status === "EXECUTED"
          ? `${positionType} opened @ ₹${order.filledPrice}`
          : `Limit order pending @ ₹${entry}`
      );
      setQuantity("");
      setTargetPrice("");
      setStopLoss("");
      onPlaced?.();
      setTimeout(() => setSuccess(""), 3000);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="glass-card p-5 animate-fade-in-up space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-accent-blue pulse-dot" />
          Trade
        </h2>
        {cashBalance != null && (
          <span className="text-[10px] font-mono text-muted">
            Cash ₹{cashBalance.toLocaleString("en-IN")}
          </span>
        )}
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label className="block text-xs text-muted mb-1">Symbol</label>
          <div className="flex gap-2">
            <input
              className="input-field font-mono text-sm flex-1"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value.toUpperCase())}
              placeholder="RELIANCE.NS"
              required
            />
            <button
              type="button"
              disabled={!symbol}
              onClick={() => addWatchlist(symbol).catch(() => {})}
              className="px-3 rounded-xl border border-input-border text-xs text-muted hover:text-accent-blue"
              title="Add to private watchlist"
            >
              ★
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {POPULAR.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setSymbol(s);
                  loadSymbol(s);
                }}
                className="text-[10px] px-2 py-0.5 rounded-full bg-input-bg border border-input-border text-muted hover:text-accent-blue"
              >
                {s.replace(".NS", "")}
              </button>
            ))}
          </div>
        </div>

        {priceLoading && (
          <p className="text-[10px] text-muted">Fetching price & chart…</p>
        )}
        {displayedPrice && !priceLoading && (
          <div className="space-y-2">
            <div className="text-[10px] font-mono p-2 rounded-lg bg-accent-blue/5 border border-accent-blue/10">
              <span className="text-muted">LTP </span>
              <span className="text-accent-blue font-bold">
                ₹{displayedPrice.price.toLocaleString("en-IN")}
              </span>
              <span className="text-muted ml-2">H ₹{displayedPrice.dayHigh}</span>
              <span className="text-muted ml-2">L ₹{displayedPrice.dayLow}</span>
            </div>
            <StockChart bars={bars} height={140} />
          </div>
        )}

        <div>
          <label className="block text-xs text-muted mb-1">Side</label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setPositionType("LONG")}
              className={`py-2.5 rounded-xl text-sm font-bold ${
                positionType === "LONG"
                  ? "bg-accent-green text-black"
                  : "bg-input-bg text-muted border border-input-border"
              }`}
            >
              ▲ Long (Buy)
            </button>
            <button
              type="button"
              onClick={() => setPositionType("SHORT")}
              className={`py-2.5 rounded-xl text-sm font-bold ${
                positionType === "SHORT"
                  ? "bg-accent-red text-white"
                  : "bg-input-bg text-muted border border-input-border"
              }`}
            >
              ▼ Short (Sell)
            </button>
          </div>
        </div>

        <div>
          <label className="block text-xs text-muted mb-1">Quantity</label>
          <input
            type="number"
            min="1"
            className="input-field font-mono text-sm"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            required
          />
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="block text-[10px] text-muted mb-1">Entry ₹</label>
            <input
              type="number"
              step="0.01"
              className="input-field font-mono text-sm py-2 px-3"
              value={entryPrice}
              onChange={(e) => setEntryPrice(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="block text-[10px] text-accent-green mb-1">Target ₹</label>
            <input
              type="number"
              step="0.01"
              className="input-field font-mono text-sm py-2 px-3"
              value={targetPrice}
              onChange={(e) => setTargetPrice(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="block text-[10px] text-accent-red mb-1">Stop ₹</label>
            <input
              type="number"
              step="0.01"
              className="input-field font-mono text-sm py-2 px-3"
              value={stopLoss}
              onChange={(e) => setStopLoss(e.target.value)}
              required
            />
          </div>
        </div>

        <p className="text-[10px] text-muted leading-relaxed">
          Limit fills when LTP reaches entry. Target & stop-loss are required and
          auto-exit the position. You can also exit manually anytime.
        </p>

        <button
          type="submit"
          disabled={loading}
          className={`btn-glow w-full py-3 rounded-xl font-bold text-sm disabled:opacity-40 ${
            positionType === "LONG"
              ? "bg-accent-green text-black"
              : "bg-accent-red text-white"
          }`}
        >
          {loading
            ? "Submitting…"
            : positionType === "LONG"
              ? "Buy to Open"
              : "Sell to Open (Short)"}
        </button>
      </form>

      {error && (
        <div className="p-2.5 rounded-lg bg-accent-red/10 border border-accent-red/20 text-accent-red text-xs text-center">
          {error}
        </div>
      )}
      {success && (
        <div className="p-2.5 rounded-lg bg-accent-green/10 border border-accent-green/20 text-accent-green text-xs text-center">
          {success}
        </div>
      )}
    </div>
  );
}
