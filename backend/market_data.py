"""
Yahoo Finance Market Data WebSocket Client
=============================================
Connects to Yahoo Finance's real-time WebSocket feed for live NSE stock prices.

Architecture:
  1. On startup → query Firestore for symbols with PENDING/ENTRY_HIT orders
  2. Connect to wss://streamer.finance.yahoo.com
  3. Subscribe to those symbols
  4. Receive base64-encoded protobuf messages
  5. Decode → extract symbol + price
  6. Pass to on_tick callback (Matching Engine, Step 8)
  7. Auto-reconnect on disconnect

Yahoo Finance Wire Protocol:
-----------------------------
Yahoo sends messages as base64-encoded Protocol Buffer binary data.
We decode them using a raw protobuf wire-format parser (no generated code).

Protobuf wire types:
  0 = Varint (integers)
  1 = 64-bit (double)
  2 = Length-delimited (strings, bytes)
  5 = 32-bit (float)

Key fields in Yahoo's PricingData message:
  Field 1  (string) = ticker symbol (e.g., "RELIANCE.NS")
  Field 2  (float)  = last traded price
  Field 3  (sint64) = timestamp (zigzag-encoded)
  Field 8  (float)  = change percent
  Field 9  (sint64) = day volume
  Field 10 (float)  = day high
  Field 11 (float)  = day low
  Field 12 (float)  = change
"""

import asyncio
import base64
import json
import struct
from typing import Any, Callable, Optional

import websockets
from google.cloud.firestore_v1 import FieldFilter

from config import db


# ═══════════════════════════════════════════════════════════════════════════
# PROTOBUF DECODER — Raw wire-format parser for Yahoo Finance messages
# ═══════════════════════════════════════════════════════════════════════════
# We decode protobuf manually instead of using generated code because:
#   1. No build step needed (no protoc compiler)
#   2. Great teaching opportunity about how protobuf works at the wire level
#   3. We only need ~6 fields out of 33, so a full schema is overkill
# ═══════════════════════════════════════════════════════════════════════════

# Fields that use sint64 (zigzag encoding) in Yahoo's schema.
# Zigzag maps: 0→0, -1→1, 1→2, -2→3, 2→4, ...
# Without zigzag decoding, values would be off by 2x for positive numbers.
_SINT64_FIELDS = {3, 9, 14, 19, 21, 22, 24, 26, 27, 28, 29}


def _decode_varint(data: bytes, pos: int) -> tuple[int, int]:
    """
    Decode a base-128 varint from data starting at pos.
    Returns (value, new_position).

    Protobuf uses variable-length encoding for integers:
    each byte's MSB indicates "more bytes follow".
    Lower 7 bits are the actual data, in little-endian order.
    """
    result = 0
    shift = 0
    while pos < len(data):
        byte = data[pos]
        result |= (byte & 0x7F) << shift
        pos += 1
        shift += 7
        if not (byte & 0x80):  # MSB is 0 → last byte
            break
    return result, pos


def _zigzag_decode(value: int) -> int:
    """
    Decode a zigzag-encoded signed integer.
    Protobuf's sint32/sint64 types use this to efficiently encode
    negative numbers (standard varint is terrible for negatives).
    """
    return (value >> 1) ^ -(value & 1)


def decode_yf_message(b64_message: str) -> dict:
    """
    Decode a base64-encoded Yahoo Finance protobuf message.

    Returns a dict with the extracted price data:
    {
        "symbol": "RELIANCE.NS",
        "price": 2847.50,
        "time": 1720000000,
        "change": 12.30,
        "changePercent": 0.43,
        "dayHigh": 2860.00,
        "dayLow": 2830.00,
        "dayVolume": 5432100,
    }
    """
    try:
        raw = base64.b64decode(b64_message)
    except Exception:
        return {"symbol": "", "price": 0.0}

    fields: dict[int, Any] = {}
    pos = 0

    while pos < len(raw):
        try:
            # Read field tag (contains field number + wire type)
            tag, pos = _decode_varint(raw, pos)
            field_number = tag >> 3
            wire_type = tag & 0x07

            if wire_type == 0:  # Varint
                value, pos = _decode_varint(raw, pos)
                if field_number in _SINT64_FIELDS:
                    value = _zigzag_decode(value)
                fields[field_number] = value

            elif wire_type == 1:  # 64-bit fixed (double)
                if pos + 8 > len(raw):
                    break
                value = struct.unpack("<d", raw[pos : pos + 8])[0]
                pos += 8
                fields[field_number] = value

            elif wire_type == 2:  # Length-delimited (string or bytes)
                length, pos = _decode_varint(raw, pos)
                if pos + length > len(raw):
                    break
                value = raw[pos : pos + length]
                pos += length
                try:
                    fields[field_number] = value.decode("utf-8")
                except UnicodeDecodeError:
                    fields[field_number] = value  # Keep as raw bytes

            elif wire_type == 5:  # 32-bit fixed (float)
                if pos + 4 > len(raw):
                    break
                value = struct.unpack("<f", raw[pos : pos + 4])[0]
                pos += 4
                fields[field_number] = value

            else:
                # Unknown wire type — stop parsing to avoid corruption
                break

        except (IndexError, struct.error):
            break

    return {
        "symbol": fields.get(1, ""),
        "price": round(fields.get(2, 0.0), 2),
        "time": fields.get(3, 0),
        "changePercent": round(fields.get(8, 0.0), 2),
        "dayVolume": fields.get(9, 0),
        "dayHigh": round(fields.get(10, 0.0), 2),
        "dayLow": round(fields.get(11, 0.0), 2),
        "change": round(fields.get(12, 0.0), 2),
    }


# ═══════════════════════════════════════════════════════════════════════════
# YAHOO FINANCE WEBSOCKET CLIENT
# ═══════════════════════════════════════════════════════════════════════════
# Maintains a persistent WebSocket connection to Yahoo's streaming service.
# Auto-reconnects on disconnect. Runs as a background asyncio task.
# ═══════════════════════════════════════════════════════════════════════════

class YahooFinanceClient:
    """
    Persistent WebSocket client for Yahoo Finance live price data.

    Usage:
        async def handle_tick(tick: dict):
            print(f"{tick['symbol']}: ₹{tick['price']}")

        client = YahooFinanceClient(on_tick=handle_tick)
        asyncio.create_task(client.start())  # Runs forever in background
    """

    WS_URL = "wss://streamer.finance.yahoo.com"
    RECONNECT_DELAY = 5  # seconds between reconnection attempts

    def __init__(self, on_tick: Callable):
        """
        Args:
            on_tick: Async callback called with each decoded price tick.
                     Signature: async def on_tick(tick: dict) -> None
        """
        self.on_tick = on_tick
        self._symbols: set[str] = set()
        self._ws: Optional[Any] = None
        self._running = False
        self._symbols_changed = asyncio.Event()

    async def start(self):
        """
        Start the WebSocket client with auto-reconnection.
        This method runs indefinitely — call it via asyncio.create_task().
        """
        self._running = True
        print("📊 Yahoo Finance client starting...")

        while self._running:
            try:
                await self._connect_and_listen()
            except websockets.exceptions.ConnectionClosed as e:
                print(f"📊 Yahoo WS connection closed: {e}")
            except Exception as e:
                print(f"⚠️  Yahoo WS error: {type(e).__name__}: {e}")

            if self._running:
                print(
                    f"🔄 Reconnecting to Yahoo Finance in "
                    f"{self.RECONNECT_DELAY}s..."
                )
                await asyncio.sleep(self.RECONNECT_DELAY)

        print("📊 Yahoo Finance client stopped.")

    async def stop(self):
        """Gracefully stop the client."""
        self._running = False
        if self._ws:
            await self._ws.close()

    def load_symbols_from_firestore(self):
        """Symbols from pending orders and open positions."""
        symbols = set()

        for doc in db.collection("orders").where(
            filter=FieldFilter("status", "==", "PENDING")
        ).stream():
            symbol = doc.to_dict().get("symbol", "")
            if symbol:
                symbols.add(symbol)

        for doc in db.collection("positions").where(
            filter=FieldFilter("status", "==", "OPEN")
        ).stream():
            symbol = doc.to_dict().get("symbol", "")
            if symbol:
                symbols.add(symbol)

        # Keep symbols requested by a live trade ticket/watchlist too. Replacing
        # the set here caused those subscriptions to disappear after reconnect.
        self._symbols.update(symbols)
        print(f"📊 Active symbols from Firestore: {symbols or '{none}'}")

    async def add_symbol(self, symbol: str):
        """
        Add a new symbol to the subscription.
        Called when a new order is placed via the REST API.
        """
        symbol = symbol.upper()
        if symbol not in self._symbols:
            self._symbols.add(symbol)
            self._symbols_changed.set()
            if self._ws:
                try:
                    await self._ws.send(json.dumps({"subscribe": [symbol]}))
                    print(f"📊 Live-subscribed to: {symbol}")
                except Exception as e:
                    print(f"⚠️  Failed to subscribe to {symbol}: {e}")

    async def _connect_and_listen(self):
        """
        Connect to Yahoo Finance WebSocket and process incoming ticks.
        This method runs until the connection drops or stop() is called.
        """
        # Refresh symbol list from Firestore before each connection
        self.load_symbols_from_firestore()

        if not self._symbols:
            print("📊 No active symbols to track. Checking again in 30s...")
            self._symbols_changed.clear()
            if self._symbols:
                return
            try:
                await asyncio.wait_for(self._symbols_changed.wait(), timeout=30)
            except asyncio.TimeoutError:
                pass
            return

        print(f"📊 Connecting to Yahoo Finance WS...")

        async with websockets.connect(
            self.WS_URL,
            additional_headers={"User-Agent": "Mozilla/5.0"},
        ) as ws:
            self._ws = ws

            # Subscribe to all active symbols
            subscribe_msg = json.dumps({"subscribe": list(self._symbols)})
            await ws.send(subscribe_msg)
            print(
                f"✅ Connected to Yahoo Finance. "
                f"Subscribed to {len(self._symbols)} symbols."
            )

            # Listen for price ticks
            async for message in ws:
                if not self._running:
                    break

                try:
                    tick = decode_yf_message(message)

                    # Only process valid ticks with a symbol and price
                    if tick["symbol"] and tick["price"] > 0:
                        await self.on_tick(tick)

                except Exception as e:
                    # Don't let one bad message kill the connection
                    print(f"⚠️  Tick decode error: {e}")

        self._ws = None


# ═══════════════════════════════════════════════════════════════════════════
# PLACEHOLDER TICK HANDLER — will be replaced by Matching Engine in Step 8
# ═══════════════════════════════════════════════════════════════════════════

async def _placeholder_on_tick(tick: dict):
    """Temporary handler that just logs ticks. Replaced in Step 8."""
    print(
        f"  📈 {tick['symbol']}: ₹{tick['price']} "
        f"({tick['change']:+.2f}, {tick['changePercent']:+.2f}%)"
    )


# Singleton client instance — shared across the app
yahoo_client = YahooFinanceClient(on_tick=_placeholder_on_tick)
