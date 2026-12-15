#!/usr/bin/env python3
"""Pull IATI health transactions for the FAST dashboard."""

from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
IATI_PULL = REPO_ROOT / "backend" / "data_pipeline" / "iati" / "iati_pull.py"


def main() -> None:
    parser = argparse.ArgumentParser(
        description=(
            "Pull IATI health transactions from 2024 onward, and the earlier "
            "transactions of those grants."
        ),
    )
    parser.add_argument(
        "--countries",
        default="CD",
        help="ISO alpha-2 codes, comma-separated. Default: CD (DRC).",
    )
    args = parser.parse_args()
    if not IATI_PULL.is_file():
        raise SystemExit(f"IATI pull not found: {IATI_PULL}")
    countries = args.countries.upper().replace(" ", "")
    command = [sys.executable, str(IATI_PULL), "--countries", countries]
    print(f"\n>>> Running {IATI_PULL.relative_to(REPO_ROOT)}")
    print(f">>> Args: ['--countries', '{countries}']")
    result = subprocess.run(command, cwd=REPO_ROOT, text=True)
    raise SystemExit(result.returncode)


if __name__ == "__main__":
    main()
