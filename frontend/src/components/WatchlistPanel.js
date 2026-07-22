"use client";

import { useEffect, useState } from "react";
import { getWatchlist, removeWatchlist } from "@/lib/api";

export default function WatchlistPanel({ refreshKey, livePrices = {} }) {
  const [items, setItems] = useState([]);

  const load = async () => {
    try {
      setItems(await getWatchlist());
    } catch {
      setItems([]);
    }
  };

  useEffect(() => {
    load();
  }, [refreshKey]);

  const remove = async (symbol) => {
    try {
      await removeWatchlist(symbol);
      load();
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div className="glass-card p-4">
      <h3 className="text-sm font-bold mb-3 flex items-center gap-2">
        <span className="text-accent-amber">★</span> My Watchlist
        <span className="text-[10px] font-normal text-muted">(private)</span>
      </h3>
      {items.length === 0 ? (
        <p className="text-xs text-muted">Star a symbol while trading to pin it here.</p>
      ) : (
        <ul className="space-y-1.5">
          {items.map((item) => {
            const price = livePrices[item.symbol]?.price ?? item.price;
            return (
            <li
              key={item.symbol}
              className="flex justify-between items-center text-xs font-mono px-2 py-1.5 rounded-lg bg-input-bg border border-input-border"
            >
              <span>{item.symbol}</span>
              <span className="flex items-center gap-2">
                <span className="text-accent-blue">
                  {price != null
                    ? `₹${Number(price).toLocaleString("en-IN")}`
                    : "—"}
                </span>
                <button
                  type="button"
                  onClick={() => remove(item.symbol)}
                  className="text-muted hover:text-accent-red"
                >
                  ×
                </button>
              </span>
            </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
