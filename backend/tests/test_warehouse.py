from datetime import UTC, datetime
from pathlib import Path

import polars as pl

from app.warehouse import CURRENT_SEASON, LocalDataWarehouse, current_nfl_season


def test_season_holds_through_february() -> None:
    assert current_nfl_season(datetime(2027, 1, 15, tzinfo=UTC)) == 2026
    assert current_nfl_season(datetime(2027, 2, 28, tzinfo=UTC)) == 2026


def test_season_rolls_over_in_march() -> None:
    assert current_nfl_season(datetime(2026, 3, 1, tzinfo=UTC)) == 2026
    assert current_nfl_season(datetime(2026, 7, 18, tzinfo=UTC)) == 2026
    assert current_nfl_season(datetime(2026, 12, 31, tzinfo=UTC)) == 2026


def test_current_dataset_requires_exact_active_season(tmp_path: Path) -> None:
    store = LocalDataWarehouse(tmp_path)
    store.initialize()
    frame = pl.DataFrame({"season": [CURRENT_SEASON - 1]})
    store._persist(
        "current_player_stats",
        frame,
        str(CURRENT_SEASON - 1),
        CURRENT_SEASON - 1,
        CURRENT_SEASON - 1,
    )

    assert not store.has_current_dataset("current_player_stats")
    assert store.status() == []

    store._persist(
        "current_player_stats",
        pl.DataFrame({"season": [CURRENT_SEASON]}),
        str(CURRENT_SEASON),
        CURRENT_SEASON,
        CURRENT_SEASON,
    )

    assert store.has_current_dataset("current_player_stats")
    assert [row["dataset"] for row in store.status()] == ["current_player_stats"]
