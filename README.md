# Huddleboard

Local-first fantasy football command centre for draft tracking, player research, trade evaluation, Sleeper league context, historical statistics, and custom scoring.

## Stack

- Frontend: React, TypeScript, Vite, D3
- Backend: FastAPI, Polars, DuckDB, nflreadpy
- Data: local DuckDB tables backed by dated Parquet snapshots under `data/raw`

## Prerequisites

- Python 3.12+
- [uv](https://docs.astral.sh/uv/)
- Node.js 24+
- npm

## Initial data sync

The first sync downloads current market data and the rolling ten-season nflverse archive. Run it from the backend directory:

```bash
cd backend
uv sync --all-groups
uv run python -m app.sync
```

The generated `data/` directory is intentionally excluded from Git. Existing snapshots are used when an upstream source is temporarily unavailable.

## Run locally

Start the API:

```bash
cd backend
uv run uvicorn app.api:app --reload --host 127.0.0.1 --port 8000
```

Start the frontend in a second terminal:

```bash
cd frontend
npm ci
npm run dev
```

Open `http://127.0.0.1:5173`. Vite proxies `/api` requests to the backend on port 8000.

The API refreshes data in the background. Set `HUDDLEBOARD_DISABLE_REFRESH=1` to disable background refreshes, or set `HUDDLEBOARD_DATA_DIR` to move the local warehouse.

## Connect Sleeper

Open **League hub** and paste the numeric league ID from a Sleeper league URL. The connection is stored in the browser. Huddleboard uses it to share roster availability and compatible scoring rules across the draft and scoring tools.

## Verification

Backend:

```bash
cd backend
uv run pytest
```

Frontend:

```bash
cd frontend
npm test
npm run lint
npm run build
```

The GitHub Actions workflow runs the same checks for pushes and pull requests.

## Production boundary

The frontend expects the API at the same origin under `/api`. Deploy behind a reverse proxy that serves the frontend and forwards `/api` to FastAPI. The current application is intended for a trusted local environment; add authentication and rate limits before exposing the API publicly.
