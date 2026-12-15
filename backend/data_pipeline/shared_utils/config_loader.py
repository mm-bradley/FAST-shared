"""Load FAST config and resolve repo-relative paths."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml

CONFIG_REL_PATH = Path("backend") / "config" / "config.yaml"


def find_repo_root(start: Path | None = None) -> Path:
    """Walk up from *start* (or this file) until backend/config/config.yaml is found."""
    anchor = (start or Path(__file__)).resolve()
    for candidate in (anchor, *anchor.parents):
        if (candidate / CONFIG_REL_PATH).is_file():
            return candidate
    raise FileNotFoundError(
        f"Could not locate repo root (expected {CONFIG_REL_PATH} in an ancestor directory)."
    )


@lru_cache(maxsize=1)
def load_config() -> dict[str, Any]:
    repo_root = find_repo_root()
    config_path = repo_root / CONFIG_REL_PATH
    with config_path.open(encoding="utf-8") as fh:
        return yaml.safe_load(fh)


def get_repo_root() -> Path:
    return find_repo_root()


def _resolve_repo_path(relative: str) -> Path:
    return (get_repo_root() / relative).resolve()


def get_final_products_dir() -> Path:
    path = _resolve_repo_path(load_config()["paths"]["final_products_dir"])
    path.mkdir(parents=True, exist_ok=True)
    return path


def get_logs_dir() -> Path:
    path = _resolve_repo_path(load_config()["paths"]["logs_dir"])
    path.mkdir(parents=True, exist_ok=True)
    return path


def get_dashboard_data_dir() -> Path:
    """Cost-effectiveness, impact, and budget tables. Edit the manual files here."""
    path = _resolve_repo_path(load_config()["paths"]["dashboard_data_dir"])
    path.mkdir(parents=True, exist_ok=True)
    return path
