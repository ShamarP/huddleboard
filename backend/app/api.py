from typing import Literal

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.data import DataUnavailableError, UnknownPlayerError, player_data
from app.models import Format, MetaResponse, PlayerPage, TradeRequest, TradeResult


app = FastAPI(
    title="Huddleboard API",
    version="0.1.0",
    description="Fantasy football draft and trade intelligence from open datasets.",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


@app.exception_handler(DataUnavailableError)
async def data_unavailable_handler(
    _request: Request, exc: DataUnavailableError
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
    sort: Literal["rank", "value", "uncertainty"] = "rank",
    limit: int = Query(default=100, ge=1, le=500),
) -> PlayerPage:
    return player_data.players(format_name, position, search, sort, limit)


@app.post("/api/trades/evaluate", response_model=TradeResult)
def evaluate_trade(request: TradeRequest) -> TradeResult:
    if not request.send or not request.receive:
        raise HTTPException(
            status_code=422,
            detail="Add at least one player to each side of the trade.",
        )
    try:
        return player_data.trade(request.format, request.send, request.receive)
    except UnknownPlayerError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
