"""Refresh the FotMob source data and execute the project's existing analysis notebooks."""
from __future__ import annotations

import json
import os
import re
import sys
from itertools import permutations
from pathlib import Path

import matplotlib
import pandas as pd

matplotlib.use("Agg")

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.chdir(ROOT)


def notebook_cells(path: Path):
    notebook = json.loads(path.read_text(encoding="utf-8"))
    for cell in notebook.get("cells", []):
        if cell.get("cell_type") == "code":
            yield "".join(cell.get("source", []))


def find_previous_players(season: str, matchday: int) -> Path | None:
    archive = ROOT / "data" / season
    candidates = []
    if archive.exists():
        for folder in archive.glob("md*"):
            if folder.name[2:].isdigit() and int(folder.name[2:]) < matchday:
                players = folder / "players.json"
                if players.exists():
                    candidates.append((int(folder.name[2:]), players))
    if candidates:
        return max(candidates, key=lambda item: item[0])[1]
    latest = ROOT / "data" / "latest" / "players.json"
    return latest if latest.exists() else None


def align_cluster_roles(previous_players: Path | None) -> None:
    """Keep arbitrary K-Means label permutations from changing the public role names."""
    clusters_path = ROOT / "processed" / "players_clusters.csv"
    if previous_players is None or not previous_players.exists() or not clusters_path.exists():
        print("No previous snapshot available for cluster-role alignment.")
        return

    previous = json.loads(previous_players.read_text(encoding="utf-8"))
    prior_by_player = {(p["name"], p["team"]): p["role"] for p in previous}
    frame = pd.read_csv(clusters_path)
    current_roles = sorted(frame["role"].dropna().unique().tolist())
    prior_roles = sorted(set(prior_by_player.values()))
    if len(current_roles) != len(prior_roles):
        print("Role counts differ from the prior snapshot; leaving notebook role labels unchanged.")
        return

    overlap = {role: {prior: 0 for prior in prior_roles} for role in current_roles}
    common = 0
    for row in frame.itertuples(index=False):
        prior = prior_by_player.get((row.Player, row.Team))
        if prior is not None:
            overlap[row.role][prior] += 1
            common += 1
    best_mapping = max(
        (dict(zip(current_roles, candidate)) for candidate in permutations(prior_roles)),
        key=lambda mapping: sum(overlap[current][prior] for current, prior in mapping.items()),
    )
    matched = sum(overlap[current][prior] for current, prior in best_mapping.items())
    frame["role"] = frame["role"].map(best_mapping)
    frame.to_csv(clusters_path, index=False)
    print(f"Aligned cluster role labels against {common} returning players: {matched}/{common} retain their previous role.")


def prepare_source(source: str) -> str:
    """Remove Colab-only Drive mounting and point notebook paths at this checkout."""
    lines = []
    for line in source.splitlines():
        if (
            "from google.colab import drive" in line
            or "drive.mount(" in line
            or line.strip() == "import seaborn as sns"
            or "sns.heatmap(" in line
            or "sns.scatterplot(" in line
        ):
            continue
        lines.append(line)
    source = "\n".join(lines)
    source = source.replace(
        'PROJECT_PATH = "/content/drive/MyDrive/scout_Egyptian_League_players"',
        f'PROJECT_PATH = r"{ROOT}"',
    )
    source = re.sub(
        r"^SEASON_ID\s*=\s*\d+.*$",
        'SEASON_ID = int(os.environ.get("FOTMOB_SEASON_ID", "47619"))',
        source,
        flags=re.MULTILINE,
    )
    source = re.sub(
        r'^SEASON\s*=\s*"[^"]+".*$',
        'SEASON = os.environ.get("SEASON", "2026-27")',
        source,
        flags=re.MULTILINE,
    )
    source = re.sub(
        r"^MATCHDAY\s*=\s*\d+.*$",
        'MATCHDAY = int(os.environ.get("MATCHDAY", "9"))',
        source,
        flags=re.MULTILINE,
    )
    return source


def run_notebook(path: Path, scope: dict) -> None:
    print(f"Running {path.relative_to(ROOT)}")
    for number, source in enumerate(notebook_cells(path), start=1):
        source = prepare_source(source)
        if path.name == "Untitled0.ipynb" and 'prev_path = f"{LATEST}/players.json"' in source:
            source = source.replace(
                'prev_path = f"{LATEST}/players.json"',
                f'prev_path = {scope["PREVIOUS_PLAYERS_PATH"]!r}' if scope.get("PREVIOUS_PLAYERS_PATH") else 'prev_path = ""',
            )
        if path.name == "Untitled0.ipynb" and 'assert len(df_feat) == len(df_raw) == len(roles)' in source:
            # FotMob can omit a rating for a player who still has other statistics.
            # Keep them in the raw source but exclude unrated rows from rating-model CV.
            source = source.replace(
                'assert len(df_feat) == len(df_raw) == len(roles)',
                'valid_rating = df_feat["FotMob rating"].notna()\n'
                'df_feat = df_feat.loc[valid_rating].reset_index(drop=True)\n'
                'df_raw = df_raw.loc[valid_rating].reset_index(drop=True)\n'
                'roles = roles.loc[valid_rating].reset_index(drop=True)\n'
                'assert len(df_feat) == len(df_raw) == len(roles)',
            )
        if path.name == "Untitled0.ipynb" and 'reason = "goalkeeper" if is_gk else' in source:
            source = source.replace(
                'reason = "goalkeeper" if is_gk else ("minutes_below_threshold" if r["Minutes"] < MIN_MINUTES else "other")',
                'reason = ("goalkeeper" if is_gk else ("minutes_below_threshold" if r["Minutes"] < MIN_MINUTES else ("missing_rating" if pd.isna(r["FotMob rating"]) else "other")))',
            )
        if source.strip():
            exec(compile(source, f"{path.name}:cell-{number}", "exec"), scope)


def main() -> None:
    season = os.environ.get("SEASON", "2026-27")
    matchday = int(os.environ.get("MATCHDAY", "9"))
    previous_players = find_previous_players(season, matchday)
    scope = {
        "__name__": "__main__",
        "__file__": str(ROOT / "scripts" / "refresh_data.py"),
        "os": os,
        "display": lambda *args, **kwargs: None,
        "PREVIOUS_PLAYERS_PATH": str(previous_players) if previous_players else None,
    }
    if os.environ.get("SKIP_SCRAPE") != "1":
        # Run the exact FotMob fetch code from the source scraping notebook.
        scraper = ROOT / "scrap_data" / "scrap.ipynb"
        scraper_source = next(notebook_cells(scraper))
        exec(compile(prepare_source(scraper_source), f"{scraper.name}:fetch", "exec"), scope)
        raw_path = ROOT / "scrap_data" / "fotmob_players.csv"
        scope["df"].to_csv(raw_path, index=False, encoding="utf-8-sig")
        print(f"Saved {len(scope['df'])} source rows to {raw_path.relative_to(ROOT)}")
    else:
        print("Using the previously fetched raw FotMob snapshot.")

    # Rebuild the same artifacts from the existing Colab pipeline in dependency order.
    for notebook_name in (
        "02_data_cleaning.ipynb",
        "04_feature_engineering.ipynb",
        "06_clustering.ipynb",
        "Untitled0.ipynb",
    ):
        run_notebook(ROOT / "notebooks" / notebook_name, scope)
        if notebook_name == "06_clustering.ipynb":
            align_cluster_roles(previous_players)

    print("Data refresh completed; latest JSON is ready in data/latest.")


if __name__ == "__main__":
    main()
