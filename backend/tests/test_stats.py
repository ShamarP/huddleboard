from pathlib import Path

import polars as pl
import pytest
from fastapi.testclient import TestClient

from app import stats as stats_module
from app.api import app
from app.warehouse import (
    HISTORY_END_SEASON,
    HISTORY_START_SEASON,
    LocalDataWarehouse,
)


@pytest.fixture
def stats_client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    warehouse = LocalDataWarehouse(tmp_path / "data")
    warehouse.initialize()
    season = HISTORY_END_SEASON
    player_rows = [
        {
            "player_id": "00-TESTQB",
            "player_name": "Test Quarterback",
            "player_display_name": "Test Quarterback",
            "position": "QB",
            "position_group": "QB",
            "headshot_url": "https://example.com/test-quarterback.png",
            "season": season,
            "week": 1,
            "season_type": "REG",
            "game_id": f"{season}_01_TST_OPP",
            "team": "TST",
            "opponent_team": "OPP",
            "passing_yards": 250,
            "passing_tds": 2,
            "rushing_yards": 30,
            "rushing_tds": 1,
            "receiving_yards": 0,
            "receiving_tds": 0,
            "special_teams_tds": 0,
            "fg_made": 0,
            "fantasy_points": 23.0,
            "fantasy_points_ppr": 23.0,
        },
        {
            "player_id": "00-TESTQB",
            "player_name": "Test Quarterback",
            "player_display_name": "Test Quarterback",
            "position": "QB",
            "position_group": "QB",
            "headshot_url": "https://example.com/test-quarterback.png",
            "season": season,
            "week": 2,
            "season_type": "REG",
            "game_id": f"{season}_02_OPP_TST",
            "team": "TST",
            "opponent_team": "OPP",
            "passing_yards": 300,
            "passing_tds": 3,
            "rushing_yards": 20,
            "rushing_tds": 0,
            "receiving_yards": 0,
            "receiving_tds": 0,
            "special_teams_tds": 0,
            "fg_made": 0,
            "fantasy_points": 26.0,
            "fantasy_points_ppr": 26.0,
        },
    ]
    defense_rows = [
        {
            "season": season,
            "week": 1,
            "season_type": "REG",
            "game_id": f"{season}_01_TST_OPP",
            "team": "TST",
            "opponent_team": "OPP",
            "opponent_score": 14,
            "passing_yards_allowed": 210.0,
            "rushing_yards_allowed": 90.0,
            "total_yards_allowed": 300.0,
            "sacks": 3.0,
            "interceptions": 1,
            "forced_fumbles": 1,
            "fumble_recoveries": 1,
            "takeaways": 2,
            "defensive_tds": 1,
            "special_teams_tds": 0,
            "safeties": 0,
        },
        {
            "season": season,
            "week": 2,
            "season_type": "REG",
            "game_id": f"{season}_02_OPP_TST",
            "team": "TST",
            "opponent_team": "OPP",
            "opponent_score": 20,
            "passing_yards_allowed": 240.0,
            "rushing_yards_allowed": 110.0,
            "total_yards_allowed": 350.0,
            "sacks": 2.0,
            "interceptions": 0,
            "forced_fumbles": 1,
            "fumble_recoveries": 1,
            "takeaways": 1,
            "defensive_tds": 0,
            "special_teams_tds": 1,
            "safeties": 0,
        },
    ]
    source_as_of = str(season)
    warehouse._persist(
        "weekly_player_stats",
        pl.DataFrame(player_rows),
        source_as_of,
        HISTORY_START_SEASON,
        season,
    )
    warehouse._persist(
        "weekly_team_stats",
        pl.DataFrame({"season": [season], "week": [1]}),
        source_as_of,
        HISTORY_START_SEASON,
        season,
    )
    warehouse._persist(
        "schedules",
        pl.DataFrame({"season": [season], "week": [1]}),
        source_as_of,
        HISTORY_START_SEASON,
        season,
    )
    warehouse._persist(
        "weekly_defense_stats",
        pl.DataFrame(defense_rows),
        source_as_of,
        HISTORY_START_SEASON,
        season,
    )
    monkeypatch.setattr(stats_module, "warehouse", warehouse)
    return TestClient(app)


def test_player_search_and_weekly_history(stats_client: TestClient) -> None:
    search_response = stats_client.get(
        "/api/stats/players",
        params={"search": "quarter", "position": "QB"},
    )
    assert search_response.status_code == 200
    player = search_response.json()["items"][0]
    assert player == {
        "player_id": "00-TESTQB",
        "name": "Test Quarterback",
        "position": "QB",
        "team": "TST",
        "headshot_url": "https://example.com/test-quarterback.png",
        "first_season": HISTORY_END_SEASON,
        "last_season": HISTORY_END_SEASON,
        "games": 2,
        "passing_yards": 550,
        "rushing_yards": 50,
        "receiving_yards": 0,
        "total_touchdowns": 6,
        "field_goals_made": 0,
    }

    history_response = stats_client.get(
        "/api/stats/players/00-TESTQB",
        params={"season": HISTORY_END_SEASON},
    )
    assert history_response.status_code == 200
    history = history_response.json()
    assert history["totals"]["passing_yards"] == 550
    assert history["totals"]["fantasy_points_ppr"] == 49
    assert history["fields"] == [
        "passing_yards",
        "passing_tds",
        "rushing_yards",
        "rushing_tds",
        "receiving_yards",
        "receiving_tds",
        "special_teams_tds",
        "fg_made",
        "fantasy_points",
        "fantasy_points_ppr",
    ]
    assert [week["week"] for week in history["weeks"]] == [2, 1]
    assert history["weeks"][0]["stats"]["passing_yards"] == 300


def test_defense_summaries_and_history(stats_client: TestClient) -> None:
    summary_response = stats_client.get(
        "/api/stats/defenses",
        params={"season": HISTORY_END_SEASON},
    )
    assert summary_response.status_code == 200
    assert summary_response.json()["items"] == [
        {
            "team": "TST",
            "season": HISTORY_END_SEASON,
            "games": 2,
            "sacks": 5.0,
            "takeaways": 3,
            "touchdowns": 2,
            "average_points_allowed": 17.0,
            "average_yards_allowed": 325.0,
        }
    ]

    history_response = stats_client.get(
        "/api/stats/defenses/tst",
        params={"season": HISTORY_END_SEASON},
    )
    assert history_response.status_code == 200
    history = history_response.json()
    assert history["team"] == "TST"
    assert history["totals"]["sacks"] == 5
    assert history["totals"]["takeaways"] == 3
    assert [week["week"] for week in history["weeks"]] == [2, 1]

    missing_response = stats_client.get("/api/stats/defenses/missing")
    assert missing_response.status_code == 404


def test_defense_stats_use_opponent_offense_and_score() -> None:
    team_stats = pl.DataFrame(
        [
            {
                "season": HISTORY_END_SEASON,
                "week": 1,
                "season_type": "REG",
                "game_id": "test-game",
                "team": "AAA",
                "opponent_team": "BBB",
                "passing_yards": 300,
                "rushing_yards": 100,
                "completions": 24,
                "attempts": 35,
                "passing_tds": 3,
                "carries": 25,
                "rushing_tds": 1,
                "def_sacks": 4.0,
                "def_sack_yards": 28.0,
                "def_qb_hits": 7,
                "def_interceptions": 2,
                "def_interception_yards": 18,
                "def_fumbles_forced": 1,
                "fumble_recovery_opp": 1,
                "def_tds": 1,
                "special_teams_tds": 0,
                "def_safeties": 0,
                "punt_return_yards": 12,
                "kickoff_return_yards": 45,
            },
            {
                "season": HISTORY_END_SEASON,
                "week": 1,
                "season_type": "REG",
                "game_id": "test-game",
                "team": "BBB",
                "opponent_team": "AAA",
                "passing_yards": 180,
                "rushing_yards": 70,
                "completions": 16,
                "attempts": 29,
                "passing_tds": 1,
                "carries": 20,
                "rushing_tds": 0,
                "def_sacks": 2.0,
                "def_sack_yards": 11.0,
                "def_qb_hits": 3,
                "def_interceptions": 0,
                "def_interception_yards": 0,
                "def_fumbles_forced": 0,
                "fumble_recovery_opp": 0,
                "def_tds": 0,
                "special_teams_tds": 1,
                "def_safeties": 0,
                "punt_return_yards": 5,
                "kickoff_return_yards": 30,
            },
        ]
    )
    schedules = pl.DataFrame(
        {
            "game_id": ["test-game"],
            "home_team": ["AAA"],
            "away_team": ["BBB"],
            "home_score": [28],
            "away_score": [10],
        }
    )

    defenses = LocalDataWarehouse._build_defense_stats(team_stats, schedules)
    aaa = defenses.filter(pl.col("team") == "AAA").row(0, named=True)
    bbb = defenses.filter(pl.col("team") == "BBB").row(0, named=True)

    assert aaa["opponent_score"] == 10
    assert aaa["passing_yards_allowed"] == 180
    assert aaa["rushing_yards_allowed"] == 70
    assert aaa["total_yards_allowed"] == 250
    assert aaa["takeaways"] == 3
    assert bbb["opponent_score"] == 28
    assert bbb["passing_yards_allowed"] == 300
    assert bbb["rushing_yards_allowed"] == 100


def test_data_status_reports_local_snapshots(stats_client: TestClient) -> None:
    response = stats_client.get("/api/data/status")
    assert response.status_code == 200
    payload = response.json()
    assert payload["database_size_bytes"] > 0
    assert payload["database_path"].endswith("data/huddleboard.duckdb")
    assert {dataset["dataset"] for dataset in payload["datasets"]} == {
        "schedules",
        "weekly_defense_stats",
        "weekly_player_stats",
        "weekly_team_stats",
    }
    assert all(Path(dataset["parquet_path"]).exists() for dataset in payload["datasets"])
