from __future__ import annotations

from datetime import UTC, datetime
from threading import RLock
from time import monotonic

import nflreadpy as nfl
import polars as pl

from app.models import (
    Format,
    MetaResponse,
    Player,
    PlayerPage,
    SourceInfo,
    TradeFormat,
    TradeResult,
    TradeSide,
)


DYNASTY_VALUES_URL = (
    "https://raw.githubusercontent.com/dynastyprocess/data/master/"
    "files/values-players.csv"
)
CACHE_TTL_SECONDS = 6 * 60 * 60
FORMAT_PAGES: dict[Format, tuple[str, str | None]] = {
    "redraft": ("redraft-overall", None),
    "redraft-superflex": ("redraft-op", None),
    "dynasty": ("dynasty-overall", "value_1qb"),
    "dynasty-superflex": ("dynasty-op", "value_2qb"),
}


class DataUnavailableError(RuntimeError):
    pass


class UnknownPlayerError(ValueError):
    pass


class PlayerDataStore:
    def __init__(self) -> None:
        self._lock = RLock()
        self._loaded_at = 0.0
        self._boards: dict[Format, pl.DataFrame] = {}
        self._sources: list[SourceInfo] = []
        self._player_count = 0

    def _is_fresh(self) -> bool:
        return bool(self._boards) and monotonic() - self._loaded_at < CACHE_TTL_SECONDS

    def _ensure_loaded(self) -> None:
        if self._is_fresh():
            return

        with self._lock:
            if self._is_fresh():
                return
            try:
                self._load()
            except Exception as exc:  # third-party downloads expose several exception types
                raise DataUnavailableError(
                    "The nflverse datasets could not be loaded. Try again after the source recovers."
                ) from exc

    def _load(self) -> None:
        rankings = nfl.load_ff_rankings()
        values = pl.read_csv(DYNASTY_VALUES_URL, null_values=["NA", ""])

        value_columns = values.select(
            pl.col("fp_id").cast(pl.Utf8),
            pl.col("age").cast(pl.Float64),
            pl.col("draft_year").cast(pl.Int64),
            pl.col("value_1qb").cast(pl.Int64),
            pl.col("value_2qb").cast(pl.Int64),
        ).unique("fp_id", keep="first")

        boards: dict[Format, pl.DataFrame] = {}
        for format_name, (page_type, market_column) in FORMAT_PAGES.items():
            market_value = (
                pl.col(market_column).alias("market_value")
                if market_column
                else pl.lit(None, dtype=pl.Int64).alias("market_value")
            )
            board = (
                rankings.filter(pl.col("page_type") == page_type)
                .with_columns(pl.col("id").cast(pl.Utf8).alias("fp_id"))
                .join(value_columns, on="fp_id", how="left")
                .select(
                    pl.concat_str(pl.lit("fp:"), pl.col("fp_id")).alias("id"),
                    pl.col("player").alias("name"),
                    pl.col("pos").alias("position"),
                    pl.coalesce("team", "tm").alias("team"),
                    pl.col("bye").cast(pl.Int64),
                    pl.col("ecr").alias("rank"),
                    pl.col("sd").alias("rank_sd"),
                    pl.col("best").cast(pl.Int64).alias("best_rank"),
                    pl.col("worst").cast(pl.Int64).alias("worst_rank"),
                    market_value,
                    pl.col("age"),
                    pl.col("draft_year"),
                    pl.col("player_owned_avg").alias("owned_percent"),
                )
                .sort("rank")
            )
            boards[format_name] = board

        rankings_date = rankings.select(pl.col("scrape_date").max()).item()
        values_date = values.select(pl.col("scrape_date").max()).item()
        self._boards = boards
        self._sources = [
            SourceInfo(
                name="FantasyPros ECR",
                dataset="Consensus rankings via DynastyProcess",
                as_of=rankings_date,
                url="https://github.com/dynastyprocess/data",
            ),
            SourceInfo(
                name="DynastyProcess",
                dataset="Open dynasty market values",
                as_of=values_date,
                url="https://github.com/dynastyprocess/data",
            ),
        ]
        self._player_count = rankings.select(pl.col("id").n_unique()).item()
        self._loaded_at = monotonic()

    @staticmethod
    def _to_players(frame: pl.DataFrame) -> list[Player]:
        return [Player.model_validate(row) for row in frame.to_dicts()]

    def players(
        self,
        format_name: Format,
        position: str = "ALL",
        search: str = "",
        sort: str = "rank",
        limit: int = 100,
    ) -> PlayerPage:
        self._ensure_loaded()
        board = self._boards[format_name]

        if position != "ALL":
            board = board.filter(pl.col("position") == position.upper())
        if search.strip():
            needle = search.strip().lower()
            board = board.filter(
                pl.col("name").str.to_lowercase().str.contains(needle, literal=True)
            )

        if sort == "value":
            board = board.sort("market_value", descending=True, nulls_last=True)
        elif sort == "uncertainty":
            board = board.with_columns(
                (pl.col("worst_rank") - pl.col("best_rank")).alias("spread")
            ).sort("spread", descending=True, nulls_last=True)
        else:
            board = board.sort("rank")

        total = board.height
        return PlayerPage(
            items=self._to_players(board.head(limit)),
            total=total,
            format=format_name,
            updated_at=self._source_date("FantasyPros ECR"),
        )

    def trade(
        self,
        format_name: TradeFormat,
        send_ids: list[str],
        receive_ids: list[str],
    ) -> TradeResult:
        self._ensure_loaded()
        board = self._boards[format_name].filter(pl.col("market_value").is_not_null())

        def side(ids: list[str]) -> TradeSide:
            unique_ids = list(dict.fromkeys(ids))
            selected = board.filter(pl.col("id").is_in(unique_ids))
            found = set(selected.get_column("id").to_list())
            missing = set(unique_ids) - found
            if missing:
                raise UnknownPlayerError(
                    f"No market value is available for: {', '.join(sorted(missing))}"
                )
            return TradeSide(
                players=self._to_players(selected.sort("market_value", descending=True)),
                total=int(selected.get_column("market_value").sum()),
            )

        send = side(send_ids)
        receive = side(receive_ids)
        delta = receive.total - send.total
        high_total = max(send.total, receive.total)
        balance = (
            round(min(send.total, receive.total) / high_total * 100, 1)
            if high_total
            else 100.0
        )
        fair_band = max(250, round(high_total * 0.05))
        if abs(delta) <= fair_band:
            verdict = "Inside the 5% market band"
        elif delta > 0:
            verdict = f"Receive side leads by {delta:,} market points"
        else:
            verdict = f"Send side leads by {abs(delta):,} market points"

        return TradeResult(
            send=send,
            receive=receive,
            delta=delta,
            balance_percent=balance,
            verdict=verdict,
            format=format_name,
            updated_at=self._source_date("DynastyProcess"),
        )

    def meta(self) -> MetaResponse:
        self._ensure_loaded()
        return MetaResponse(
            season=datetime.now(UTC).year,
            player_count=self._player_count,
            formats=list(FORMAT_PAGES),
            sources=self._sources,
        )

    def _source_date(self, source_name: str) -> str:
        return next(source.as_of for source in self._sources if source.name == source_name)


player_data = PlayerDataStore()
