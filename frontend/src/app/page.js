/**
 * Dashboard — Main Trading Terminal
 * ====================================
 * The home page that combines all components:
 *   - Header with live balance and user info
 *   - Order Form (left)
 *   - Order List (center)
 *   - Trade Log (right)
 *   - WebSocket connection for real-time updates
 *
 * Protected route — redirects to /login if not authenticated.
 */

"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { getBalance, connectTradeWebSocket } from "@/lib/api";
import NameModal from "@/components/NameModal";
import OrderForm from "@/components/OrderForm";
import OrderList from "@/components/OrderList";
import TradeLog from "@/components/TradeLog";

export default function HomePage() {
  const router = useRouter();
  const { user, profile, loading, needsName, logout } = useAuth();

  // Live balance (updated via REST + WebSocket)
  const [balance, setBalance] = useState(null);

  // Trigger to refresh the order list
  const [orderRefresh, setOrderRefresh] = useState(0);

  // WebSocket trade events (passed to TradeLog)
  const [wsEvents, setWsEvents] = useState([]);

  // WebSocket connection status
  const [wsConnected, setWsConnected] = useState(false);
  const wsRef = useRef(null);
  const reconnectTimeoutRef = useRef(null);

  // Redirect to login if not authenticated
  useEffect(() => {
    if (!loading && !user) {
      router.push("/login");
    }
  }, [user, loading, router]);

  // Fetch balance on mount and when profile changes
  useEffect(() => {
    if (user && profile) {
      fetchBalance();
    }
  }, [user, profile]);

  const fetchBalance = async () => {
    try {
      const data = await getBalance();
      setBalance(data.balance);
    } catch (err) {
      console.error("Failed to fetch balance:", err);
    }
  };

  // ── WebSocket Connection ──
  // Connect once when the user is authenticated.
  // Auto-reconnect on disconnect.
  const connectWs = useCallback(() => {
    // Don't reconnect if already connected or component unmounted
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    const ws = connectTradeWebSocket(
      // onMessage: Handle trade events from the Matching Engine
      (data) => {
        if (data.type === "TRADE_EVENT") {
          // Add to events array (TradeLog reads this)
          setWsEvents((prev) => [...prev, data]);

          // If this event is for the current user, update balance
          if (data.userId === user?.uid && data.newBalance !== undefined) {
            setBalance(data.newBalance);
          }

          // Refresh order list to show updated statuses
          setOrderRefresh((prev) => prev + 1);
        }
      },
      // onOpen
      () => setWsConnected(true),
      // onClose: Auto-reconnect after 3 seconds
      () => {
        setWsConnected(false);
        reconnectTimeoutRef.current = setTimeout(() => {
          console.log("🔄 Reconnecting WebSocket...");
          connectWs();
        }, 3000);
      }
    );

    wsRef.current = ws;
  }, [user]);

  useEffect(() => {
    if (user && profile) {
      connectWs();
    }

    return () => {
      // Cleanup on unmount
      if (wsRef.current) {
        wsRef.current.close();
      }
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
    };
  }, [user, profile, connectWs]);

  // Called when a new order is successfully placed
  const handleOrderPlaced = () => {
    setOrderRefresh((prev) => prev + 1);
    fetchBalance(); // Refresh balance (soft check might have reserved funds)
  };

  // Loading state
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4">
          <div className="w-10 h-10 border-2 border-accent-blue border-t-transparent rounded-full animate-spin" />
          <p className="text-muted text-sm font-mono">Loading...</p>
        </div>
      </div>
    );
  }

  // Not logged in
  if (!user) return null;

  return (
    <div className="min-h-screen bg-background">
      {/* Name modal for first-time users */}
      {needsName && <NameModal />}

      {/* ── Header ── */}
      <header className="border-b border-card-border bg-card-bg/50 backdrop-blur-sm sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <div
                className={`w-2 h-2 rounded-full ${
                  wsConnected ? "bg-accent-green pulse-dot" : "bg-accent-red"
                }`}
              />
              <h1 className="text-lg font-bold bg-gradient-to-r from-accent-blue to-accent-green bg-clip-text text-transparent">
                StockGame
              </h1>
            </div>
            <span className="text-[10px] text-muted hidden sm:inline px-2 py-0.5 rounded-full border border-card-border">
              {wsConnected ? "🟢 Live" : "🔴 Offline"}
            </span>
          </div>

          {profile && (
            <div className="flex items-center gap-4">
              <div className="text-right">
                <p className="text-sm font-medium text-foreground">
                  {profile.name}
                </p>
                <p className="text-xs font-mono text-accent-green">
                  ₹
                  {(balance !== null ? balance : profile.balance)
                    .toLocaleString("en-IN", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                </p>
              </div>
              <button
                onClick={logout}
                className="text-xs text-muted hover:text-accent-red transition-colors px-3 py-1.5 rounded-lg border border-card-border hover:border-accent-red/30"
              >
                Logout
              </button>
            </div>
          )}
        </div>
      </header>

      {/* ── Dashboard Grid ── */}
      {profile && (
        <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left: Order Form */}
            <div className="lg:col-span-1">
              <OrderForm onOrderPlaced={handleOrderPlaced} />
            </div>

            {/* Center: Your Orders */}
            <div className="lg:col-span-1">
              <OrderList refreshTrigger={orderRefresh} />
            </div>

            {/* Right: Live Trade Feed */}
            <div className="lg:col-span-1">
              <TradeLog wsEvents={wsEvents} />
            </div>
          </div>
        </main>
      )}
    </div>
  );
}
