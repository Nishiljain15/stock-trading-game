/**
 * API Helper — Authenticated REST + WebSocket
 */

import { auth } from "@/lib/firebase";

const DIRECT_BACKEND =
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";
const API_BASE =
  typeof window !== "undefined" && !process.env.NEXT_PUBLIC_API_URL
    ? ""
    : DIRECT_BACKEND;
const WS_BASE = DIRECT_BACKEND.replace(/^http/, "ws");

async function getAuthToken(forceRefresh = false) {
  const user = auth.currentUser;
  if (!user) throw new Error("Not authenticated");
  return user.getIdToken(forceRefresh);
}

async function apiRequest(endpoint, options = {}, _isRetry = false) {
  const token = await getAuthToken(_isRetry);

  let res;
  try {
    res = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...options.headers,
      },
    });
  } catch {
    throw new Error(
      "Cannot reach the game server. Start the backend on port 8000, then refresh."
    );
  }

  // On 401, retry once with a force-refreshed token
  if (res.status === 401 && !_isRetry) {
    return apiRequest(endpoint, options, true);
  }

  if (!res.ok) {
    const text = await res.text();
    let message = `Request failed (HTTP ${res.status})`;
    try {
      const error = JSON.parse(text);
      if (typeof error.detail === "string") message = error.detail;
      else if (Array.isArray(error.detail))
        message = error.detail.map((e) => e.msg || JSON.stringify(e)).join("; ");
      else if (error.detail) message = JSON.stringify(error.detail);
    } catch {
      if (text?.trim()) message = text.trim().slice(0, 200);
    }
    throw new Error(message);
  }

  if (res.status === 204) return null;
  return res.json();

}


export async function placeOrder(orderData) {
  return apiRequest("/api/orders", {
    method: "POST",
    body: JSON.stringify(orderData),
  });
}

export async function cancelOrder(orderId) {
  return apiRequest(`/api/orders/${orderId}/cancel`, { method: "POST" });
}

export async function closePosition(positionId, quantity = null) {
  return apiRequest(`/api/positions/${positionId}/close`, {
    method: "POST",
    body: JSON.stringify({ quantity }),
  });
}

export async function getPortfolio() {
  return apiRequest("/api/portfolio");
}

export async function getBalance() {
  return apiRequest("/api/balance");
}

export async function getOrders() {
  return apiRequest("/api/orders");
}

export async function getPositions() {
  return apiRequest("/api/positions");
}

export async function getGlobalLog() {
  return apiRequest("/api/global-log");
}

export async function getLeaderboard() {
  return apiRequest("/api/leaderboard");
}

export async function getWatchlist() {
  return apiRequest("/api/watchlist");
}

export async function addWatchlist(symbol) {
  return apiRequest("/api/watchlist", {
    method: "POST",
    body: JSON.stringify({ symbol }),
  });
}

export async function removeWatchlist(symbol) {
  return apiRequest(`/api/watchlist/${encodeURIComponent(symbol)}`, {
    method: "DELETE",
  });
}

export async function resetGame() {
  return apiRequest("/api/admin/reset-game", { method: "POST" });
}

export async function getStockPrice(symbol) {
  const res = await fetch(
    `${API_BASE}/api/price/${encodeURIComponent(symbol)}`
  );
  if (!res.ok) {
    const error = await res.json().catch(() => ({ detail: "Price lookup failed" }));
    throw new Error(error.detail || `HTTP ${res.status}`);
  }
  return res.json();
}

export async function getChart(symbol, range = "5d", interval = "15m") {
  const res = await fetch(
    `${API_BASE}/api/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}`
  );
  if (!res.ok) {
    const error = await res.json().catch(() => ({ detail: "Chart failed" }));
    throw new Error(error.detail || `HTTP ${res.status}`);
  }
  return res.json();
}

export function connectTradeWebSocket(onMessage, onOpen, onClose) {
  const ws = new WebSocket(`${WS_BASE}/ws/trades`);

  ws.onopen = () => {
    if (onOpen) onOpen();
  };

  ws.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      if (onMessage) onMessage(data);
    } catch (err) {
      console.error("WS message parse error:", err);
    }
  };

  ws.onclose = () => {
    if (onClose) onClose();
  };

  ws.onerror = (err) => {
    console.error("WS error:", err);
  };

  return ws;
}
