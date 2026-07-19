from __future__ import annotations

from threading import RLock
from time import monotonic

import polars as pl

from app.models import (
    DynastyFormat,
    Format,
    MetaResponse,
    Player,
    PlayerPage,
    SourceInfo,
    TradeAsset,
    TradeFormat,
    TradePick,
    TradePicksResponse,
    TradeResult,
    TradeSide,
)
from app.warehouse import CURRENT_SEASON, warehouse


CACHE_TTL_SECONDS = 6 * 60 * 60
FORMAT_PAGES: dict[Format, tuple[str, str | None]] = {
    "redraft": ("redraft-overall", None),
    "redraft-superflex": ("redraft-op", None),
    "dynasty": ("dynasty-overall", "value_1qb"),
    "dynasty-superflex": ("dynasty-op", "value_2qb"),
}
PICKS_SCHEMA: dict[str, pl.DataType] = {
    "id": pl.Utf8,
    "name": pl.Utf8,
    "value_1qb": pl.Int64,
    "value_2qb": pl.Int64,
}


def _name_key(column: str) -> pl.Expr:
    """Case/punctuation/suffix-insensitive join key for cross-source names."""
    return (
        pl.col(column)
        .str.to_lowercase()
        .str.replace_all(r"[^a-z ]", "")
        .str.replace_all(r"\s+(jr|sr|ii|iii|iv|v)$", "")
        .str.strip_chars()
    )


class DataUnavailableError(RuntimeError):
    pass


class UnknownPlayerError(ValueError):
    pass


class PlayerDataStore:
    def __init__(self) -> None:
        self._lock = RLock()
        self._loaded_at = 0.0
        self._boards: dict[Format, pl.DataFrame] = {}
        self._picks = pl.DataFrame(schema=PICKS_SCHEMA)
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
        rankings, values, player_ids = warehouse.load_market_data()

        value_columns = (
            values.drop_nulls("fp_id")  # draft-pick rows carry no fp_id
            .select(
                pl.col("fp_id").cast(pl.Utf8),
                pl.col("age").cast(pl.Float64),
                pl.col("draft_year").cast(pl.Int64),
                pl.col("value_1qb").cast(pl.Int64),
                pl.col("value_2qb").cast(pl.Int64),
            )
            .unique("fp_id", keep="first")
        )
        picks = (
            values.filter(pl.col("pos") == "PICK")
            .select(
                pl.concat_str(
                    pl.lit("pick:"),
                    pl.col("player")
                    .str.to_lowercase()
                    .str.replace_all(r"[^a-z0-9]+", "-")
                    .str.strip_chars("-"),
                ).alias("id"),
                pl.col("player").alias("name"),
                pl.col("value_1qb").cast(pl.Int64),
                pl.col("value_2qb").cast(pl.Int64),
            )
            .unique("id", keep="first")
            .sort("value_1qb", descending=True)
        )
        id_bridge = (
            player_ids.select(
                pl.col("fantasypros_id").cast(pl.Utf8).alias("fp_id"),
                pl.col("gsis_id").cast(pl.Utf8),
            )
            .drop_nulls("fp_id")
            .unique("fp_id", keep="first")
        )
        adp = warehouse.load_adp()
        adp_columns = (
            adp.select(
                pl.when(pl.col("position") == "DST")
                .then(pl.col("team").str.to_uppercase())
                .otherwise(_name_key("name"))
                .alias("adp_key"),
                pl.col("position").alias("adp_pos"),
                pl.col("adp").cast(pl.Float64),
            ).unique(["adp_key", "adp_pos"], keep="first")
            if adp is not None and adp.height
            else None
        )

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
                .join(id_bridge, on="fp_id", how="left")
                .select(
                    pl.concat_str(pl.lit("fp:"), pl.col("fp_id")).alias("id"),
                    pl.col("gsis_id"),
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
            if adp_columns is not None and format_name == "redraft":
                board = (
                    board.with_columns(
                        pl.when(pl.col("position") == "DST")
                        .then(pl.col("team").str.to_uppercase())
                        .otherwise(_name_key("name"))
                        .alias("adp_key")
                    )
                    .join(
                        adp_columns,
                        left_on=["adp_key", "position"],
                        right_on=["adp_key", "adp_pos"],
                        how="left",
                    )
                    .with_columns(
                        (pl.col("adp") - pl.col("rank")).round(1).alias("adp_delta")
                    )
                    .drop("adp_key")
                )
            else:
                board = board.with_columns(
                    pl.lit(None, dtype=pl.Float64).alias("adp"),
                    pl.lit(None, dtype=pl.Float64).alias("adp_delta"),
                )
            boards[format_name] = board

        rankings_date = rankings.select(pl.col("scrape_date").max()).item()
        values_date = values.select(pl.col("scrape_date").max()).item()
        self._boards = boards
        self._picks = picks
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
        if adp_columns is not None:
            self._sources.append(
                SourceInfo(
                    name="FFC ADP",
                    dataset="Composite redraft ADP (12-team PPR)",
                    as_of=warehouse.dataset_as_of("adp") or str(rankings_date),
                    url="https://fantasyfootballcalculator.com",
                )
            )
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
        elif sort == "adp":
            board = board.sort("adp_delta", descending=True, nulls_last=True)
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
        pick_column = FORMAT_PAGES[format_name][1]
        is_dynasty = pick_column is not None
        if is_dynasty:
            board = self._boards[format_name].filter(pl.col("market_value").is_not_null())
            picks = self._picks.select("id", "name", pl.col(pick_column).alias("value"))
        else:
            # Redraft has no open trade market, so we approximate a rest-of-season
            # value from consensus rank with an exponential decay curve:
            #     value = round(10500 * exp(-rank / 26))
            # Monotonically decreasing in rank; the top pick lands near 10,100
            # points and rank 60 near 1,050, mirroring the dynasty value scale.
            board = (
                self._boards[format_name]
                .with_columns(
                    (pl.lit(10500.0) * (-pl.col("rank") / 26).exp())
                    .round(0)
                    .cast(pl.Int64)
                    .alias("market_value")
                )
                .drop_nulls("market_value")
            )
            picks = None

        def side(ids: list[str]) -> TradeSide:
            unique_ids = list(dict.fromkeys(ids))
            pick_ids = [asset for asset in unique_ids if asset.startswith("pick:")]
            if pick_ids and not is_dynasty:
                raise UnknownPlayerError("Picks are not tradable in redraft")
            player_ids = [asset for asset in unique_ids if not asset.startswith("pick:")]
            selected = board.filter(pl.col("id").is_in(player_ids))
            selected_picks = (
                picks.filter(pl.col("id").is_in(pick_ids))
                if picks is not None and pick_ids
                else None
            )
            found = set(selected.get_column("id").to_list())
            if selected_picks is not None:
                found |= set(selected_picks.get_column("id").to_list())
            missing = set(unique_ids) - found
            if missing:
                raise UnknownPlayerError(
                    f"No market value is available for: {', '.join(sorted(missing))}"
                )
            assets = [
                TradeAsset(
                    id=row["id"],
                    name=row["name"],
                    position=row["position"],
                    team=row["team"],
                    value=row["market_value"],
                )
                for row in selected.sort("market_value", descending=True).to_dicts()
            ]
            total = int(selected.get_column("market_value").sum() or 0)
            if selected_picks is not None:
                assets += [
                    TradeAsset(
                        id=row["id"],
                        name=row["name"],
                        position="PICK",
                        team=None,
                        value=row["value"],
                    )
                    for row in selected_picks.sort("value", descending=True).to_dicts()
                ]
                total += int(selected_picks.get_column("value").sum() or 0)
            return TradeSide(assets=assets, total=total)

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
        unit = "market points" if is_dynasty else "rank-based proxy points"
        if abs(delta) <= fair_band:
            verdict = f"Even trade — inside the ±{fair_band:,} point band"
            if not is_dynasty:
                verdict += " (rank-based proxy)"
        elif delta > 0:
            verdict = f"Receive side leads by {delta:,} {unit}"
        else:
            verdict = f"Send side leads by {abs(delta):,} {unit}"

        return TradeResult(
            send=send,
            receive=receive,
            delta=delta,
            balance_percent=balance,
            verdict=verdict,
            basis="market" if is_dynasty else "rank-proxy",
            format=format_name,
            updated_at=self._source_date(
                "DynastyProcess" if is_dynasty else "FantasyPros ECR"
            ),
        )

    def trade_picks(self, format_name: DynastyFormat) -> TradePicksResponse:
        self._ensure_loaded()
        value_column = FORMAT_PAGES[format_name][1] or "value_1qb"
        frame = self._picks.select(
            "id", "name", pl.col(value_column).alias("value")
        ).sort("value", descending=True)
        return TradePicksResponse(
            items=[TradePick.model_validate(row) for row in frame.to_dicts()]
        )

    def meta(self) -> MetaResponse:
        self._ensure_loaded()
        return MetaResponse(
            season=CURRENT_SEASON,
            player_count=self._player_count,
            formats=list(FORMAT_PAGES),
            sources=self._sources,
        )

    def _source_date(self, source_name: str) -> str:
        return next(source.as_of for source in self._sources if source.name == source_name)


player_data = PlayerDataStore()
