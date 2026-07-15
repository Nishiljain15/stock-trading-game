/**
 * API Helper — Authenticated REST calls + WebSocket
 * ====================================================
 * All communication with our FastAPI backend goes through here.
 *
 * Why a centralized API module?
 * 1. Every request needs the Firebase auth token in the header
 * 2. The base URL changes between dev and production
 * 3. Error handling is consistent across all calls
 *
 * The Firebase ID token is a JWT that expires every hour.
 * getIdToken() automatically refreshes it if needed.
 */

import { auth } from "@/lib/firebase";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const WS_BASE = API_BASE.replace("http", "ws");

/**
 * Get the current user's Firebase ID token.
 * This is the JWT we send in the Authorization header.
 * getIdToken(true) forces a refresh if the token is expired.
 */
async function getAuthToken() {
  const user = auth.currentUser;
  if (!user) throw new Error("Not authenticated");
  return user.getIdToken();
}

/**
 * Make an authenticated API request to our FastAPI backend.
 */
async function apiRequest(endpoint, options = {}) {
  const token = await getAuthToken();

  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...options.headers,
    },
  });

  if (!res.ok) {
    const error = await res.json().catch(() => ({ detail: "Request failed" }));
    throw new Error(error.detail || `HTTP ${res.status}`);
  }

  return res.json();
}

// ─── REST API Functions ────────────────────────────────────────────────

/**
 * Place a new order.
 * @param {Object} orderData - { symbol, side, quantity, entryPrice, targetPrice, stopLoss }
 */
export async function placeOrder(orderData) {
  return apiRequest("/api/orders", {
    method: "POST",
    body: JSON.stringify(orderData),
  });
}

/**
 * Get the current user's balance and profile.
 */
export async function getBalance() {
  return apiRequest("/api/balance");
}

/**
 * Get the current user's orders (newest first).
 */
export async function getOrders() {
  return apiRequest("/api/orders");
}

/**
 * Get the global trade log (public, but we send token for consistency).
 */
export async function getGlobalLog() {
  return apiRequest("/api/global-log");
}

// ─── WebSocket Connection ──────────────────────────────────────────────

/**
 * Connect to the backend's WebSocket for real-time trade events.
 * Returns the WebSocket instance so the caller can add event listeners.
 *
 * Usage:
 *   const ws = connectTradeWebSocket(
 *     (event) => console.log("Trade:", event),
 *     () => console.log("Connected"),
 *     () => console.log("Disconnected"),
 *   );
 *   // Later: ws.close();
 */
export function connectTradeWebSocket(onMessage, onOpen, onClose) {
  const ws = new WebSocket(`${WS_BASE}/ws/trades`);

  ws.onopen = () => {
    console.log("🔌 WebSocket connected to backend");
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
    console.log("🔌 WebSocket disconnected");
    if (onClose) onClose();
  };

  ws.onerror = (err) => {
    console.error("WS error:", err);
  };

  return ws;
}
