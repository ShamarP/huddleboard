from typing import Literal

from pydantic import BaseModel, Field


Format = Literal[
    "redraft",
    "redraft-superflex",
    "dynasty",
    "dynasty-superflex",
]
TradeFormat = Literal["dynasty", "dynasty-superflex"]


class SourceInfo(BaseModel):
    name: str
    dataset: str
    as_of: str
    url: str


class Player(BaseModel):
    id: str
    name: str
    position: str
    team: str | None
    bye: int | None
    rank: float
    rank_sd: float | None
    best_rank: int | None
    worst_rank: int | None
    market_value: int | None
    age: float | None
    draft_year: int | None
    owned_percent: float | None


class PlayerPage(BaseModel):
    items: list[Player]
    total: int
    format: Format
    updated_at: str


class TradeRequest(BaseModel):
    format: TradeFormat = "dynasty-superflex"
    send: list[str] = Field(default_factory=list, max_length=8)
    receive: list[str] = Field(default_factory=list, max_length=8)


class TradeSide(BaseModel):
    players: list[Player]
    total: int


class TradeResult(BaseModel):
    send: TradeSide
    receive: TradeSide
    delta: int
    balance_percent: float
    verdict: str
    format: TradeFormat
    updated_at: str


class MetaResponse(BaseModel):
    season: int
    player_count: int
    formats: list[Format]
    sources: list[SourceInfo]
