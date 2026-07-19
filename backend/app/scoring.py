from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.warehouse import (
    CURRENT_SEASON,
    HISTORY_END_SEASON,
    HISTORY_START_SEASON,
    warehouse,
)


LEADERBOARD_POSITIONS = ("QB", "RB", "WR", "TE", "K")


class ScoringSettings(BaseModel):
    pass_yd: float = 0.04
    pass_td: float = 4
    pass_int: float = -2
    rush_yd: float = 0.1
    rush_td: float = 6
    rec: float = 1.0
    rec_yd: float = 0.1
    rec_td: float = 6
    te_rec_bonus: float = 0.0
    fumble_lost: float = -2
    two_pt: float = 2
    fg_made: float = 3
    pat_made: float = 1


PRESETS: dict[str, ScoringSettings] = {
    "standard": ScoringSettings(rec=0),
    "half_ppr": ScoringSettings(rec=0.5),
    "ppr": ScoringSettings(),
    "te_premium": ScoringSettings(rec=1, te_rec_bonus=0.5),
}


class LeaderboardRequest(BaseModel):
    settings: ScoringSettings = Field(default_factory=ScoringSettings)
    season: int = Field(default=HISTORY_END_SEASON, ge=HISTORY_START_SEASON, le=CURRENT_SEASON)
    position: Literal["ALL", "QB", "RB", "WR", "TE", "K"] = "ALL"
    min_games: int = Field(default=1, ge=1)
    limit: int = Field(default=100, ge=1, le=300)


class LeaderboardEntry(BaseModel):
    player_id: str
    name: str
    position: str
    team: str | None
    games: int
    points: float
    ppg: float


class LeaderboardResponse(BaseModel):
    season: int
    items: list[LeaderboardEntry]


class DefenseSplitsRequest(BaseModel):
    settings: ScoringSettings = Field(default_factory=ScoringSettings)
    position: Literal["QB", "RB", "WR", "TE"]
    season: int = Field(default=HISTORY_END_SEASON, ge=HISTORY_START_SEASON, le=CURRENT_SEASON)


class DefenseSplitEntry(BaseModel):
    defense: str
    games: int
    points_allowed_total: float
    points_allowed_per_game: float


class DefenseSplitsResponse(BaseModel):
    season: int
    position: str
    items: list[DefenseSplitEntry]


def _player_stats_source() -> str:
    """Table expression for game logs, including the live season when synced."""
    if warehouse.has_current_dataset("current_player_stats"):
        return (
            "(SELECT * FROM weekly_player_stats "
            "UNION ALL BY NAME SELECT * FROM current_player_stats)"
        )
    return "weekly_player_stats"


def _points_expression(settings: ScoringSettings) -> tuple[str, list[float]]:
    """Custom fantasy points for one weekly row, weights bound as parameters."""
    expression = (
        "(coalesce(passing_yards, 0) * ?"
        " + coalesce(passing_tds, 0) * ?"
        " + coalesce(passing_interceptions, 0) * ?"
        " + coalesce(rushing_yards, 0) * ?"
        " + coalesce(rushing_tds, 0) * ?"
        " + coalesce(receptions, 0)"
        " * (? + CASE WHEN position = 'TE' THEN ? ELSE 0 END)"
        " + coalesce(receiving_yards, 0) * ?"
        " + coalesce(receiving_tds, 0) * ?"
        " + coalesce(special_teams_tds, 0) * 6.0"
        " + (coalesce(sack_fumbles_lost, 0) + coalesce(rushing_fumbles_lost, 0)"
        " + coalesce(receiving_fumbles_lost, 0)) * ?"
        " + (coalesce(passing_2pt_conversions, 0) + coalesce(rushing_2pt_conversions, 0)"
        " + coalesce(receiving_2pt_conversions, 0)) * ?"
        " + coalesce(fg_made, 0) * ?"
        " + coalesce(pat_made, 0) * ?)"
    )
    parameters = [
        settings.pass_yd,
        settings.pass_td,
        settings.pass_int,
        settings.rush_yd,
        settings.rush_td,
        settings.rec,
        settings.te_rec_bonus,
        settings.rec_yd,
        settings.rec_td,
        settings.fumble_lost,
        settings.two_pt,
        settings.fg_made,
        settings.pat_made,
    ]
    return expression, parameters


router = APIRouter(prefix="/api/scoring")


@router.get("/presets")
def get_presets() -> dict[str, ScoringSettings]:
    return PRESETS


@router.post("/leaderboard")
def leaderboard(request: LeaderboardRequest) -> LeaderboardResponse:
    warehouse.ensure_history()
    source = _player_stats_source()
    expression, expression_parameters = _points_expression(request.settings)

    conditions = ["season_type = 'REG'", "season = ?"]
    parameters: list[Any] = [*expression_parameters, request.season]
    if request.position == "ALL":
        placeholders = ", ".join("?" for _ in LEADERBOARD_POSITIONS)
        conditions.append(f"position IN ({placeholders})")
        parameters.extend(LEADERBOARD_POSITIONS)
    else:
        conditions.append("position = ?")
        parameters.append(request.position)
    where_clause = " AND ".join(conditions)

    rows = warehouse.query(
        f"""
        SELECT
            player_id,
            arg_max(player_display_name, season * 100 + week) AS name,
            arg_max(position, season * 100 + week) AS position,
            arg_max(team, season * 100 + week) AS team,
            count(*) AS games,
            sum({expression}) AS points
        FROM {source}
        WHERE {where_clause}
        GROUP BY player_id
        HAVING count(*) >= ?
        ORDER BY points / games DESC, name
        LIMIT ?
        """,
        [*parameters, request.min_games, request.limit],
    )
    items = [
        LeaderboardEntry(
            player_id=row["player_id"],
            name=row["name"],
            position=row["position"],
            team=row["team"],
            games=row["games"],
            points=round(row["points"], 2),
            ppg=round(row["points"] / row["games"], 2),
        )
        for row in rows
    ]
    return LeaderboardResponse(season=request.season, items=items)


@router.post("/defense-splits")
def defense_splits(request: DefenseSplitsRequest) -> DefenseSplitsResponse:
    warehouse.ensure_history()
    source = _player_stats_source()
    expression, expression_parameters = _points_expression(request.settings)

    rows = warehouse.query(
        f"""
        SELECT
            opponent_team AS defense,
            count(DISTINCT week) AS games,
            sum({expression}) AS points_allowed_total
        FROM {source}
        WHERE season_type = 'REG'
            AND season = ?
            AND position = ?
            AND opponent_team IS NOT NULL
        GROUP BY opponent_team
        ORDER BY points_allowed_total / games DESC, defense
        """,
        [*expression_parameters, request.season, request.position],
    )
    items = [
        DefenseSplitEntry(
            defense=row["defense"],
            games=row["games"],
            points_allowed_total=round(row["points_allowed_total"], 2),
            points_allowed_per_game=round(
                row["points_allowed_total"] / row["games"], 2
            ),
        )
        for row in rows
    ]
    return DefenseSplitsResponse(
        season=request.season, position=request.position, items=items
    )
