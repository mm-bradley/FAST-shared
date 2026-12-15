# Financial Advisory Strategy Taskforce (FAST)

FAST DRC is a health-funding dashboard for the Democratic Republic of the Congo. The page is the static site in `dashboard/`. Donor Funding is built from IATI health transactions. Domestic Financing and Cost-Effectiveness use their own tables.

## Repository

```
FAST/
├── README.md
├── requirements.txt         # Python 3.10 through 3.13
├── backend/
│   ├── config/
│   │   └── config.yaml
│   ├── data/
│   │   ├── impact_metrics.csv
│   │   ├── ce_metrics_adj.csv
│   │   └── clean_budget_execution.csv
│   └── data_pipeline/
│       ├── iati/                  # datastore pull and health sectors
│       ├── budget_execution/
│       ├── shared_utils/
│       └── outputs/
│           ├── final_products/    # {ISO}_iati_transactions.csv (gitignored)
│           └── logs/
├── dashboard/
│   ├── index.html
│   ├── styles.css
│   ├── app.js
│   ├── i18n.js
│   └── data.js                    # written by scripts/build_dashboard.py
└── scripts/
    ├── run_backend.py
    └── build_dashboard.py
```

## Definitions

A commitment is an IATI transaction of type 2: a firm written obligation for a specified amount. Gross commitments add every such line, so a commitment that another organisation recommits is counted for both. The commitments on the page count that recommitted part once, for the organisation that recommitted it, and the first organisation keeps the rest. A disbursement is type 3. An expenditure is type 4. Gross outflow is every disbursement and every expenditure. Outflow, the figure on the charts, is gross outflow less a disbursement to an organisation that reports its own outflow. Incoming funds, type 1, stay in the extract and are not added to either outflow. Execution is expenditure by the DRC government against its health allocation, and it appears only on Domestic Financing. Active commitments are the once-counted total on activities whose published dates include the day being measured. The grant timeline sums the commitment lines the selected donor reported on each activity, including transactions before 2024, and does not apply the recommitment adjustment.

The year is the calendar year of the transaction date. The 2026 series is partial. Its end date is the latest transaction date stored in `data.js`. Health areas are groupings of OECD DAC purpose codes. The glossary on the home page states the transaction types and the codes in each area.

World Bank amounts are IATI lines only. Core loans are donor code `44000`. Trust-fund grants are donor code `XI-IATI-WBTF`. Gates amounts are IATI lines as well. Every Gates line carries a DAC sector code, so the pull does not download the Gates committed-grants file.

## Refresh

```powershell
python scripts/run_backend.py
```

The default run is country `CD`.

The IATI pull writes `backend/data_pipeline/outputs/final_products/CD_iati_transactions.csv`. It requires an API key. Create a free account at [https://developer.iatistandard.org/](https://developer.iatistandard.org/) and set the primary key in the environment variable `IATI_DSS_KEY` before the pull. The pull waits 1.1 seconds between calls and stops at 450, inside a limit of one call per second and 500 calls per day. It keeps health-sector transactions dated on or after 1 January 2024 and applies the DRC share. Each of those grants also keeps its earlier transactions. The yearly charts sum 2024–2026. The donor timeline shows up to twelve grants and uses each grant’s reported commitment, plus its outflow after a pass-through disbursement is removed. A transfer reported by both the donor and the implementer remains in the file. Amounts in another currency are also stored in USD. `value_usd` and `value_for_drc_usd` use the monthly average of the European Central Bank reference rate. Special drawing rights use the IMF SDR basket at those rates.

`impact_metrics.csv` and `ce_metrics_adj.csv` are edited in `backend/data/`. When the Ministry workbook changes, the budget cleaner writes `clean_budget_execution.csv` to that folder.

Rebuild the page after an IATI pull or an edit to those tables:

```powershell
py -3.13 scripts/build_dashboard.py
```

## Data flow

1. `scripts/run_backend.py` runs `backend/data_pipeline/iati/iati_pull.py`.
2. The IATI pull reads the datastore and `health_sectors.py`.
3. The budget cleaner writes `clean_budget_execution.csv`.
4. `build_dashboard.py` writes `dashboard/data.js`. Funding figures come from the IATI extract. Domestic financing and cost-effectiveness come from `backend/data/`.

The pull defaults to country `CD`. Pass `--countries` with another ISO code to pull a different country. The dashboard itself remains the DRC page.

## Data policy

| Asset | In git |
|---|---|
| IATI extract | No |
| Ministry workbook (`.xlsx`) | No |
| `impact_metrics.csv`, `ce_metrics_adj.csv`, `clean_budget_execution.csv` | Yes |
| Pipeline logs | No |
| Local notes (`docs/`, `ROADMAP.md`) | No |

## Setup

The IATI pull and `build_dashboard.py` run on Python 3.10, 3.11, 3.12, or 3.13, on the interpreter that has pandas and pyyaml installed. `python` below must be one of those versions.

```powershell
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
```

## Local preview

```powershell
.venv\Scripts\python scripts/build_dashboard.py
cd dashboard
python -m http.server 8000
```

Open `http://127.0.0.1:8000`. The funding charts load Plotly from the CDN, so the browser needs a network connection.

## Scheduled refresh

`.github/workflows/refresh-iati.yml` runs the IATI pull and rebuilds `dashboard/data.js` at 06:00 Kinshasa time on the first day of each month. It can also be started by hand from the Actions tab. The run reads `IATI_DSS_KEY` from the repository’s Actions secrets and commits `dashboard/data.js` and `dashboard/index.html` when they change. `data.js` is the compiled series, assigned to `window.FAST_DATA`. Vercel serves the `dashboard/` folder and does not read the IATI extract. The domestic and cost-effectiveness tables are already in the repository. The same build copies them into `data.js`. The header reads “Updated” from the date the extract was written. “Figures are current through” and the health-area comparison use the latest transaction date. Both dates are rewritten by `build_dashboard.py`. A Vercel project linked to this repository should use `dashboard` as its root directory. The push deploys the page.

Paths and the source list are in `backend/config/config.yaml`. Scripts load them through `shared_utils/config_loader.py`.
