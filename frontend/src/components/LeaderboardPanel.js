"use client";

import { useEffect, useState } from "react";
import { getLeaderboard } from "@/lib/api";

function fmt(n) {
  return `₹${Number(n || 0).toLocaleString("en-IN", {
    maximumFractionDigits: 0,
  })}`;
}

export default function LeaderboardPanel({ refreshKey }) {
  const [rows, setRows] = useState([]);
  const [expanded, setExpanded] = useState(null);

  useEffect(() => {
    getLeaderboard()
      .then(setRows)
      .catch(() => setRows([]));
  }, [refreshKey]);

  return (
    <div className="glass-card p-4">
      <h3 className="text-sm font-bold mb-3 flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-accent-green pulse-dot" />
        Leaderboard
      </h3>
      {rows.length === 0 ? (
        <p className="text-xs text-muted">No players yet</p>
      ) : (
        <ul className="space-y-2 max-h-72 overflow-y-auto">
          {rows.map((r) => (
            <li key={r.uid} className="rounded-xl border border-input-border bg-input-bg/60 overflow-hidden">
              <button
                type="button"
                onClick={() => setExpanded(expanded === r.uid ? null : r.uid)}
                className="w-full flex items-center gap-3 p-2.5 text-left"
              >
                <span className="text-xs font-mono text-muted w-6">#{r.rank}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{r.name}</p>
                  <p className="text-[10px] font-mono text-muted">
                    Cash {fmt(r.cashBalance)} · Open P&L{" "}
                    <span className={r.openPnl >= 0 ? "text-accent-green" : "text-accent-red"}>
                      {fmt(r.openPnl)}
                    </span>
                  </p>
                </div>
                <span className="text-sm font-mono font-bold text-accent-blue">
                  {fmt(r.netWorth)}
                </span>
              </button>
              {expanded === r.uid && (
                <div className="px-3 pb-3 border-t border-input-border pt-2 space-y-1">
                  <p className="text-[10px] text-muted uppercase">Portfolio</p>
                  {(r.positions || []).length === 0 ? (
                    <p className="text-[10px] text-muted">No open positions</p>
                  ) : (
                    r.positions.map((p) => (
                      <div
                        key={p.id}
                        className="flex justify-between text-[10px] font-mono"
                      >
                        <span>
                          {p.symbol}{" "}
                          <span
                            className={
                              p.positionType === "LONG"
                                ? "text-accent-green"
                                : "text-accent-red"
                            }
                          >
                            {p.positionType}
                          </span>{" "}
                          ×{p.quantity}
                        </span>
                        <span className={p.pnl >= 0 ? "text-accent-green" : "text-accent-red"}>
                          {fmt(p.pnl)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
