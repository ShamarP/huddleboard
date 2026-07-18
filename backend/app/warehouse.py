from __future__ import annotations

import os
import re
from datetime import UTC, datetime, timedelta
from pathlib import Path
from threading import RLock
from typing import Any

import duckdb
import nflreadpy as nfl
import polars as pl


REPOSITORY_ROOT = Path(__file__).resolve().parents[2]
DATA_ROOT = Path(os.getenv("HUDDLEBOARD_DATA_DIR", REPOSITORY_ROOT / "data"))
DYNASTY_VALUES_URL = (
    "https://raw.githubusercontent.com/dynastyprocess/data/master/"
    "files/values-players.csv"
)
CURRENT_SEASON = datetime.now(UTC).year
HISTORY_START_SEASON = CURRENT_SEASON - 10
HISTORY_END_SEASON = CURRENT_SEASON - 1
HISTORY_SEASONS = list(range(HISTORY_START_SEASON, HISTORY_END_SEASON + 1))
MARKET_CACHE_DURATION = timedelta(hours=6)

TABLE_BY_DATASET = {
    "rankings": "rankings",
    "dynasty_values": "dynasty_values",
    "player_ids": "player_ids",
    "weekly_player_stats": "weekly_player_stats",
    "weekly_team_stats": "weekly_team_stats",
    "schedules": "schedules",
    "weekly_defense_stats": "weekly_defense_stats",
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
        historical_datasets = (
            "weekly_player_stats",
            "weekly_team_stats",
            "schedules",
            "weekly_defense_stats",
        )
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
            SELECT dataset, min_season, max_season, refreshed_at, parquet_path
            FROM dataset_registry WHERE dataset = ?
            """,
            [dataset],
        )
        return rows[0] if rows else None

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
