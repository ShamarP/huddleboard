from app.warehouse import (
    HISTORY_END_SEASON,
    HISTORY_START_SEASON,
    warehouse,
)


def main() -> None:
    warehouse.load_market_data()
    status = warehouse.sync_history()
    print(f"Local warehouse: {warehouse.database_path}")
    print(f"Historical coverage: {HISTORY_START_SEASON}-{HISTORY_END_SEASON}")
    for dataset in status:
        coverage = (
            f" ({dataset['min_season']}-{dataset['max_season']})"
            if dataset["min_season"] is not None
            else ""
        )
        print(f"  {dataset['dataset']}: {dataset['row_count']:,} rows{coverage}")


if __name__ == "__main__":
    main()
