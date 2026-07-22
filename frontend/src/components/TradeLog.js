"use client";

import { useEffect, useState } from "react";
import { getGlobalLog } from "@/lib/api";

const EVENT_STYLES = {
  OPEN_LONG: { label: "Opened Long", color: "text-accent-green" },
  OPEN_SHORT: { label: "Opened Short", color: "text-accent-red" },
  TARGET_HIT: { label: "Target Hit", color: "text-accent-green" },
  STOPLOSS_HIT: { label: "Stop-Loss", color: "text-accent-red" },
  LIQUIDATED: { label: "Liquidated", color: "text-accent-red" },
  MANUAL_EXIT: { label: "Manual Exit", color: "text-accent-blue" },
  ORDER_CANCELED: { label: "Canceled", color: "text-muted" },
};

export default function TradeLog({ wsEvents = [] }) {
  const [logs, setLogs] = useState([]);

  useEffect(() => {
    getGlobalLog()
      .then(setLogs)
      .catch(() => setLogs([]));
  }, []);

  useEffect(() => {
    if (!wsEvents.length) return;
    const latest = wsEvents[wsEvents.length - 1];
    setLogs((prev) => {
      const exists = prev.some(
        (l) =>
          l.positionId === latest.positionId &&
          l.event === latest.event &&
          l.timestamp === latest.timestamp
      );
      if (exists) return prev;
      return [
        {
          id: `ws-${Date.now()}`,
          ...latest,
        },
        ...prev,
      ].slice(0, 80);
    });
  }, [wsEvents]);

  return (
    <div className="glass-card p-4">
      <h3 className="text-sm font-bold mb-3 flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-accent-blue pulse-dot" />
        Live Market Tape
      </h3>
      <ul className="space-y-2 max-h-80 overflow-y-auto">
        {logs.length === 0 && (
          <li className="text-xs text-muted text-center py-6">No trades yet</li>
        )}
        {logs.map((log) => {
          const style = EVENT_STYLES[log.event] || {
            label: log.event,
            color: "text-muted",
          };
          return (
            <li
              key={log.id}
              className="p-2 rounded-lg bg-input-bg/80 border border-input-border text-xs"
            >
              <div className="flex justify-between gap-2">
                <span className="font-medium truncate">{log.userName}</span>
                <span className={`font-mono ${style.color}`}>{style.label}</span>
              </div>
              <div className="mt-0.5 font-mono text-muted flex justify-between">
                <span>
                  {log.symbol} {log.positionType || ""}{" "}
                  {log.quantity ? `×${log.quantity}` : ""}
                </span>
                <span>
                  ₹{Number(log.price || 0).toLocaleString("en-IN")}
                  {log.pnl != null && (
                    <span
                      className={
                        log.pnl >= 0 ? " text-accent-green" : " text-accent-red"
                      }
                    >
                      {" "}
                      ({log.pnl >= 0 ? "+" : ""}
                      {log.pnl})
                    </span>
                  )}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
