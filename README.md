# Touchline — Egyptian League Scouting

An English-language scouting site built from the JSON dataset produced by the Colab analysis notebook.

## Project layout

- `web/` — React + Vite user interface.
- `api/` — ASP.NET Core API that reads the generated `data/latest/*.json` files.
- `data/latest/` — current dataset exported by `notebooks/Untitled0.ipynb`.
- `Dockerfile` — container build for the API, including the current dataset snapshot.

## Run locally

Start the API from the repository root:

```powershell
cd api
dotnet run --launch-profile http
```

In another terminal, start the web app:

```powershell
cd web
npm install
npm run dev
```

The web app reads `VITE_API_URL` at build time. It defaults to `http://localhost:5000`.

## API routes

- `GET /api/health`
- `GET /api/meta`
- `GET /api/players?search=&team=&role=&page=1&pageSize=50`
- `GET /api/players/{id}`
- `GET /api/teams`
- `GET /api/leaderboards`

## Deployment outline

1. Deploy `web/` to Vercel with `VITE_API_URL` set to the public API base URL.
2. Deploy the repository `Dockerfile` to Render (the `render.yaml` blueprint is included). Set `Cors__Origins__0` to the Vercel site URL.
3. Connect the repository to Render with automatic deploys enabled. The current Docker image includes `data/latest` at build time; a data refresh commit triggers a new API image deployment.

## Scheduled data refresh

`.github/workflows/refresh-scouting-data.yml` runs every six hours and can also be started manually from GitHub Actions. It reuses the source scraping notebook and runs the cleaning, feature engineering, clustering, and export notebooks in order. It removes only Colab's Drive mount lines and points the notebook paths at the checked-out repository.

For a production repository, add these GitHub Actions repository variables under **Settings → Secrets and variables → Actions → Variables**:

- `FOTMOB_SEASON_ID` — FotMob season ID (defaults to `47619`).
- `SEASON` — season label (defaults to `2026-27`).
- `MATCHDAY` — matchday label for the dataset (defaults to `9` for the current snapshot; update it when the league advances).

The workflow needs GitHub Actions enabled and permission to write to the repository's default branch. It commits only changed outputs. Render then redeploys the API from the updated JSON snapshot. Vercel only needs a deploy when the frontend changes.

The matchday label is deliberately configurable because the current notebooks do not discover completed fixtures or the current round; the stats scrape updates every six hours, while the label must be advanced in repository variables when needed.

The scheduled workflow is ready in the repository but cannot run until the project is pushed to GitHub and connected to Render/Vercel. Keep the last successful snapshot available if a scrape or analysis run fails.
