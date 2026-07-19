from pathlib import Path
from typing import Any

import polars as pl
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import scoring as scoring_module
from app.warehouse import (
    HISTORY_END_SEASON,
    HISTORY_START_SEASON,
    LocalDataWarehouse,
)


SEASON = HISTORY_END_SEASON


def _row(**overrides: Any) -> dict[str, Any]:
    row: dict[str, Any] = {
        "player_id": "00-UNSET",
        "player_display_name": "Unset Player",
        "position": "WR",
        "season": SEASON,
        "week": 1,
        "season_type": "REG",
        "team": "TST",
        "opponent_team": "AAA",
        "passing_yards": 0,
        "passing_tds": 0,
        "passing_interceptions": 0,
        "rushing_yards": 0,
        "rushing_tds": 0,
        "receptions": 0,
        "receiving_yards": 0,
        "receiving_tds": 0,
        "special_teams_tds": 0,
        "sack_fumbles_lost": 0,
        "rushing_fumbles_lost": 0,
        "receiving_fumbles_lost": 0,
        "passing_2pt_conversions": 0,
        "rushing_2pt_conversions": 0,
        "receiving_2pt_conversions": 0,
        "fg_made": 0,
        "pat_made": 0,
    }
    row.update(overrides)
    return row


@pytest.fixture
def scoring_client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    warehouse = LocalDataWarehouse(tmp_path / "data")
    warehouse.initialize()
    player_rows = [
        # RB: 100 rush yds + 1 TD = 16.0 std, then 80 yds = 8.0 std.
        _row(
            player_id="00-RB",
            player_display_name="Ground Pounder",
            position="RB",
            week=1,
            opponent_team="AAA",
            rushing_yards=100,
            rushing_tds=1,
        ),
        _row(
            player_id="00-RB",
            player_display_name="Ground Pounder",
            position="RB",
            week=2,
            opponent_team="BBB",
            rushing_yards=80,
        ),
        # WR1: reception-heavy; std 6.0 / 7.0, ppr 16.0 / 19.0.
        _row(
            player_id="00-WR1",
            player_display_name="Catch Machine",
            position="WR",
            week=1,
            opponent_team="AAA",
            receptions=10,
            receiving_yards=60,
        ),
        _row(
            player_id="00-WR1",
            player_display_name="Catch Machine",
            position="WR",
            week=2,
            opponent_team="BBB",
            receptions=12,
            receiving_yards=70,
        ),
        # WR2: faces AAA both weeks; std 10.0 then 3.0.
        _row(
            player_id="00-WR2",
            player_display_name="Second Wideout",
            position="WR",
            week=1,
            opponent_team="AAA",
            receptions=4,
            receiving_yards=40,
            receiving_tds=1,
        ),
        _row(
            player_id="00-WR2",
            player_display_name="Second Wideout",
            position="WR",
            week=2,
            opponent_team="AAA",
            receptions=5,
            receiving_yards=30,
        ),
        # TE: one game; ppr 10.0, te_premium 12.5.
        _row(
            player_id="00-TE",
            player_display_name="Seam Stretcher",
            position="TE",
            week=1,
            opponent_team="AAA",
            receptions=5,
            receiving_yards=50,
        ),
    ]
    source_as_of = str(SEASON)
    warehouse._persist(
        "weekly_player_stats",
        pl.DataFrame(player_rows),
        source_as_of,
        HISTORY_START_SEASON,
        SEASON,
    )
    for dataset in ("weekly_team_stats", "schedules", "weekly_defense_stats"):
        warehouse._persist(
            dataset,
            pl.DataFrame({"season": [SEASON], "week": [1]}),
            source_as_of,
            HISTORY_START_SEASON,
            SEASON,
        )
    monkeypatch.setattr(scoring_module, "warehouse", warehouse)
    app = FastAPI()
    app.include_router(scoring_module.router)
    return TestClient(app)


def _leaderboard(client: TestClient, **body: Any) -> dict[str, Any]:
    response = client.post("/api/scoring/leaderboard", json={"season": SEASON, **body})
    assert response.status_code == 200
    return response.json()


def test_presets(scoring_client: TestClient) -> None:
    response = scoring_client.get("/api/scoring/presets")
    assert response.status_code == 200
    presets = response.json()
    assert set(presets) == {"standard", "half_ppr", "ppr", "te_premium"}
    assert presets["standard"]["rec"] == 0
    assert presets["half_ppr"]["rec"] == 0.5
    assert presets["te_premium"]["te_rec_bonus"] == 0.5


def test_standard_vs_ppr_ordering_flips(scoring_client: TestClient) -> None:
    standard = _leaderboard(
        scoring_client, settings={"rec": 0}, position="ALL"
    )
    assert standard["season"] == SEASON
    by_id = {item["player_id"]: item for item in standard["items"]}
    assert standard["items"][0]["player_id"] == "00-RB"
    assert by_id["00-RB"]["points"] == 24.0
    assert by_id["00-RB"]["ppg"] == 12.0
    assert by_id["00-RB"]["games"] == 2
    assert by_id["00-RB"]["team"] == "TST"
    assert by_id["00-WR1"]["ppg"] == 6.5

    ppr = _leaderboard(scoring_client, settings={"rec": 1.0})
    assert ppr["items"][0]["player_id"] == "00-WR1"
    ppr_by_id = {item["player_id"]: item for item in ppr["items"]}
    assert ppr_by_id["00-WR1"]["points"] == 35.0
    assert ppr_by_id["00-WR1"]["ppg"] == 17.5
    # RB has no receptions: unchanged between formats.
    assert ppr_by_id["00-RB"]["points"] == 24.0


def test_te_premium_bonus_applies_only_to_tight_ends(
    scoring_client: TestClient,
) -> None:
    premium = _leaderboard(
        scoring_client, settings={"rec": 1.0, "te_rec_bonus": 0.5}
    )
    by_id = {item["player_id"]: item for item in premium["items"]}
    # TE: 5 rec * 1.5 + 50 yds * 0.1 = 12.5.
    assert by_id["00-TE"]["points"] == 12.5
    # WR keeps plain PPR scoring.
    assert by_id["00-WR1"]["points"] == 35.0


def test_position_filter_and_min_games(scoring_client: TestClient) -> None:
    wide_receivers = _leaderboard(scoring_client, position="WR")
    assert {item["position"] for item in wide_receivers["items"]} == {"WR"}
    assert {item["player_id"] for item in wide_receivers["items"]} == {
        "00-WR1",
        "00-WR2",
    }

    veterans = _leaderboard(scoring_client, min_games=2)
    assert "00-TE" not in {item["player_id"] for item in veterans["items"]}

    kickers = _leaderboard(scoring_client, position="K")
    assert kickers["items"] == []


def test_future_season_returns_empty_items(scoring_client: TestClient) -> None:
    payload = _leaderboard(scoring_client, season=SEASON + 1)
    assert payload["season"] == SEASON + 1
    assert payload["items"] == []


def test_defense_splits_per_game_math(scoring_client: TestClient) -> None:
    response = scoring_client.post(
        "/api/scoring/defense-splits",
        json={"settings": {"rec": 0}, "position": "WR", "season": SEASON},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["position"] == "WR"
    assert [item["defense"] for item in payload["items"]] == ["AAA", "BBB"]
    aaa, bbb = payload["items"]
    # AAA saw 19.0 std WR points over 2 distinct weeks.
    assert aaa["games"] == 2
    assert aaa["points_allowed_total"] == 19.0
    assert aaa["points_allowed_per_game"] == 9.5
    # BBB only faced WR1 in week 2 (7.0 std points).
    assert bbb["games"] == 1
    assert bbb["points_allowed_total"] == 7.0
    assert bbb["points_allowed_per_game"] == 7.0


def test_defense_splits_requires_valid_position(scoring_client: TestClient) -> None:
    response = scoring_client.post(
        "/api/scoring/defense-splits",
        json={"position": "K", "season": SEASON},
    )
    assert response.status_code == 422
