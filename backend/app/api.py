import asyncio
import os
from contextlib import asynccontextmanager, suppress
from typing import Literal

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.data import DataUnavailableError, UnknownPlayerError, player_data
from app.league import router as league_router
from app.models import (
    DataStatusResponse,
    DefenseHistoryResponse,
    DefenseSummaryPage,
    DynastyFormat,
    Format,
    HistoricalPlayerPage,
    MetaResponse,
    PlayerHistoryResponse,
    PlayerPage,
    TradePicksResponse,
    TradeRequest,
    TradeResult,
)
from app.scoring import router as scoring_router
from app.stats import HistoricalPlayerNotFoundError, historical_stats
from app.warehouse import (
    CURRENT_SEASON,
    HISTORY_END_SEASON,
    HISTORY_START_SEASON,
    WarehouseUnavailableError,
    warehouse,
)


REFRESH_INTERVAL_SECONDS = 30 * 60
REFRESH_DISABLED = os.getenv("HUDDLEBOARD_DISABLE_REFRESH") == "1"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Keep every dataset fresh in the background; requests never sync."""
    if REFRESH_DISABLED:
        yield
        return

    stop = asyncio.Event()

    async def refresh_loop() -> None:
        while not stop.is_set():
            await asyncio.to_thread(warehouse.refresh_all)
            with suppress(TimeoutError):
                await asyncio.wait_for(stop.wait(), timeout=REFRESH_INTERVAL_SECONDS)

    task = asyncio.create_task(refresh_loop())
    yield
    stop.set()
    task.cancel()
    with suppress(asyncio.CancelledError):
        await task


app = FastAPI(
    title="Huddleboard API",
    version="0.3.0",
    description="Fantasy football rankings, trades, and decade-long weekly stats.",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)
app.include_router(league_router)
app.include_router(scoring_router)


@app.exception_handler(WarehouseUnavailableError)
@app.exception_handler(DataUnavailableError)
async def source_unavailable_handler(
    _request: Request, exc: WarehouseUnavailableError | DataUnavailableError
) -> JSONResponse:
    return JSONResponse(status_code=503, content={"detail": str(exc)})




@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ready"}


@app.get("/api/meta", response_model=MetaResponse)
def meta() -> MetaResponse:
    return player_data.meta()


@app.get("/api/players", response_model=PlayerPage)
def players(
    format_name: Format = Query(default="redraft", alias="format"),
    position: str = Query(default="ALL", min_length=1, max_length=4),
    search: str = Query(default="", max_length=80),
    sort: Literal["rank", "value", "uncertainty", "adp"] = "rank",
    limit: int = Query(default=100, ge=1, le=500),
) -> PlayerPage:
    return player_data.players(format_name, position, search, sort, limit)


@app.get("/api/data/status", response_model=DataStatusResponse)
def data_status() -> DataStatusResponse:
    return historical_stats.data_status()


@app.get("/api/stats/players", response_model=HistoricalPlayerPage)
def historical_players(
    search: str = Query(default="", max_length=80),
    position: Literal["ALL", "QB", "RB", "FB", "WR", "TE", "K"] = "ALL",
    limit: int = Query(default=50, ge=1, le=200),
) -> HistoricalPlayerPage:
    return historical_stats.search_players(search, position, limit)


@app.get("/api/stats/players/{player_id}", response_model=PlayerHistoryResponse)
def player_history(
    player_id: str,
    season: int | None = Query(
        default=None, ge=HISTORY_START_SEASON, le=CURRENT_SEASON
    ),
    season_type: Literal["REG", "POST"] = "REG",
) -> PlayerHistoryResponse:
    try:
        return historical_stats.player_history(player_id, season, season_type)
    except HistoricalPlayerNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/stats/defenses", response_model=DefenseSummaryPage)
def defense_summaries(
    season: int = Query(
        default=HISTORY_END_SEASON,
        ge=HISTORY_START_SEASON,
        le=HISTORY_END_SEASON,
    ),
) -> DefenseSummaryPage:
    return historical_stats.defense_summaries(season)


@app.get(
    "/api/stats/defenses/{team}",
    response_model=DefenseHistoryResponse,
)
def defense_history(
    team: str,
    season: int | None = Query(
        default=None, ge=HISTORY_START_SEASON, le=HISTORY_END_SEASON
    ),
    season_type: Literal["REG", "POST"] = "REG",
) -> DefenseHistoryResponse:
    try:
        return historical_stats.defense_history(team.upper(), season, season_type)
    except HistoricalPlayerNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/trades/evaluate", response_model=TradeResult)
def evaluate_trade(request: TradeRequest) -> TradeResult:
    if not request.send or not request.receive:
        raise HTTPException(
            status_code=422,
            detail="Add at least one player to each side of the trade.",
        )
    overlap = set(request.send) & set(request.receive)
    if overlap:
        raise HTTPException(
            status_code=422,
            detail="An asset cannot appear on both sides of a trade.",
        )
    try:
        return player_data.trade(request.format, request.send, request.receive)
    except UnknownPlayerError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.get("/api/trades/picks", response_model=TradePicksResponse)
def trade_picks(
    format_name: DynastyFormat = Query(default="dynasty-superflex", alias="format"),
) -> TradePicksResponse:
    return player_data.trade_picks(format_name)
