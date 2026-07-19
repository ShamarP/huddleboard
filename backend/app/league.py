from __future__ import annotations

import json
import threading
import time
import urllib.error
import urllib.request
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.warehouse import warehouse


SLEEPER_BASE_URL = "https://api.sleeper.app/v1"
FETCH_TIMEOUT_SECONDS = 15
CACHE_TTL_SECONDS = 300
CACHE_MAX_ENTRIES = 128


def _fetch_json(url: str) -> Any:
    """Fetch a Sleeper JSON resource. Module-level so tests can monkeypatch it."""
    request = urllib.request.Request(url, headers={"User-Agent": "huddleboard/0.2"})
    with urllib.request.urlopen(request, timeout=FETCH_TIMEOUT_SECONDS) as response:
        return json.load(response)


_cache: dict[str, tuple[float, Any]] = {}
_cache_lock = threading.Lock()


class SleeperNotFoundError(Exception):
    pass


class SleeperUnavailableError(Exception):
    pass


def _sleeper_get(path: str) -> Any:
    url = f"{SLEEPER_BASE_URL}{path}"
    now = time.monotonic()
    with _cache_lock:
        cached = _cache.get(url)
        if cached is not None:
            if now - cached[0] < CACHE_TTL_SECONDS:
                _cache.pop(url)
                _cache[url] = cached
                return cached[1]
            _cache.pop(url)
    try:
        payload = _fetch_json(url)
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            raise SleeperNotFoundError(url) from exc
        raise SleeperUnavailableError(url) from exc
    except Exception as exc:
        raise SleeperUnavailableError(url) from exc
    if payload is None:
        # Sleeper returns a null body for unknown resources on some routes.
        raise SleeperNotFoundError(url)
    with _cache_lock:
        if url not in _cache and len(_cache) >= CACHE_MAX_ENTRIES:
            _cache.pop(next(iter(_cache)))
        _cache[url] = (time.monotonic(), payload)
    return payload


def _load_league_resource(path: str) -> Any:
    try:
        return _sleeper_get(path)
    except SleeperNotFoundError:
        raise HTTPException(status_code=404, detail="League not found") from None
    except SleeperUnavailableError:
        raise HTTPException(status_code=502, detail="Sleeper API unavailable") from None


_mapping_lock = threading.Lock()
_sleeper_mapping: dict[str, dict[str, Any]] | None = None
_sleeper_mapping_version: str | None = None


def _player_mapping() -> dict[str, dict[str, Any]]:
    """sleeper_id (string) -> {fantasypros_id, gsis_id, name, position, team}."""
    global _sleeper_mapping, _sleeper_mapping_version
    player_ids_version = warehouse.dataset_version("player_ids")
    with _mapping_lock:
        if (
            _sleeper_mapping is None
            or _sleeper_mapping_version != player_ids_version
        ):
            rows = warehouse.query(
                """
                SELECT CAST(sleeper_id AS VARCHAR) AS sleeper_id,
                       CAST(fantasypros_id AS VARCHAR) AS fantasypros_id,
                       gsis_id, name, position, team
                FROM player_ids
                WHERE sleeper_id IS NOT NULL
                """
            )
            _sleeper_mapping = {row["sleeper_id"]: row for row in rows}
            _sleeper_mapping_version = player_ids_version
        return _sleeper_mapping


class LeagueSummary(BaseModel):
    league_id: str
    name: str
    season: str
    total_rosters: int
    roster_positions: list[str]
    scoring: dict[str, float]


class RosterPlayer(BaseModel):
    sleeper_id: str
    fp_id: str | None
    gsis_id: str | None
    name: str | None
    position: str | None
    team: str | None


class RosterEntry(BaseModel):
    roster_id: int
    owner_name: str
    wins: int
    losses: int
    points_for: float
    players: list[RosterPlayer]


class RosteredResponse(BaseModel):
    player_ids: list[str]


router = APIRouter(prefix="/api/league")


def _roster_player(sleeper_id: str, mapping: dict[str, dict[str, Any]]) -> RosterPlayer:
    mapped = mapping.get(sleeper_id)
    if mapped is None:
        return RosterPlayer(
            sleeper_id=sleeper_id,
            fp_id=None,
            gsis_id=None,
            name=None,
            position=None,
            team=None,
        )
    fantasypros_id = mapped.get("fantasypros_id")
    return RosterPlayer(
        sleeper_id=sleeper_id,
        fp_id=f"fp:{fantasypros_id}" if fantasypros_id else None,
        gsis_id=mapped.get("gsis_id"),
        name=mapped.get("name"),
        position=mapped.get("position"),
        team=mapped.get("team"),
    )


@router.get("/{league_id}", response_model=LeagueSummary)
def league_summary(league_id: str) -> LeagueSummary:
    league = _load_league_resource(f"/league/{league_id}")
    scoring_settings = league.get("scoring_settings") or {}
    scoring = {
        str(key): float(value)
        for key, value in scoring_settings.items()
        if isinstance(value, (int, float)) and not isinstance(value, bool)
    }
    return LeagueSummary(
        league_id=str(league.get("league_id") or league_id),
        name=str(league.get("name") or "Unnamed League"),
        season=str(league.get("season") or ""),
        total_rosters=int(league.get("total_rosters") or 0),
        roster_positions=[str(slot) for slot in league.get("roster_positions") or []],
        scoring=scoring,
    )


@router.get("/{league_id}/rosters", response_model=list[RosterEntry])
def league_rosters(league_id: str) -> list[RosterEntry]:
    rosters = _load_league_resource(f"/league/{league_id}/rosters")
    users = _load_league_resource(f"/league/{league_id}/users")
    display_names = {
        user.get("user_id"): user.get("display_name")
        for user in users
        if isinstance(user, dict)
    }
    mapping = _player_mapping()

    entries: list[RosterEntry] = []
    for roster in rosters:
        roster_id = int(roster.get("roster_id") or 0)
        settings = roster.get("settings") or {}
        points_for = float(settings.get("fpts") or 0) + float(
            settings.get("fpts_decimal") or 0
        ) / 100.0
        owner_name = display_names.get(roster.get("owner_id")) or f"Team {roster_id}"
        entries.append(
            RosterEntry(
                roster_id=roster_id,
                owner_name=owner_name,
                wins=int(settings.get("wins") or 0),
                losses=int(settings.get("losses") or 0),
                points_for=round(points_for, 2),
                players=[
                    _roster_player(str(player_id), mapping)
                    for player_id in roster.get("players") or []
                ],
            )
        )
    entries.sort(key=lambda entry: entry.roster_id)
    return entries


@router.get("/{league_id}/rostered", response_model=RosteredResponse)
def league_rostered(league_id: str) -> RosteredResponse:
    rosters = _load_league_resource(f"/league/{league_id}/rosters")
    mapping = _player_mapping()
    rostered: set[str] = set()
    for roster in rosters:
        # Sleeper's `players` is normally the superset of starters/bench/taxi/
        # reserve, but union the subset views defensively.
        claimed = [
            *(roster.get("players") or []),
            *(roster.get("taxi") or []),
            *(roster.get("reserve") or []),
        ]
        for player_id in claimed:
            mapped = mapping.get(str(player_id))
            if mapped and mapped.get("fantasypros_id"):
                rostered.add(f"fp:{mapped['fantasypros_id']}")
    return RosteredResponse(player_ids=sorted(rostered))
