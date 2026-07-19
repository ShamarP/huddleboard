from __future__ import annotations

import math
from typing import Any

from app.models import (
    DataStatusResponse,
    DatasetStatus,
    DefenseHistoryResponse,
    DefenseSummary,
    DefenseSummaryPage,
    HistoricalPlayer,
    HistoricalPlayerPage,
    PlayerHistoryResponse,
    WeeklyDefenseStats,
    WeeklyPlayerStats,
)
from app.warehouse import (
    CURRENT_SEASON,
    HISTORY_END_SEASON,
    HISTORY_START_SEASON,
    REPOSITORY_ROOT,
    warehouse,
)


PLAYER_IDENTITY_FIELDS = {
    "player_id",
    "player_name",
    "player_display_name",
    "position",
    "position_group",
    "headshot_url",
    "season",
    "week",
    "season_type",
    "game_id",
    "team",
    "opponent_team",
}
ADDITIVE_PLAYER_FIELDS = (
    "completions",
    "attempts",
    "passing_yards",
    "passing_tds",
    "passing_interceptions",
    "passing_first_downs",
    "carries",
    "rushing_yards",
    "rushing_tds",
    "rushing_first_downs",
    "receptions",
    "targets",
    "receiving_yards",
    "receiving_tds",
    "receiving_first_downs",
    "special_teams_tds",
    "def_tds",
    "fumble_recovery_tds",
    "fg_made",
    "fg_att",
    "fg_missed",
    "pat_made",
    "pat_att",
    "pat_missed",
    "fantasy_points",
    "fantasy_points_ppr",
)
OFFENSIVE_POSITIONS = ("QB", "RB", "FB", "WR", "TE", "K")


class HistoricalPlayerNotFoundError(ValueError):
    pass


class HistoricalStatsStore:
    @staticmethod
    def _player_stats_source() -> tuple[str, int]:
        """Table expression for game logs and the last season it covers."""
        if warehouse.has_current_dataset("current_player_stats"):
            return (
                "(SELECT * FROM weekly_player_stats "
                "UNION ALL BY NAME SELECT * FROM current_player_stats)",
                CURRENT_SEASON,
            )
        return "weekly_player_stats", HISTORY_END_SEASON

    @staticmethod
    def _sanitize(value: Any) -> Any:
        if isinstance(value, float) and (math.isnan(value) or math.isinf(value)):
            return None
        if isinstance(value, list):
            return [HistoricalStatsStore._sanitize(item) for item in value]
        return value

    def search_players(
        self,
        search: str = "",
        position: str = "ALL",
        limit: int = 50,
    ) -> HistoricalPlayerPage:
        warehouse.ensure_history()
        source, end_season = self._player_stats_source()
        conditions = [
            "season_type = 'REG'",
            "position IN ('QB', 'RB', 'FB', 'WR', 'TE', 'K')",
        ]
        parameters: list[Any] = []
        if search.strip():
            conditions.append("lower(player_display_name) LIKE ?")
            parameters.append(f"%{search.strip().lower()}%")
        if position != "ALL":
            conditions.append("position = ?")
            parameters.append(position)
        where_clause = " AND ".join(conditions)

        total = warehouse.query(
            f"SELECT count(DISTINCT player_id) AS total FROM {source} WHERE {where_clause}",
            parameters,
        )[0]["total"]
        rows = warehouse.query(
            f"""
            SELECT
                player_id,
                arg_max(player_display_name, season * 100 + week) AS name,
                arg_max(position, season * 100 + week) AS position,
                arg_max(team, season * 100 + week) AS team,
                arg_max(headshot_url, season * 100 + week) AS headshot_url,
                min(season) AS first_season,
                max(season) AS last_season,
                count(*) AS games,
                CAST(sum(coalesce(passing_yards, 0)) AS BIGINT) AS passing_yards,
                CAST(sum(coalesce(rushing_yards, 0)) AS BIGINT) AS rushing_yards,
                CAST(sum(coalesce(receiving_yards, 0)) AS BIGINT) AS receiving_yards,
                CAST(sum(coalesce(passing_tds, 0) + coalesce(rushing_tds, 0)
                    + coalesce(receiving_tds, 0) + coalesce(special_teams_tds, 0)) AS BIGINT)
                    AS total_touchdowns,
                CAST(sum(coalesce(fg_made, 0)) AS BIGINT) AS field_goals_made
            FROM {source}
            WHERE {where_clause}
            GROUP BY player_id
            ORDER BY last_season DESC, total_touchdowns DESC, name
            LIMIT ?
            """,
            [*parameters, limit],
        )
        return HistoricalPlayerPage(
            items=[HistoricalPlayer.model_validate(row) for row in rows],
            total=total,
            start_season=HISTORY_START_SEASON,
            end_season=end_season,
        )

    def player_history(
        self,
        player_id: str,
        season: int | None = None,
        season_type: str = "REG",
    ) -> PlayerHistoryResponse:
        warehouse.ensure_history()
        source, _ = self._player_stats_source()
        conditions = ["player_id = ?", "season_type = ?"]
        parameters: list[Any] = [player_id, season_type]
        if season is not None:
            conditions.append("season = ?")
            parameters.append(season)
        rows = warehouse.query(
            f"""
            SELECT * FROM {source}
            WHERE {' AND '.join(conditions)}
            ORDER BY season DESC, week DESC
            """,
            parameters,
        )
        if not rows:
            raise HistoricalPlayerNotFoundError(
                f"No weekly stats are available for player {player_id}."
            )

        fields = [field for field in rows[0] if field not in PLAYER_IDENTITY_FIELDS]
        totals = {
            field: float(
                sum(
                    value
                    for row in rows
                    if isinstance((value := self._sanitize(row.get(field))), (int, float))
                )
            )
            for field in ADDITIVE_PLAYER_FIELDS
        }
        weeks = [
            WeeklyPlayerStats(
                season=row["season"],
                week=row["week"],
                season_type=row["season_type"],
                game_id=row["game_id"],
                team=row["team"],
                opponent_team=row["opponent_team"],
                stats={field: self._sanitize(row[field]) for field in fields},
            )
            for row in rows
        ]
        latest = rows[0]
        return PlayerHistoryResponse(
            player_id=player_id,
            name=latest["player_display_name"],
            position=latest["position"],
            headshot_url=latest["headshot_url"],
            seasons=sorted({row["season"] for row in rows}, reverse=True),
            fields=fields,
            totals=totals,
            weeks=weeks,
        )

    def defense_summaries(self, season: int) -> DefenseSummaryPage:
        warehouse.ensure_history()
        rows = warehouse.query(
            """
            SELECT
                team,
                season,
                count(*) AS games,
                sum(sacks) AS sacks,
                CAST(sum(takeaways) AS BIGINT) AS takeaways,
                CAST(sum(defensive_tds + special_teams_tds) AS BIGINT) AS touchdowns,
                round(avg(opponent_score), 1) AS average_points_allowed,
                round(avg(total_yards_allowed), 1) AS average_yards_allowed
            FROM weekly_defense_stats
            WHERE season = ? AND season_type = 'REG'
            GROUP BY team, season
            ORDER BY average_points_allowed, takeaways DESC, team
            """,
            [season],
        )
        return DefenseSummaryPage(
            items=[DefenseSummary.model_validate(row) for row in rows],
            season=season,
        )

    def defense_history(
        self,
        team: str,
        season: int | None = None,
        season_type: str = "REG",
    ) -> DefenseHistoryResponse:
        warehouse.ensure_history()
        conditions = ["team = ?", "season_type = ?"]
        parameters: list[Any] = [team, season_type]
        if season is not None:
            conditions.append("season = ?")
            parameters.append(season)
        rows = warehouse.query(
            f"""
            SELECT * FROM weekly_defense_stats
            WHERE {' AND '.join(conditions)}
            ORDER BY season DESC, week DESC
            """,
            parameters,
        )
        if not rows:
            raise HistoricalPlayerNotFoundError(
                f"No weekly defense stats are available for {team}."
            )

        totals = {
            field: float(sum((row[field] or 0) for row in rows))
            for field in (
                "opponent_score",
                "passing_yards_allowed",
                "rushing_yards_allowed",
                "total_yards_allowed",
                "sacks",
                "interceptions",
                "forced_fumbles",
                "fumble_recoveries",
                "takeaways",
                "defensive_tds",
                "special_teams_tds",
                "safeties",
            )
        }
        return DefenseHistoryResponse(
            team=team,
            seasons=sorted({row["season"] for row in rows}, reverse=True),
            totals=totals,
            weeks=[WeeklyDefenseStats.model_validate(row) for row in rows],
        )

    def data_status(self) -> DataStatusResponse:
        warehouse.initialize()
        database_path = warehouse.database_path
        try:
            display_path = str(database_path.relative_to(REPOSITORY_ROOT))
        except ValueError:
            display_path = str(database_path)
        return DataStatusResponse(
            database_path=display_path,
            database_size_bytes=(
                database_path.stat().st_size if database_path.exists() else 0
            ),
            history_start_season=HISTORY_START_SEASON,
            history_end_season=HISTORY_END_SEASON,
            datasets=[DatasetStatus.model_validate(row) for row in warehouse.status()],
        )


historical_stats = HistoricalStatsStore()
