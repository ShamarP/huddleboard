from time import monotonic

import polars as pl
import pytest
from fastapi.testclient import TestClient

from app import api
from app.data import PlayerDataStore
from app.models import SourceInfo


@pytest.fixture
def data_store() -> PlayerDataStore:
    store = PlayerDataStore()
    board = pl.DataFrame(
        [
            {
                "id": "fp:1",
                "gsis_id": "00-0036442",
                "name": "Alpha Quarterback",
                "position": "QB",
                "team": "BUF",
                "bye": 7,
                "rank": 1.2,
                "rank_sd": 0.4,
                "best_rank": 1,
                "worst_rank": 3,
                "market_value": 10_000,
                "age": 27.0,
                "draft_year": 2021,
                "owned_percent": 99.0,
                "adp": 2.5,
                "adp_delta": 1.3,
            },
            {
                "id": "fp:2",
                "gsis_id": None,
                "name": "Beta Receiver",
                "position": "WR",
                "team": "MIN",
                "bye": 6,
                "rank": 2.4,
                "rank_sd": 1.1,
                "best_rank": 1,
                "worst_rank": 8,
                "market_value": 9_000,
                "age": 25.0,
                "draft_year": 2023,
                "owned_percent": 98.0,
                "adp": None,
                "adp_delta": None,
            },
        ]
    )
    store._boards = {"dynasty-superflex": board, "redraft": board}  # noqa: SLF001
    store._picks = pl.DataFrame(  # noqa: SLF001
        [
            {
                "id": "pick:2026-pick-1-01",
                "name": "2026 Pick 1.01",
                "value_1qb": 6_488,
                "value_2qb": 8_296,
            },
            {
                "id": "pick:2027-early-1st",
                "name": "2027 Early 1st",
                "value_1qb": 4_187,
                "value_2qb": 5_338,
            },
        ]
    )
    store._sources = [  # noqa: SLF001
        SourceInfo(
            name="FantasyPros ECR",
            dataset="Test consensus",
            as_of="2026-07-17",
            url="https://example.com/rankings",
        ),
        SourceInfo(
            name="DynastyProcess",
            dataset="Test values",
            as_of="2026-07-17",
            url="https://example.com/values",
        ),
    ]
    store._loaded_at = monotonic()  # noqa: SLF001
    return store


@pytest.fixture
def client(data_store: PlayerDataStore, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setattr(api, "player_data", data_store)
    return TestClient(api.app)


def test_player_board_filters_and_preserves_source_contract(client: TestClient) -> None:
    response = client.get(
        "/api/players",
        params={"format": "dynasty-superflex", "position": "QB", "limit": 10},
    )

    assert response.status_code == 200
    assert response.json() == {
        "items": [
            {
                "id": "fp:1",
                "gsis_id": "00-0036442",
                "name": "Alpha Quarterback",
                "position": "QB",
                "team": "BUF",
                "bye": 7,
                "rank": 1.2,
                "rank_sd": 0.4,
                "best_rank": 1,
                "worst_rank": 3,
                "market_value": 10_000,
                "age": 27.0,
                "draft_year": 2021,
                "owned_percent": 99.0,
                "adp": 2.5,
                "adp_delta": 1.3,
            }
        ],
        "total": 1,
        "format": "dynasty-superflex",
        "updated_at": "2026-07-17",
    }


def test_trade_evaluation_reports_direction_and_balance(client: TestClient) -> None:
    response = client.post(
        "/api/trades/evaluate",
        json={
            "format": "dynasty-superflex",
            "send": ["fp:1"],
            "receive": ["fp:2"],
        },
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["send"]["total"] == 10_000
    assert payload["receive"]["total"] == 9_000
    assert payload["delta"] == -1_000
    assert payload["balance_percent"] == 90.0
    assert payload["verdict"] == "Send side leads by 1,000 market points"
    assert payload["basis"] == "market"


def test_trade_rejects_asset_on_both_sides(client: TestClient) -> None:
    response = client.post(
        "/api/trades/evaluate",
        json={
            "format": "dynasty-superflex",
            "send": ["fp:1"],
            "receive": ["fp:1"],
        },
    )

    assert response.status_code == 422
    assert response.json()["detail"] == "An asset cannot appear on both sides of a trade."


def test_trade_rejects_unknown_market_asset(client: TestClient) -> None:
    response = client.post(
        "/api/trades/evaluate",
        json={
            "format": "dynasty-superflex",
            "send": ["fp:missing"],
            "receive": ["fp:2"],
        },
    )

    assert response.status_code == 422
    assert response.json()["detail"] == "No market value is available for: fp:missing"


def test_trade_counts_picks_in_dynasty_totals(client: TestClient) -> None:
    response = client.post(
        "/api/trades/evaluate",
        json={
            "format": "dynasty-superflex",
            "send": ["fp:1"],
            "receive": ["fp:2", "pick:2027-early-1st"],
        },
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["basis"] == "market"
    assert payload["receive"]["total"] == 9_000 + 5_338
    assert payload["delta"] == 4_338
    assert payload["receive"]["assets"][-1] == {
        "id": "pick:2027-early-1st",
        "name": "2027 Early 1st",
        "position": "PICK",
        "team": None,
        "value": 5_338,
    }
    assert payload["verdict"] == "Receive side leads by 4,338 market points"


def test_trade_rejects_picks_in_redraft(client: TestClient) -> None:
    response = client.post(
        "/api/trades/evaluate",
        json={
            "format": "redraft",
            "send": ["pick:2027-early-1st"],
            "receive": ["fp:2"],
        },
    )

    assert response.status_code == 422
    assert response.json()["detail"] == "Picks are not tradable in redraft"


def test_trade_redraft_uses_rank_proxy(client: TestClient) -> None:
    response = client.post(
        "/api/trades/evaluate",
        json={
            "format": "redraft",
            "send": ["fp:1"],
            "receive": ["fp:2"],
        },
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["basis"] == "rank-proxy"
    # value = round(10500 * exp(-rank / 26)): rank 1.2 -> 10,026 and rank 2.4 -> 9,574
    assert payload["send"]["total"] == 10_026
    assert payload["receive"]["total"] == 9_574
    assert payload["delta"] == -452
    # band = max(250, round(10026 * 0.05)) = 501, so a 452-point gap is even
    assert payload["verdict"] == "Even trade — inside the ±501 point band (rank-based proxy)"


def test_trade_rejects_unknown_pick(client: TestClient) -> None:
    response = client.post(
        "/api/trades/evaluate",
        json={
            "format": "dynasty-superflex",
            "send": ["pick:2031-late-4th"],
            "receive": ["fp:2"],
        },
    )

    assert response.status_code == 422
    assert response.json()["detail"] == "No market value is available for: pick:2031-late-4th"
