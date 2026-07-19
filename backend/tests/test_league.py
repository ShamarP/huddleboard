import urllib.error
from pathlib import Path
from typing import Any

import polars as pl
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import league as league_module
from app.warehouse import LocalDataWarehouse


LEAGUE_ID = "987654"
BASE = f"https://api.sleeper.app/v1/league/{LEAGUE_ID}"

LEAGUE_PAYLOAD = {
    "league_id": LEAGUE_ID,
    "name": "Backyard Dynasty",
    "season": "2026",
    "total_rosters": 2,
    "roster_positions": ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "BN"],
    "scoring_settings": {
        "rec": 1.0,
        "bonus_rec_te": 0.5,
        "pass_td": 4,
        "pass_yd": 0.04,
        "rush_yd": 0.1,
        "best_ball": True,
    },
}

ROSTERS_PAYLOAD = [
    {
        "roster_id": 1,
        "owner_id": "user-1",
        "players": ["1001", "1002", "424242"],
        "settings": {"wins": 8, "losses": 5, "fpts": 1543, "fpts_decimal": 76},
    },
    {
        "roster_id": 2,
        "owner_id": None,
        "players": ["1003", "1001"],
        "settings": {"wins": 5, "losses": 8, "fpts": 1201, "fpts_decimal": 4},
    },
]

USERS_PAYLOAD = [
    {"user_id": "user-1", "display_name": "Gridiron Alice"},
]


def _canned_fetch(payloads: dict[str, Any]):
    def fetch(url: str) -> Any:
        if url in payloads:
            return payloads[url]
        raise urllib.error.HTTPError(url, 404, "Not Found", None, None)

    return fetch


@pytest.fixture
def league_client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    warehouse = LocalDataWarehouse(tmp_path / "data")
    warehouse.initialize()
    player_rows = [
        {
            "sleeper_id": 1001,
            "fantasypros_id": "9001",
            "gsis_id": "00-0033873",
            "name": "Patrick Mahomes",
            "position": "QB",
            "team": "KC",
        },
        {
            "sleeper_id": 1002,
            "fantasypros_id": None,
            "gsis_id": "00-0031234",
            "name": "No Fp Back",
            "position": "RB",
            "team": "SF",
        },
        {
            "sleeper_id": 1003,
            "fantasypros_id": "9003",
            "gsis_id": None,
            "name": "Justin Jefferson",
            "position": "WR",
            "team": "MIN",
        },
    ]
    warehouse._persist("player_ids", pl.DataFrame(player_rows), "2026")

    monkeypatch.setattr(league_module, "warehouse", warehouse)
    monkeypatch.setattr(league_module, "_sleeper_mapping", None)
    monkeypatch.setattr(league_module, "_sleeper_mapping_version", None)
    monkeypatch.setattr(league_module, "_cache", {})
    monkeypatch.setattr(
        league_module,
        "_fetch_json",
        _canned_fetch(
            {
                BASE: LEAGUE_PAYLOAD,
                f"{BASE}/rosters": ROSTERS_PAYLOAD,
                f"{BASE}/users": USERS_PAYLOAD,
            }
        ),
    )

    app = FastAPI()
    app.include_router(league_module.router)
    return TestClient(app)


def test_sleeper_cache_is_bounded(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(league_module, "_cache", {})
    monkeypatch.setattr(
        league_module,
        "_fetch_json",
        lambda url: {"url": url},
    )

    for index in range(league_module.CACHE_MAX_ENTRIES):
        league_module._sleeper_get(f"/league/cache-{index}")
    league_module._sleeper_get("/league/cache-0")
    for index in range(
        league_module.CACHE_MAX_ENTRIES,
        league_module.CACHE_MAX_ENTRIES + 5,
    ):
        league_module._sleeper_get(f"/league/cache-{index}")

    assert len(league_module._cache) == league_module.CACHE_MAX_ENTRIES
    assert f"{league_module.SLEEPER_BASE_URL}/league/cache-0" in league_module._cache
    assert f"{league_module.SLEEPER_BASE_URL}/league/cache-1" not in league_module._cache
    assert (
        f"{league_module.SLEEPER_BASE_URL}/league/cache-{league_module.CACHE_MAX_ENTRIES + 4}"
        in league_module._cache
    )


def test_player_mapping_invalidates_after_dataset_refresh(
    league_client: TestClient,
) -> None:
    initial = league_module._player_mapping()
    assert initial["1001"]["name"] == "Patrick Mahomes"

    refreshed_rows = [
        {
            "sleeper_id": 1001,
            "fantasypros_id": "9001",
            "gsis_id": "00-0033873",
            "name": "Patrick Mahomes II",
            "position": "QB",
            "team": "KC",
        }
    ]
    league_module.warehouse._persist(
        "player_ids",
        pl.DataFrame(refreshed_rows),
        "2026",
    )

    refreshed = league_module._player_mapping()
    assert refreshed["1001"]["name"] == "Patrick Mahomes II"
    assert refreshed is not initial


def test_league_summary(league_client: TestClient) -> None:
    response = league_client.get(f"/api/league/{LEAGUE_ID}")
    assert response.status_code == 200
    payload = response.json()
    assert payload["league_id"] == LEAGUE_ID
    assert payload["name"] == "Backyard Dynasty"
    assert payload["season"] == "2026"
    assert payload["total_rosters"] == 2
    assert payload["roster_positions"][0] == "QB"
    assert payload["scoring"]["rec"] == 1.0
    assert payload["scoring"]["bonus_rec_te"] == 0.5
    assert payload["scoring"]["pass_td"] == 4.0
    assert "best_ball" not in payload["scoring"]


def test_rosters_mapping_and_owner_fallback(league_client: TestClient) -> None:
    response = league_client.get(f"/api/league/{LEAGUE_ID}/rosters")
    assert response.status_code == 200
    rosters = response.json()
    assert [roster["roster_id"] for roster in rosters] == [1, 2]

    first = rosters[0]
    assert first["owner_name"] == "Gridiron Alice"
    assert first["wins"] == 8
    assert first["losses"] == 5
    assert first["points_for"] == 1543.76

    players = {player["sleeper_id"]: player for player in first["players"]}
    mapped = players["1001"]
    assert mapped["fp_id"] == "fp:9001"
    assert mapped["gsis_id"] == "00-0033873"
    assert mapped["name"] == "Patrick Mahomes"
    assert mapped["position"] == "QB"
    assert mapped["team"] == "KC"

    no_fp = players["1002"]
    assert no_fp["fp_id"] is None
    assert no_fp["gsis_id"] == "00-0031234"
    assert no_fp["name"] == "No Fp Back"

    unmapped = players["424242"]
    assert unmapped["sleeper_id"] == "424242"
    assert unmapped["name"] is None
    assert unmapped["fp_id"] is None
    assert unmapped["gsis_id"] is None

    second = rosters[1]
    assert second["owner_name"] == "Team 2"
    assert second["points_for"] == 1201.04


def test_rostered_union(league_client: TestClient) -> None:
    response = league_client.get(f"/api/league/{LEAGUE_ID}/rostered")
    assert response.status_code == 200
    # 1001 appears on both rosters (deduped), 1002 has no fp id, 424242 unmapped.
    assert response.json() == {"player_ids": ["fp:9001", "fp:9003"]}


def test_league_not_found(league_client: TestClient) -> None:
    response = league_client.get("/api/league/does-not-exist")
    assert response.status_code == 404
    assert response.json()["detail"] == "League not found"


def test_network_failure_maps_to_502(
    league_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def broken_fetch(url: str) -> Any:
        raise urllib.error.URLError("connection refused")

    monkeypatch.setattr(league_module, "_fetch_json", broken_fetch)
    monkeypatch.setattr(league_module, "_cache", {})
    response = league_client.get(f"/api/league/{LEAGUE_ID}")
    assert response.status_code == 502
    assert response.json()["detail"] == "Sleeper API unavailable"
