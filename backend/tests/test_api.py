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
            },
            {
                "id": "fp:2",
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
            },
        ]
    )
    store._boards = {"dynasty-superflex": board}  # noqa: SLF001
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
