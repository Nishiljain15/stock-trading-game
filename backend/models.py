"""
Pydantic models for spot + short trading.
"""

from enum import Enum
from typing import Optional
from pydantic import BaseModel, Field, model_validator
from datetime import datetime


class PositionType(str, Enum):
    LONG = "LONG"
    SHORT = "SHORT"


class OrderAction(str, Enum):
    OPEN = "OPEN"
    CLOSE = "CLOSE"


class OrderStatus(str, Enum):
    PENDING = "PENDING"
    EXECUTED = "EXECUTED"
    CANCELED = "CANCELED"


class PositionStatus(str, Enum):
    OPEN = "OPEN"
    CLOSED = "CLOSED"


# ── Requests ──────────────────────────────────────────────────────────────


class PlaceOrderRequest(BaseModel):
    """Open a LONG or SHORT with a limit entry + compulsory SL/TP."""

    symbol: str = Field(..., min_length=1, max_length=30)
    positionType: PositionType
    quantity: int = Field(..., gt=0, le=10000)
    entryPrice: float = Field(..., gt=0, description="Limit price — fills when market reaches it")
    targetPrice: float = Field(..., gt=0)
    stopLoss: float = Field(..., gt=0)

    @model_validator(mode="after")
    def validate_levels(self):
        if self.positionType == PositionType.LONG:
            if self.targetPrice <= self.entryPrice:
                raise ValueError("LONG: target must be above entry")
            if self.stopLoss >= self.entryPrice:
                raise ValueError("LONG: stop-loss must be below entry")
        else:
            if self.targetPrice >= self.entryPrice:
                raise ValueError("SHORT: target must be below entry")
            if self.stopLoss <= self.entryPrice:
                raise ValueError("SHORT: stop-loss must be above entry")
        return self


class ClosePositionRequest(BaseModel):
    """Market exit — full or partial."""

    quantity: Optional[int] = Field(
        None, gt=0, description="Omit or null to close the full position"
    )


class WatchlistRequest(BaseModel):
    symbol: str = Field(..., min_length=1, max_length=30)


# ── Responses ─────────────────────────────────────────────────────────────


class OrderResponse(BaseModel):
    id: str
    userId: str
    userName: str
    symbol: str
    action: OrderAction
    positionType: PositionType
    quantity: int
    limitPrice: float
    targetPrice: Optional[float] = None
    stopLoss: Optional[float] = None
    status: OrderStatus
    positionId: Optional[str] = None
    filledPrice: Optional[float] = None
    createdAt: Optional[datetime] = None
    executedAt: Optional[datetime] = None
    canceledAt: Optional[datetime] = None


class PositionResponse(BaseModel):
    id: str
    userId: str
    userName: str
    symbol: str
    positionType: PositionType
    quantity: int
    entryPrice: float
    currentPrice: Optional[float] = None
    pnl: Optional[float] = None
    pnlPercent: Optional[float] = None
    marketValue: Optional[float] = None
    targetPrice: float
    stopLoss: float
    status: PositionStatus
    openedAt: Optional[datetime] = None
    closedAt: Optional[datetime] = None
    realizedPnl: Optional[float] = None


class PortfolioSummary(BaseModel):
    uid: str
    name: str
    cashBalance: float
    netWorth: float
    openPnl: float
    longExposure: float
    shortExposure: float
    positions: list[PositionResponse]
    pendingOrders: list[OrderResponse]


class BalanceResponse(BaseModel):
    uid: str
    name: str
    balance: float
    watchlist: list[str] = []


class TradeLogEntry(BaseModel):
    id: str
    orderId: Optional[str] = None
    positionId: Optional[str] = None
    userId: str
    userName: str
    symbol: str
    positionType: Optional[str] = None
    event: str
    quantity: Optional[int] = None
    price: float
    pnl: Optional[float] = None
    timestamp: Optional[datetime] = None


class LeaderboardEntry(BaseModel):
    uid: str
    name: str
    netWorth: float
    cashBalance: float
    openPnl: float
    rank: int
    positions: list[PositionResponse] = []


class ChartBar(BaseModel):
    time: str
    open: float
    high: float
    low: float
    close: float
    volume: Optional[float] = None


class ChartResponse(BaseModel):
    symbol: str
    interval: str
    bars: list[ChartBar]
