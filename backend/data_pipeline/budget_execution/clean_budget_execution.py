"""Clean DRC budget execution figures (one-time).

Source workbook
    raw_budget_execution.xlsx
    Sheet used: "Orginal data" (spelling as in the file). The "FAST Insights"
    sheet is notes/formulas only and is not read.

What this script does
    - Drops the empty leading column, the two header rows, and the source
      footnote row.
    - Parses YEAR; flags 2026 as provisional (label is
      "2026 (Provisional situation at the end of March)").
    - Keeps forecast/execution amounts as they appear on the Original tab
      (Congolese francs).
    - Parses percentage cells as they appear on the Original tab
      (French decimal comma, trailing %), stored as 0–1 rates.
      Rates are NOT recomputed from the amount columns.

Run from anywhere:
    python backend/data_pipeline/budget_execution/clean_budget_execution.py

The cleaned CSV is written to backend/data, which is what the DRC FAST dashboard reads.
"""

import sys
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
_PIPELINE_DIR = HERE.parent
if str(_PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(_PIPELINE_DIR))

from shared_utils.config_loader import get_dashboard_data_dir  # noqa: E402

RAW_PATH = HERE / "raw_budget_execution.xlsx"
OUT_PATH = get_dashboard_data_dir() / "clean_budget_execution.csv"
SHEET = "Orginal data"

# Original-tab header row (0-based Excel rows 3–4) maps to these names.
# Order matches the table left to right after YEAR.
COLUMNS = [
    "year",
    "is_provisional",
    "overall_forecast",
    "overall_execution",
    "overall_exec_rate",
    "health_admin_forecast",
    "health_admin_share_of_budget",
    "health_admin_execution",
    "health_admin_exec_rate",
    "health_admin_share_of_execution",
    "health_function_forecast",
    "health_function_share_of_budget",
    "health_function_execution",
    "health_function_exec_rate",
    "health_function_share_of_execution",
]

# Percent columns in the 14-column data block (0-based within that block).
PCT_IDX = {3, 5, 7, 8, 10, 12, 13}


def parse_presented_pct(val):
    """Turn '10,8%' / '102,40%' into 0.108 / 1.024. Do not recompute."""
    if pd.isna(val):
        return pd.NA
    text = str(val).strip().replace("%", "").replace(" ", "").replace(",", ".")
    if text == "":
        return pd.NA
    return round(float(text) / 100.0, 4)


def main() -> None:
    raw = pd.read_excel(RAW_PATH, sheet_name=SHEET, header=None)
    # Rows 5–28 are years 2026 … 2003; col 0 is empty; cols 1–14 are the table.
    block = raw.iloc[5:29, 1:15].copy()
    block.columns = range(14)

    year_raw = block[0]
    is_provisional = year_raw.astype(str).str.contains("Provisional", case=False, na=False)
    year = year_raw.astype(str).str.extract(r"(\d{4})", expand=False).astype(int)

    values = []
    for i in range(1, 14):
        if i in PCT_IDX:
            values.append(block[i].map(parse_presented_pct))
        else:
            values.append(pd.to_numeric(block[i], errors="coerce"))

    out = pd.concat([year.rename("year"), is_provisional.rename("is_provisional"), *values], axis=1)
    out.columns = COLUMNS
    out = out.sort_values("year").reset_index(drop=True)
    out.to_csv(OUT_PATH, index=False)
    print(f"Wrote {len(out)} rows -> {OUT_PATH}")


if __name__ == "__main__":
    main()
