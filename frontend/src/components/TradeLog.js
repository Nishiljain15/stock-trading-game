/**
 * TradeLog — Real-time Global Trade Feed
 * ========================================
 * The live scoreboard showing all executed trades across ALL players.
 * New events animate in from the top.
 *
 * Data comes from two sources:
 *   1. Initial load via GET /api/global-log (REST)
 *   2. Live updates via WebSocket events (pushed by the Matching Engine)
 */

"use client";

import { useEffect, useState } from "react";
import { getGlobalLog } from "@/lib/api";

const EVENT_STYLES = {
  ENTRY_HIT: { emoji: "🎯", label: "Entry Hit", color: "text-accent-blue" },
  TARGET_HIT: { emoji: "🟢", label: "Target Hit", color: "text-accent-green" },
  STOPLOSS_HIT: { emoji: "🔴", label: "Stop-Loss", color: "text-accent-red" },
};

export default function TradeLog({ wsEvents = [] }) {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);

  // Fetch initial logs from REST API
  useEffect(() => {
    const fetchLogs = async () => {
      try {
        const data = await getGlobalLog();
        setLogs(data);
      } catch (err) {
        console.error("Failed to fetch global log:", err);
      } finally {
        setLoading(false);
      }
    };
    fetchLogs();
  }, []);

  // Merge WebSocket events into the log (prepend, newest first)
  useEffect(() => {
    if (wsEvents.length > 0) {
      const latest = wsEvents[wsEvents.length - 1];
      // Avoid duplicates by checking orderId
      setLogs((prev) => {
        const exists = prev.some((l) => l.orderId === latest.orderId && l.event === latest.event);
        if (exists) return prev;
        // Create a log entry from the WS event
        const newEntry = {
          id: `ws-${Date.now()}`,
          orderId: latest.orderId,
          userId: latest.userId,
          userName: latest.userName,
          symbol: latest.symbol,
          side: latest.side,
          event: latest.event,
          price: latest.price,
          pnl: latest.pnl,
          timestamp: latest.timestamp,
        };
        return [newEntry, ...prev].slice(0, 50); // Keep max 50
      });
    }
  }, [wsEvents]);

  /**
   * Format a timestamp for display.
   */
  const formatTime = (ts) => {
    if (!ts) return "";
    try {
      const date = new Date(ts);
      return date.toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
    } catch {
      return "";
    }
  };

  return (
    <div className="glass-card p-6 animate-fade-in-up">
      <h2 className="text-lg font-bold text-foreground mb-4 flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-accent-green pulse-dot" />
        Live Trade Feed
        <span className="text-xs font-normal text-muted ml-auto">
          All Players
        </span>
      </h2>

      {loading ? (
        <div className="flex items-center justify-center py-8">
          <div className="w-6 h-6 border-2 border-accent-green border-t-transparent rounded-full animate-spin" />
        </div>
      ) : logs.length === 0 ? (
        <div className="text-center py-8">
          <div className="text-3xl mb-2">📡</div>
          <p className="text-sm text-muted">No trades yet</p>
          <p className="text-xs text-muted mt-1">
            Trades will appear here in real-time
          </p>
        </div>
      ) : (
        <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
          {logs.map((log, index) => {
            const style = EVENT_STYLES[log.event] || EVENT_STYLES.ENTRY_HIT;
            const isNew = index === 0 && wsEvents.length > 0;

            return (
              <div
                key={log.id || index}
                className={`p-3 rounded-xl bg-input-bg border border-input-border transition-all ${
                  isNew ? "animate-fade-in-up border-accent-green/30" : ""
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-sm">{style.emoji}</span>
                    <div>
                      <span className="text-xs font-bold text-foreground">
                        {log.userName}
                      </span>
                      <span className="text-[10px] text-muted ml-1.5">
                        {log.side}{" "}
                        <span className="font-mono text-foreground">
                          {log.symbol?.replace(".NS", "")}
                        </span>
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className={`text-xs font-mono font-bold ${style.color}`}>
                      {style.label}
                    </span>
                    <span className="text-[10px] text-muted block">
                      {formatTime(log.timestamp)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between mt-1.5 pt-1.5 border-t border-input-border">
                  <span className="text-[10px] font-mono text-muted">
                    @ ₹{Number(log.price).toLocaleString("en-IN")}
                  </span>
                  {log.pnl !== null && log.pnl !== undefined && (
                    <span
                      className={`text-xs font-mono font-bold ${
                        log.pnl >= 0 ? "text-accent-green" : "text-accent-red"
                      }`}
                    >
                      {log.pnl >= 0 ? "+" : ""}₹
                      {Number(log.pnl).toLocaleString("en-IN")}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
