from typing import Any, Literal

from pydantic import BaseModel, Field


Format = Literal[
    "redraft",
    "redraft-superflex",
    "dynasty",
    "dynasty-superflex",
]
TradeFormat = Literal[
    "redraft",
    "redraft-superflex",
    "dynasty",
    "dynasty-superflex",
]
DynastyFormat = Literal["dynasty", "dynasty-superflex"]


class SourceInfo(BaseModel):
    name: str
    dataset: str
    as_of: str
    url: str


class Player(BaseModel):
    id: str
    gsis_id: str | None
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
    adp: float | None
    adp_delta: float | None


class PlayerPage(BaseModel):
    items: list[Player]
    total: int
    format: Format
    updated_at: str


class TradeRequest(BaseModel):
    format: TradeFormat = "dynasty-superflex"
    send: list[str] = Field(default_factory=list, max_length=8)
    receive: list[str] = Field(default_factory=list, max_length=8)


class TradeAsset(BaseModel):
    id: str
    name: str
    position: str  # player position, or "PICK" for draft picks
    team: str | None
    value: int


class TradeSide(BaseModel):
    assets: list[TradeAsset]
    total: int


class TradeResult(BaseModel):
    send: TradeSide
    receive: TradeSide
    delta: int
    balance_percent: float
    verdict: str
    basis: Literal["market", "rank-proxy"]
    format: TradeFormat
    updated_at: str


class TradePick(BaseModel):
    id: str
    name: str
    value: int


class TradePicksResponse(BaseModel):
    items: list[TradePick]


class MetaResponse(BaseModel):
    season: int
    player_count: int
    formats: list[Format]
    sources: list[SourceInfo]


class HistoricalPlayer(BaseModel):
    player_id: str
    name: str
    position: str
    team: str | None
    headshot_url: str | None
    first_season: int
    last_season: int
    games: int
    passing_yards: int
    rushing_yards: int
    receiving_yards: int
    total_touchdowns: int
    field_goals_made: int


class HistoricalPlayerPage(BaseModel):
    items: list[HistoricalPlayer]
    total: int
    start_season: int
    end_season: int


class WeeklyPlayerStats(BaseModel):
    season: int
    week: int
    season_type: str
    game_id: str
    team: str | None
    opponent_team: str | None
    stats: dict[str, Any]


class PlayerHistoryResponse(BaseModel):
    player_id: str
    name: str
    position: str
    headshot_url: str | None
    seasons: list[int]
    fields: list[str]
    totals: dict[str, float]
    weeks: list[WeeklyPlayerStats]


class DefenseSummary(BaseModel):
    team: str
    season: int
    games: int
    sacks: float
    takeaways: int
    touchdowns: int
    average_points_allowed: float
    average_yards_allowed: float


class DefenseSummaryPage(BaseModel):
    items: list[DefenseSummary]
    season: int


class WeeklyDefenseStats(BaseModel):
    season: int
    week: int
    season_type: str
    game_id: str
    team: str
    opponent_team: str
    opponent_score: int
    passing_yards_allowed: float
    rushing_yards_allowed: float
    total_yards_allowed: float
    sacks: float
    interceptions: int
    forced_fumbles: int
    fumble_recoveries: int
    takeaways: int
    defensive_tds: int
    special_teams_tds: int
    safeties: int


class DefenseHistoryResponse(BaseModel):
    team: str
    seasons: list[int]
    totals: dict[str, float]
    weeks: list[WeeklyDefenseStats]


class DatasetStatus(BaseModel):
    dataset: str
    table_name: str
    row_count: int
    min_season: int | None
    max_season: int | None
    source_as_of: str
    refreshed_at: str
    parquet_path: str


class DataStatusResponse(BaseModel):
    database_path: str
    database_size_bytes: int
    history_start_season: int
    history_end_season: int
    datasets: list[DatasetStatus]
