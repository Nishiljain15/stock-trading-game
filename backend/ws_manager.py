"""
WebSocket Connection Manager
==============================
Manages all active WebSocket connections from frontend clients.

This is the server→client push channel. When the Matching Engine
(Step 8) executes a trade, it calls:

    await manager.broadcast({"event": "TRADE_EXECUTED", ...})

And every connected browser instantly receives the update.

Architecture:
    Browser → connects to ws://localhost:8000/ws/trades
    Server  → adds connection to the manager's set
    Engine  → calls manager.broadcast() on trade events
    Server  → pushes to ALL connected browsers simultaneously
    Browser → disconnects → server removes from set

Why a class and not just a list?
---------------------------------
Encapsulation. The ConnectionManager handles:
  - Thread-safe add/remove of connections
  - Graceful error handling (dead connections don't crash the broadcast)
  - JSON serialization (so callers pass dicts, not raw strings)
  - Logging for debugging connection issues
"""

import json
from typing import Any

from fastapi import WebSocket


class ConnectionManager:
    """
    Manages a set of active WebSocket connections.

    Usage:
        manager = ConnectionManager()

        # In your WebSocket endpoint:
        await manager.connect(websocket)
        try:
            while True:
                await websocket.receive_text()  # Keep alive
        except WebSocketDisconnect:
            manager.disconnect(websocket)

        # From anywhere (e.g., Matching Engine):
        await manager.broadcast({"event": "TRADE_EXECUTED", ...})
    """

    def __init__(self):
        # Using a set for O(1) add/remove. Lists would be O(n) for remove.
        self._connections: set[WebSocket] = set()

    async def connect(self, websocket: WebSocket):
        """Accept a new WebSocket connection and add it to the pool."""
        await websocket.accept()
        self._connections.add(websocket)
        print(f"🔌 WebSocket connected. Total clients: {len(self._connections)}")

    def disconnect(self, websocket: WebSocket):
        """Remove a disconnected client from the pool."""
        self._connections.discard(websocket)  # discard won't raise if missing
        print(f"🔌 WebSocket disconnected. Total clients: {len(self._connections)}")

    async def broadcast(self, data: dict[str, Any]):
        """
        Send a JSON message to ALL connected clients.

        If a client has silently disconnected (network drop, browser crash),
        we catch the error and remove them — other clients aren't affected.
        """
        if not self._connections:
            return

        message = json.dumps(data, default=str)  # default=str handles datetimes
        dead_connections: list[WebSocket] = []

        for connection in self._connections.copy():  # copy() to avoid mutation during iteration
            try:
                await connection.send_text(message)
            except Exception:
                # Client is dead — mark for removal
                dead_connections.append(connection)

        # Clean up dead connections
        for dead in dead_connections:
            self._connections.discard(dead)
            print(f"🔌 Removed dead WebSocket. Total clients: {len(self._connections)}")

    @property
    def client_count(self) -> int:
        """Number of currently connected clients."""
        return len(self._connections)


# ---------------------------------------------------------------------------
# Singleton instance — used by the WebSocket endpoint AND the Matching Engine
# ---------------------------------------------------------------------------
# By creating a single instance at module level, both the WebSocket route
# (which calls connect/disconnect) and the Matching Engine (which calls
# broadcast) share the same set of connections.
# ---------------------------------------------------------------------------

manager = ConnectionManager()
