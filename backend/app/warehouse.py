from __future__ import annotations

import json
import logging
import os
import re
import urllib.request
from datetime import UTC, datetime, timedelta
from pathlib import Path
from threading import RLock
from typing import Any

import duckdb
import nflreadpy as nfl
import polars as pl


logger = logging.getLogger("huddleboard.warehouse")


REPOSITORY_ROOT = Path(__file__).resolve().parents[2]
DATA_ROOT = Path(os.getenv("HUDDLEBOARD_DATA_DIR", REPOSITORY_ROOT / "data"))
DYNASTY_VALUES_URL = (
    "https://raw.githubusercontent.com/dynastyprocess/data/master/"
    # values.csv = values-players.csv plus draft-pick rows (pos == "PICK", no fp_id)
    "files/values.csv"
)
ADP_URL = (
    "https://fantasyfootballcalculator.com/api/v1/adp/ppr?teams=12&year={season}"
)
ADP_POSITION_MAP = {"DEF": "DST", "PK": "K"}


def current_nfl_season(now: datetime | None = None) -> int:
    """NFL league year: a season keeps its label through the following February."""
    moment = now or datetime.now(UTC)
    return moment.year if moment.month >= 3 else moment.year - 1


CURRENT_SEASON = current_nfl_season()
HISTORY_START_SEASON = CURRENT_SEASON - 10
HISTORY_END_SEASON = CURRENT_SEASON - 1
HISTORY_SEASONS = list(range(HISTORY_START_SEASON, HISTORY_END_SEASON + 1))
MARKET_CACHE_DURATION = timedelta(hours=6)
CURRENT_CACHE_DURATION = timedelta(hours=6)
HISTORICAL_DATASETS = (
    "weekly_player_stats",
    "weekly_team_stats",
    "schedules",
    "weekly_defense_stats",
)

TABLE_BY_DATASET = {
    "rankings": "rankings",
    "dynasty_values": "dynasty_values",
    "player_ids": "player_ids",
    "adp": "adp",
    "weekly_player_stats": "weekly_player_stats",
    "weekly_team_stats": "weekly_team_stats",
    "schedules": "schedules",
    "weekly_defense_stats": "weekly_defense_stats",
    "current_player_stats": "current_player_stats",
    "current_schedules": "current_schedules",
}


class WarehouseUnavailableError(RuntimeError):
    pass


class LocalDataWarehouse:
    def __init__(self, data_root: Path = DATA_ROOT) -> None:
        self.data_root = data_root
        self.database_path = data_root / "huddleboard.duckdb"
        self.raw_root = data_root / "raw"
        self._lock = RLock()

    def initialize(self) -> None:
        with self._lock:
            self.raw_root.mkdir(parents=True, exist_ok=True)
            with duckdb.connect(str(self.database_path)) as connection:
                connection.execute(
                    """
                    CREATE TABLE IF NOT EXISTS dataset_registry (
                        dataset VARCHAR PRIMARY KEY,
                        table_name VARCHAR NOT NULL,
                        row_count BIGINT NOT NULL,
                        min_season INTEGER,
                        max_season INTEGER,
                        source_as_of VARCHAR NOT NULL,
                        refreshed_at VARCHAR NOT NULL,
                        parquet_path VARCHAR NOT NULL
                    )
                    """
                )

    def load_market_data(self) -> tuple[pl.DataFrame, pl.DataFrame, pl.DataFrame]:
        self.initialize()
        datasets = ("rankings", "dynasty_values", "player_ids")
        if all(self._is_fresh(dataset, MARKET_CACHE_DURATION) for dataset in datasets):
            return tuple(self._read_snapshot(dataset) for dataset in datasets)  # type: ignore[return-value]

        with self._lock:
            if all(self._is_fresh(dataset, MARKET_CACHE_DURATION) for dataset in datasets):
                return tuple(self._read_snapshot(dataset) for dataset in datasets)  # type: ignore[return-value]
            try:
                rankings = nfl.load_ff_rankings()
                values = pl.read_csv(DYNASTY_VALUES_URL, null_values=["NA", ""])
                player_ids = nfl.load_ff_playerids()
            except Exception as exc:
                if all(self._has_dataset(dataset) for dataset in datasets):
                    return tuple(self._read_snapshot(dataset) for dataset in datasets)  # type: ignore[return-value]
                raise WarehouseUnavailableError(
                    "Market datasets could not be downloaded and no local snapshot exists."
                ) from exc

            rankings_date = rankings.select(pl.col("scrape_date").max()).item()
            values_date = values.select(pl.col("scrape_date").max()).item()
            ids_season = player_ids.select(pl.col("db_season").max()).item()
            self._persist("rankings", rankings, str(rankings_date))
            self._persist("dynasty_values", values, str(values_date))
            self._persist("player_ids", player_ids, str(ids_season))
            return rankings, values, player_ids

    def sync_history(self, force: bool = False) -> list[dict[str, Any]]:
        self.initialize()
        historical_datasets = HISTORICAL_DATASETS
        if not force and all(
            self._covers_history(dataset) for dataset in historical_datasets
        ):
            return self.status()

        with self._lock:
            if not force and all(
                self._covers_history(dataset) for dataset in historical_datasets
            ):
                return self.status()
            try:
                player_stats = nfl.load_player_stats(
                    HISTORY_SEASONS, summary_level="week"
                )
                team_stats = nfl.load_team_stats(
                    HISTORY_SEASONS, summary_level="week"
                )
                schedules = nfl.load_schedules(HISTORY_SEASONS)
            except Exception as exc:
                if all(self._covers_history(dataset) for dataset in historical_datasets):
                    return self.status()
                raise WarehouseUnavailableError(
                    "Historical nflverse stats could not be downloaded and the local decade is incomplete."
                ) from exc

            defense_stats = self._build_defense_stats(team_stats, schedules)
            history_label = f"{HISTORY_START_SEASON}-{HISTORY_END_SEASON}"
            self._persist(
                "weekly_player_stats",
                player_stats,
                history_label,
                HISTORY_START_SEASON,
                HISTORY_END_SEASON,
            )
            self._persist(
                "weekly_team_stats",
                team_stats,
                history_label,
                HISTORY_START_SEASON,
                HISTORY_END_SEASON,
            )
            self._persist(
                "schedules",
                schedules,
                history_label,
                HISTORY_START_SEASON,
                HISTORY_END_SEASON,
            )
            self._persist(
                "weekly_defense_stats",
                defense_stats,
                history_label,
                HISTORY_START_SEASON,
                HISTORY_END_SEASON,
            )
            return self.status()

    def load_adp(self) -> pl.DataFrame | None:
        """Composite ADP from FantasyFootballCalculator; None when unavailable."""
        self.initialize()
        if self._is_fresh("adp", MARKET_CACHE_DURATION):
            return self._read_snapshot("adp")
        with self._lock:
            if self._is_fresh("adp", MARKET_CACHE_DURATION):
                return self._read_snapshot("adp")
            try:
                request = urllib.request.Request(
                    ADP_URL.format(season=CURRENT_SEASON),
                    headers={"User-Agent": "huddleboard/0.2"},
                )
                with urllib.request.urlopen(request, timeout=30) as response:
                    payload = json.load(response)
                players = payload["players"]
            except Exception:
                if self._has_dataset("adp"):
                    return self._read_snapshot("adp")
                logger.warning("ADP feed unavailable and no local snapshot exists.")
                return None
            frame = pl.DataFrame(
                [
                    {
                        "name": player["name"],
                        "position": ADP_POSITION_MAP.get(
                            player["position"], player["position"]
                        ),
                        "team": player.get("team"),
                        "adp": float(player["adp"]),
                        "adp_stdev": float(player.get("stdev") or 0.0),
                        "times_drafted": int(player.get("times_drafted") or 0),
                    }
                    for player in players
                ]
            )
            as_of = str(
                payload.get("meta", {}).get("end_date")
                or datetime.now(UTC).date().isoformat()
            )
            self._persist("adp", frame, as_of)
            return frame

    def sync_current(self, force: bool = False) -> None:
        """Refresh in-progress season datasets; each degrades independently."""
        self.initialize()
        with self._lock:
            label = str(CURRENT_SEASON)
            if force or not self._is_fresh("current_schedules", CURRENT_CACHE_DURATION):
                try:
                    schedules = nfl.load_schedules([CURRENT_SEASON])
                    self._persist(
                        "current_schedules", schedules, label,
                        CURRENT_SEASON, CURRENT_SEASON,
                    )
                except Exception:
                    logger.warning("Current-season schedules could not be refreshed.")
            if force or not self._is_fresh(
                "current_player_stats", CURRENT_CACHE_DURATION
            ):
                try:
                    stats = nfl.load_player_stats(
                        [CURRENT_SEASON], summary_level="week"
                    )
                    if stats.height:
                        self._persist(
                            "current_player_stats", stats, label,
                            CURRENT_SEASON, CURRENT_SEASON,
                        )
                except Exception:
                    logger.info(
                        "Current-season player stats are not published yet."
                    )

    def ensure_history(self) -> None:
        """Cheap request-path guard: verify the decade is loaded, never download."""
        self.initialize()
        for dataset in HISTORICAL_DATASETS:
            if not self._covers_history(dataset):
                raise WarehouseUnavailableError(
                    "Historical stats are still syncing in the background; "
                    "try again shortly."
                )

    def has_dataset(self, dataset: str) -> bool:
        return self._has_dataset(dataset)

    def has_current_dataset(self, dataset: str) -> bool:
        """Whether a live dataset belongs exactly to the active NFL season."""
        row = self._registry_row(dataset)
        return bool(
            row
            and row["min_season"] == CURRENT_SEASON
            and row["max_season"] == CURRENT_SEASON
            and Path(row["parquet_path"]).exists()
        )

    def refresh_all(self) -> None:
        """Background-scheduler entrypoint; failures are logged, never raised."""
        for step in (
            self.load_market_data,
            self.load_adp,
            self.sync_history,
            self.sync_current,
        ):
            try:
                step()
            except Exception:
                logger.exception("Warehouse refresh step failed: %s", step.__name__)

    @staticmethod
    def _build_defense_stats(
        team_stats: pl.DataFrame, schedules: pl.DataFrame
    ) -> pl.DataFrame:
        opponent_offense = team_stats.select(
            "game_id",
            pl.col("team").alias("opponent_team"),
            pl.col("passing_yards").alias("passing_yards_allowed"),
            pl.col("rushing_yards").alias("rushing_yards_allowed"),
            pl.col("completions").alias("completions_allowed"),
            pl.col("attempts").alias("pass_attempts_allowed"),
            pl.col("passing_tds").alias("passing_tds_allowed"),
            pl.col("carries").alias("carries_allowed"),
            pl.col("rushing_tds").alias("rushing_tds_allowed"),
        )
        scores = schedules.select(
            "game_id",
            "home_team",
            "away_team",
            "home_score",
            "away_score",
        )
        return (
            team_stats.join(
                opponent_offense,
                on=["game_id", "opponent_team"],
                how="left",
            )
            .join(scores, on="game_id", how="left")
            .with_columns(
                pl.when(pl.col("team") == pl.col("home_team"))
                .then(pl.col("away_score"))
                .otherwise(pl.col("home_score"))
                .alias("opponent_score"),
                (
                    pl.col("passing_yards_allowed")
                    + pl.col("rushing_yards_allowed")
                ).alias("total_yards_allowed"),
                (
                    pl.col("def_interceptions")
                    + pl.col("fumble_recovery_opp")
                ).alias("takeaways"),
            )
            .select(
                "season",
                "week",
                "season_type",
                "game_id",
                "team",
                "opponent_team",
                "opponent_score",
                "passing_yards_allowed",
                "rushing_yards_allowed",
                "total_yards_allowed",
                "completions_allowed",
                "pass_attempts_allowed",
                "passing_tds_allowed",
                "carries_allowed",
                "rushing_tds_allowed",
                pl.col("def_sacks").alias("sacks"),
                pl.col("def_sack_yards").alias("sack_yards"),
                pl.col("def_qb_hits").alias("qb_hits"),
                pl.col("def_interceptions").alias("interceptions"),
                pl.col("def_interception_yards").alias("interception_yards"),
                pl.col("def_fumbles_forced").alias("forced_fumbles"),
                pl.col("fumble_recovery_opp").alias("fumble_recoveries"),
                "takeaways",
                pl.col("def_tds").alias("defensive_tds"),
                "special_teams_tds",
                pl.col("def_safeties").alias("safeties"),
                "punt_return_yards",
                "kickoff_return_yards",
            )
            .sort(["season", "week", "team"])
        )

    def query(self, sql: str, parameters: list[Any] | None = None) -> list[dict[str, Any]]:
        self.initialize()
        with self._lock, duckdb.connect(
            str(self.database_path), read_only=True
        ) as connection:
            cursor = connection.execute(sql, parameters or [])
            columns = [description[0] for description in cursor.description]
            return [dict(zip(columns, row, strict=True)) for row in cursor.fetchall()]

    def status(self) -> list[dict[str, Any]]:
        self.initialize()
        rows = self.query(
            """
            SELECT dataset, table_name, row_count, min_season, max_season,
                   source_as_of, refreshed_at, parquet_path
            FROM dataset_registry
            ORDER BY dataset
            """
        )
        rows = [
            row
            for row in rows
            if not row["dataset"].startswith("current_")
            or (
                row["min_season"] == CURRENT_SEASON
                and row["max_season"] == CURRENT_SEASON
            )
        ]
        for row in rows:
            path = Path(row["parquet_path"])
            try:
                row["parquet_path"] = str(path.relative_to(REPOSITORY_ROOT))
            except ValueError:
                row["parquet_path"] = str(path)
        return rows

    def _persist(
        self,
        dataset: str,
        frame: pl.DataFrame,
        source_as_of: str,
        min_season: int | None = None,
        max_season: int | None = None,
    ) -> None:
        table_name = TABLE_BY_DATASET[dataset]
        snapshot_dir = self.raw_root / dataset
        snapshot_dir.mkdir(parents=True, exist_ok=True)
        safe_as_of = re.sub(r"[^0-9A-Za-z_-]+", "-", source_as_of).strip("-")
        parquet_path = snapshot_dir / f"{dataset}_{safe_as_of}.parquet"
        frame.write_parquet(parquet_path, compression="zstd", statistics=True)
        refreshed_at = datetime.now(UTC).isoformat()

        with duckdb.connect(str(self.database_path)) as connection:
            connection.execute(
                f"CREATE OR REPLACE TABLE {table_name} AS SELECT * FROM read_parquet(?)",
                [str(parquet_path)],
            )
            connection.execute(
                """
                INSERT OR REPLACE INTO dataset_registry
                (dataset, table_name, row_count, min_season, max_season,
                 source_as_of, refreshed_at, parquet_path)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    dataset,
                    table_name,
                    frame.height,
                    min_season,
                    max_season,
                    source_as_of,
                    refreshed_at,
                    str(parquet_path),
                ],
            )

    def _registry_row(self, dataset: str) -> dict[str, Any] | None:
        rows = self.query(
            """
            SELECT dataset, min_season, max_season, source_as_of,
                   refreshed_at, parquet_path
            FROM dataset_registry WHERE dataset = ?
            """,
            [dataset],
        )
        return rows[0] if rows else None

    def dataset_as_of(self, dataset: str) -> str | None:
        row = self._registry_row(dataset)
        return row["source_as_of"] if row else None

    def dataset_version(self, dataset: str) -> str | None:
        """Refresh identity for invalidating process-local derived caches."""
        row = self._registry_row(dataset)
        return row["refreshed_at"] if row else None

    def _has_dataset(self, dataset: str) -> bool:
        row = self._registry_row(dataset)
        return bool(row and Path(row["parquet_path"]).exists())

    def _is_fresh(self, dataset: str, duration: timedelta) -> bool:
        row = self._registry_row(dataset)
        if not row or not Path(row["parquet_path"]).exists():
            return False
        refreshed_at = datetime.fromisoformat(row["refreshed_at"])
        return datetime.now(UTC) - refreshed_at < duration

    def _covers_history(self, dataset: str) -> bool:
        row = self._registry_row(dataset)
        return bool(
            row
            and row["min_season"] == HISTORY_START_SEASON
            and row["max_season"] == HISTORY_END_SEASON
            and Path(row["parquet_path"]).exists()
        )

    def _read_snapshot(self, dataset: str) -> pl.DataFrame:
        row = self._registry_row(dataset)
        if not row:
            raise WarehouseUnavailableError(f"No local snapshot exists for {dataset}.")
        return pl.read_parquet(row["parquet_path"])


warehouse = LocalDataWarehouse()
