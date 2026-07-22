/**
 * Dashboard — brokerage-style trading terminal
 */

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import {
  getPortfolio,
  connectTradeWebSocket,
  resetGame,
} from "@/lib/api";
import NameModal from "@/components/NameModal";
import TradeTicket from "@/components/TradeTicket";
import PortfolioPanel from "@/components/PortfolioPanel";
import WatchlistPanel from "@/components/WatchlistPanel";
import LeaderboardPanel from "@/components/LeaderboardPanel";
import TradeLog from "@/components/TradeLog";

function fmt(n) {
  return `₹${Number(n || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function HomePage() {
  const router = useRouter();
  const { user, profile, loading, needsName, logout } = useAuth();

  const [portfolio, setPortfolio] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [wsEvents, setWsEvents] = useState([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [livePrices, setLivePrices] = useState({});
  const [resetting, setResetting] = useState(false);
  const wsRef = useRef(null);
  const reconnectTimeoutRef = useRef(null);

  useEffect(() => {
    if (!loading && !user) router.push("/login");
  }, [user, loading, router]);

  const refresh = useCallback(async (refreshDependents = true) => {
    try {
      const data = await getPortfolio();
      setPortfolio(data);
      if (refreshDependents) setRefreshKey((k) => k + 1);
    } catch (err) {
      console.error("Portfolio fetch failed:", err);
    }
  }, []);

  useEffect(() => {
    if (user && profile) refresh();
  }, [user, profile, refresh]);

  // WebSocket ticks remain the instant path. This poll is a safety net for an
  // idle/disconnected Yahoo stream and refreshes valuation from a REST quote.
  useEffect(() => {
    if (!user || !profile) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") refresh(false);
    }, 5000);
    return () => clearInterval(timer);
  }, [user, profile, refresh]);

  const connectWs = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    const ws = connectTradeWebSocket(
      (data) => {
        if (data.type === "PRICE_TICK" && data.symbol && data.price > 0) {
          setLivePrices((prev) => ({
            ...prev,
            [data.symbol]: data,
          }));
          setPortfolio((current) => {
            if (!current) return current;

            let openPnl = 0;
            let netWorth = current.cashBalance;
            let longExposure = 0;
            let shortExposure = 0;
            const positions = current.positions.map((position) => {
              const price =
                position.symbol === data.symbol
                  ? Number(data.price)
                  : Number(position.currentPrice ?? position.entryPrice);
              const direction = position.positionType === "LONG" ? 1 : -1;
              const pnl = (price - position.entryPrice) * position.quantity * direction;
              const cost = position.entryPrice * position.quantity;
              const marketValue = price * position.quantity;

              openPnl += pnl;
              if (position.positionType === "LONG") {
                netWorth += marketValue;
                longExposure += marketValue;
              } else {
                netWorth += (2 * position.entryPrice - price) * position.quantity;
                shortExposure += cost;
              }

              return {
                ...position,
                currentPrice: price,
                marketValue,
                pnl,
                pnlPercent: cost ? (pnl / cost) * 100 : 0,
              };
            });

            return {
              ...current,
              positions,
              openPnl,
              netWorth,
              longExposure,
              shortExposure,
            };
          });
        }
        if (data.type === "TRADE_EVENT") {
          setWsEvents((prev) => [...prev, data]);
          refresh();
        }
      },
      () => setWsConnected(true),
      () => {
        setWsConnected(false);
        reconnectTimeoutRef.current = setTimeout(() => connectWs(), 3000);
      }
    );
    wsRef.current = ws;
  }, [refresh]);

  useEffect(() => {
    if (user && profile) connectWs();
    return () => {
      wsRef.current?.close();
      if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
    };
  }, [user, profile, connectWs]);

  const handleReset = async () => {
    if (
      !confirm(
        "Wipe ALL orders, positions, and trade logs for everyone, and reset balances to ₹1,00,000?"
      )
    ) {
      return;
    }
    setResetting(true);
    try {
      await resetGame();
      await refresh();
    } catch (e) {
      alert(e.message);
    } finally {
      setResetting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="w-10 h-10 border-2 border-accent-blue border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!user) return null;

  const openPnl = portfolio?.openPnl ?? 0;

  return (
    <div className="min-h-screen bg-background">
      {needsName && <NameModal />}

      <header className="border-b border-card-border bg-card-bg/50 backdrop-blur-sm sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div
              className={`w-2 h-2 rounded-full ${
                wsConnected ? "bg-accent-green pulse-dot" : "bg-accent-red"
              }`}
            />
            <h1 className="text-lg font-bold bg-gradient-to-r from-accent-blue to-accent-green bg-clip-text text-transparent">
              StockGame
            </h1>
            <span className="text-[10px] text-muted hidden sm:inline px-2 py-0.5 rounded-full border border-card-border">
              Spot · Short
            </span>
          </div>

          {profile && (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleReset}
                disabled={resetting}
                className="hidden sm:inline text-[10px] text-muted hover:text-accent-amber px-2 py-1 border border-card-border rounded-lg"
              >
                {resetting ? "Resetting…" : "Reset game"}
              </button>
              <div className="text-right">
                <p className="text-sm font-medium">{profile.name}</p>
                <p className="text-[10px] text-muted font-mono">Cash wallet</p>
              </div>
              <button
                onClick={logout}
                className="text-xs text-muted hover:text-accent-red px-3 py-1.5 rounded-lg border border-card-border"
              >
                Logout
              </button>
            </div>
          )}
        </div>
      </header>

      {profile && (
        <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
          {/* Summary strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="glass-card p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted">Net Worth</p>
              <p className="text-2xl font-bold font-mono text-accent-blue mt-1">
                {fmt(portfolio?.netWorth ?? profile.balance)}
              </p>
            </div>
            <div className="glass-card p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted">Cash Balance</p>
              <p className="text-2xl font-bold font-mono mt-1">
                {fmt(portfolio?.cashBalance ?? profile.balance)}
              </p>
            </div>
            <div className="glass-card p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted">
                Open P&L
              </p>
              <p
                className={`text-2xl font-bold font-mono mt-1 ${
                  openPnl >= 0 ? "text-accent-green" : "text-accent-red"
                }`}
              >
                {openPnl >= 0 ? "+" : ""}
                {fmt(openPnl)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-4 space-y-4">
              <TradeTicket
                cashBalance={portfolio?.cashBalance}
                onPlaced={refresh}
                livePrices={livePrices}
              />
              <WatchlistPanel refreshKey={refreshKey} livePrices={livePrices} />
            </div>

            <div className="lg:col-span-4">
              <PortfolioPanel portfolio={portfolio} onChanged={refresh} />
            </div>

            <div className="lg:col-span-4 space-y-4">
              <LeaderboardPanel refreshKey={refreshKey} />
              <TradeLog wsEvents={wsEvents} />
            </div>
          </div>
        </main>
      )}
    </div>
  );
}
