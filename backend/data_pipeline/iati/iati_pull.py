"""IATI transaction pull for one recipient country.

Reads the public IATI datastore search API. Keeps health-sector transactions
dated on or after 1 January 2024. A line whose value for the DRC is zero is
left out. Each remaining grant also keeps its earlier transactions, so a
timeline can compare the whole commitment with the whole outflow. A grant
whose only line in that period is zero does not keep its earlier lines.

A publisher total for money going out is disbursements plus expenditures.
Incoming funds and commitments stay in the file and out of that total.
A transfer from a donor to an implementer is kept on both sides when both
publish it. The provider activity id is noted on the incoming fund.

Lines reported in another currency are converted to USD with the European
Central Bank reference rate, averaged over the month of the transaction.
The original amount and currency stay on the line.

The dashboard is rebuilt separately by scripts/build_dashboard.py.
"""

from __future__ import annotations

import argparse
import calendar
import html
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime
from pathlib import Path

import pandas as pd

_PIPELINE_DIR = Path(__file__).resolve().parents[1]
if str(_PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(_PIPELINE_DIR))

from iati.health_sectors import (  # noqa: E402
    ACTIVITY_STATUS_NAMES,
    BROAD_HEALTH_CATEGORY,
    HEALTH_SECTORS,
    TRANSACTION_TYPE_NAMES,
)
from shared_utils.config_loader import get_final_products_dir  # noqa: E402

# A subscription key is required. Set IATI_DSS_KEY. Do not store the key here.
DATASTORE_URL = "https://api.iatistandard.org/datastore/transaction/select"
TRANSACTION_START = date(2024, 1, 1)
HISTORY_BATCH = 40
PAGE_SIZE = 1000
# The subscription allows one call per second and 500 calls per day.
CALL_GAP = 1.1
DAILY_CALL_BUDGET = 450

FIELDS = [
    "id",
    "iati_identifier",
    "title_narrative",
    "description_narrative",
    "reporting_org_ref",
    "reporting_org_narrative",
    "provider_org_ref",
    "provider_org_narrative",
    "transaction_provider_org_ref",
    "transaction_provider_org_narrative",
    "transaction_provider_org_provider_activity_id",
    "transaction_receiver_org_ref",
    "transaction_receiver_org_narrative",
    "transaction_receiver_org_receiver_activity_id",
    "participating_org_ref",
    "participating_org_narrative",
    "participating_org_role",
    "sector_code",
    "sector_vocabulary",
    "sector_percentage",
    "sector_narrative",
    "recipient_country_code",
    "recipient_country_percentage",
    "recipient_region_code",
    "recipient_region_percentage",
    "transaction_recipient_country_code",
    "transaction_recipient_country_percentage",
    "transaction_recipient_region_code",
    "transaction_value",
    "transaction_value_currency",
    "transaction_value_value_date",
    "transaction_transaction_type_code",
    "transaction_transaction_date_iso_date",
    "transaction_description_narrative",
    "default_currency",
    "default_finance_type",
    "transaction_finance_type_code",
    "activity_status_code",
    "activity_date_type",
    "activity_date_iso_date",
    "hierarchy",
    "last_updated_datetime",
]

COLUMNS = [
    "transaction_date",
    "transaction_type_code",
    "transaction_type_name",
    "transaction_value",
    "currency",
    "value_date",
    "value_for_drc",
    "drc_percentage",
    "drc_share_basis",
    "usd_rate",
    "usd_rate_month",
    "usd_rate_source",
    "value_usd",
    "value_for_drc_usd",
    "iati_identifier",
    "activity_title",
    "activity_description",
    "transaction_description",
    "reporting_org_ref",
    "donor_name",
    "provider_org_ref",
    "provider_org_name",
    "provider_activity_id",
    "receiver_org_ref",
    "receiver_org_name",
    "receiver_activity_id",
    "funding_org",
    "implementing_org",
    "health_sector_codes",
    "health_sector_names",
    "health_sector_percentages",
    "all_sector_codes",
    "recipient_countries",
    "recipient_regions",
    "activity_status",
    "activity_start",
    "activity_end",
    "hierarchy",
    "last_updated",
    "record_source",
    "finance_type_code",
    "finance_type_name",
    "datastore_id",
    "in_publisher_outflow",
    "in_net_aid_flow",
    "net_flow_note",
]

# Disbursement (3) is a transfer onward. Expenditure (4) is the publisher's
# own spending. Incoming funds (1) and commitments (2) are not outflow.
_OUTFLOW_TYPES = {"3", "4"}

FINANCE_TYPE_NAMES = {
    "110": "Grant",
    "410": "Aid loan",
    "421": "Loan, excluding debt reorganisation",
    "510": "Common equity",
}


def _as_list(value) -> list:
    if value is None:
        return []
    if isinstance(value, list):
        return value
    return [value]


def _pieces(value) -> list[str]:
    parts = []
    for item in _as_list(value):
        piece = html.unescape(str(item)).replace("\r", " ").replace("\n", " ").strip()
        if piece and piece not in parts:
            parts.append(piece)
    return parts


def _text(value) -> str:
    return " | ".join(_pieces(value))


def _code(value) -> str:
    text = _text(value).strip()
    if text.endswith(".0"):
        text = text[:-2]
    return text


def _first(value) -> str:
    parts = _pieces(value)
    return parts[0] if parts else ""


def _iso_day(value) -> str:
    text = _text(value)
    if not text:
        return ""
    return text[:10]


def _number(value):
    items = _as_list(value)
    if not items or items[0] in ("", None):
        return None
    return float(items[0])


def _paired(codes, values) -> str:
    parts = []
    codes = _as_list(codes)
    values = _as_list(values)
    for index, code in enumerate(codes):
        share = values[index] if index < len(values) else ""
        share_text = "" if share in ("", None) else f"{share:g}" if isinstance(share, float) else str(share)
        parts.append(f"{code}:{share_text}" if share_text else str(code))
    return " | ".join(parts)


def _orgs_for_role(doc: dict, role: str) -> str:
    roles = [str(item) for item in _as_list(doc.get("participating_org_role"))]
    names = _as_list(doc.get("participating_org_narrative"))
    refs = _as_list(doc.get("participating_org_ref"))
    picked = []
    for index, item_role in enumerate(roles):
        if item_role != role:
            continue
        name = str(names[index]).strip() if index < len(names) and names[index] else ""
        ref = str(refs[index]).strip() if index < len(refs) and refs[index] else ""
        label = name or ref
        if label and label not in picked:
            picked.append(label)
    return " | ".join(picked)


def _activity_bound(doc: dict, actual_type: str, planned_type: str) -> str:
    types = [str(item) for item in _as_list(doc.get("activity_date_type"))]
    dates = _as_list(doc.get("activity_date_iso_date"))
    found = {}
    for index, date_type in enumerate(types):
        if index < len(dates):
            found[date_type] = _iso_day(dates[index])
    return found.get(actual_type) or found.get(planned_type) or ""


def _health_hits(doc: dict) -> list[tuple[str, str, str]]:
    codes = [str(item) for item in _as_list(doc.get("sector_code"))]
    vocabs = [str(item) for item in _as_list(doc.get("sector_vocabulary"))]
    percentages = _as_list(doc.get("sector_percentage"))
    hits = []
    seen = set()
    for index, code in enumerate(codes):
        vocab = vocabs[index] if index < len(vocabs) else "1"
        if vocab == "1" and code in HEALTH_SECTORS:
            name = HEALTH_SECTORS[code]
        elif vocab == "2" and code in BROAD_HEALTH_CATEGORY:
            name = BROAD_HEALTH_CATEGORY[code]
        else:
            continue
        if code in seen:
            continue
        seen.add(code)
        share = percentages[index] if index < len(percentages) else ""
        share_text = "" if share in ("", None) else f"{float(share):g}"
        hits.append((code, name, share_text))
    return hits


def _drc_share(doc: dict, country_code: str) -> tuple[float | None, str] | None:
    """Return the DRC percentage and why, or None when the line is not DRC."""
    transaction_countries = [str(item) for item in _as_list(doc.get("transaction_recipient_country_code"))]
    transaction_shares = _as_list(doc.get("transaction_recipient_country_percentage"))
    if transaction_countries:
        if country_code not in transaction_countries:
            return None
        index = transaction_countries.index(country_code)
        if index < len(transaction_shares) and transaction_shares[index] not in ("", None):
            return float(transaction_shares[index]), "transaction_country"
        if len(transaction_countries) == 1:
            return 100.0, "transaction_country"
        return None, "transaction_country_unspecified"

    countries = [str(item) for item in _as_list(doc.get("recipient_country_code"))]
    shares = _as_list(doc.get("recipient_country_percentage"))
    if country_code not in countries:
        return None
    index = countries.index(country_code)
    if index < len(shares) and shares[index] not in ("", None):
        return float(shares[index]), "activity_percentage"
    if len(countries) == 1:
        return 100.0, "activity_percentage"
    return None, "activity_country_unspecified"


def _scope(country_code: str) -> str:
    codes = " OR ".join([*HEALTH_SECTORS.keys(), *BROAD_HEALTH_CATEGORY.keys()])
    return (
        f"(recipient_country_code:{country_code} OR "
        f"transaction_recipient_country_code:{country_code}) AND "
        f"sector_code:({codes})"
    )


def _query(country_code: str) -> str:
    start = TRANSACTION_START.isoformat() + "T00:00:00Z"
    return f"{_scope(country_code)} AND transaction_transaction_date_iso_date:[{start} TO *]"


def _solr_quote(value: str) -> str:
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


def _history_query(country_code: str, identifiers: list[str]) -> str:
    quoted = " OR ".join(_solr_quote(item) for item in identifiers)
    end = TRANSACTION_START.isoformat() + "T00:00:00Z"
    return (
        f"{_scope(country_code)} AND iati_identifier:({quoted}) AND "
        f"transaction_transaction_date_iso_date:[* TO {end}}}"
    )


def _datastore_key() -> str:
    key = os.environ.get("IATI_DSS_KEY", "").strip()
    if not key:
        raise RuntimeError("Set IATI_DSS_KEY to an IATI datastore subscription key.")
    return key


_CALLS = 0
_LAST_CALL = 0.0


def _fetch_page(query: str, cursor_mark: str, *, allow_retry: bool = True) -> dict:
    global _CALLS, _LAST_CALL
    if _CALLS >= DAILY_CALL_BUDGET:
        raise RuntimeError(
            f"Stopped at {_CALLS} datastore calls so the daily limit of 500 is not used up."
        )
    wait = CALL_GAP - (time.monotonic() - _LAST_CALL)
    if _LAST_CALL and wait > 0:
        time.sleep(wait)
    params = {
        "q": query,
        "rows": str(PAGE_SIZE),
        "wt": "json",
        "fl": ",".join(FIELDS),
        "sort": "id asc",
        "cursorMark": cursor_mark,
    }
    url = DATASTORE_URL + "?" + urllib.parse.urlencode(params)
    request = urllib.request.Request(
        url,
        headers={
            "Ocp-Apim-Subscription-Key": _datastore_key(),
            "User-Agent": "FAST-IATI-pull",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        _CALLS += 1
        _LAST_CALL = time.monotonic()
        detail = exc.read().decode("utf-8", errors="replace")[:300]
        if exc.code == 429 and allow_retry:
            print(f"Datastore rate limit after {_CALLS} calls. Waiting 5 seconds for one retry.")
            time.sleep(5)
            return _fetch_page(query, cursor_mark, allow_retry=False)
        raise RuntimeError(f"Datastore returned {exc.code} after {_CALLS} calls. {detail}") from exc
    _CALLS += 1
    _LAST_CALL = time.monotonic()
    return payload


def _row(
    doc: dict,
    country_code: str,
    earliest: date | None = None,
    latest: date | None = None,
) -> dict | None:
    transaction_day = _iso_day(doc.get("transaction_transaction_date_iso_date"))
    floor = (earliest or TRANSACTION_START).isoformat()
    if not transaction_day or transaction_day < floor:
        return None
    if latest is not None and transaction_day >= latest.isoformat():
        return None
    hits = _health_hits(doc)
    if not hits:
        return None
    share = _drc_share(doc, country_code)
    if share is None:
        return None
    percentage, basis = share
    value = _number(doc.get("transaction_value"))
    value_for_country = None if value is None or percentage is None else round(value * percentage / 100.0, 2)
    if value_for_country == 0:
        return None
    type_code = _text(doc.get("transaction_transaction_type_code"))
    status_code = _text(doc.get("activity_status_code"))
    identifier = _text(doc.get("iati_identifier"))
    reporting_ref = _text(doc.get("reporting_org_ref"))
    currency = _text(doc.get("transaction_value_currency")) or _text(doc.get("default_currency"))
    finance_code = _code(doc.get("transaction_finance_type_code")) or _code(doc.get("default_finance_type"))
    return {
        "transaction_date": transaction_day,
        "transaction_type_code": type_code,
        "transaction_type_name": TRANSACTION_TYPE_NAMES.get(type_code, type_code),
        "transaction_value": value,
        "currency": currency,
        "value_date": _iso_day(doc.get("transaction_value_value_date")),
        "value_for_drc": value_for_country,
        "drc_percentage": percentage,
        "drc_share_basis": basis,
        "iati_identifier": identifier,
        "activity_title": _first(doc.get("title_narrative")),
        "activity_description": _text(doc.get("description_narrative")),
        "transaction_description": _text(doc.get("transaction_description_narrative")),
        "reporting_org_ref": reporting_ref,
        "donor_name": _first(doc.get("reporting_org_narrative")),
        "provider_org_ref": _text(doc.get("transaction_provider_org_ref")) or _text(doc.get("provider_org_ref")),
        "provider_org_name": _first(doc.get("transaction_provider_org_narrative")) or _first(doc.get("provider_org_narrative")),
        "provider_activity_id": _text(doc.get("transaction_provider_org_provider_activity_id")),
        "receiver_org_ref": _text(doc.get("transaction_receiver_org_ref")),
        "receiver_org_name": _first(doc.get("transaction_receiver_org_narrative")),
        "receiver_activity_id": _text(doc.get("transaction_receiver_org_receiver_activity_id")),
        "funding_org": _orgs_for_role(doc, "1"),
        "implementing_org": _orgs_for_role(doc, "4"),
        "health_sector_codes": " | ".join(code for code, _, _ in hits),
        "health_sector_names": " | ".join(name for _, name, _ in hits),
        "health_sector_percentages": " | ".join(share_text for _, _, share_text in hits),
        "all_sector_codes": _paired(doc.get("sector_code"), doc.get("sector_vocabulary")),
        "recipient_countries": _paired(doc.get("recipient_country_code"), doc.get("recipient_country_percentage")),
        "recipient_regions": _paired(doc.get("recipient_region_code"), doc.get("recipient_region_percentage")),
        "activity_status": ACTIVITY_STATUS_NAMES.get(status_code, status_code),
        "activity_start": _activity_bound(doc, "2", "1"),
        "activity_end": _activity_bound(doc, "4", "3"),
        "hierarchy": _text(doc.get("hierarchy")),
        "last_updated": _iso_day(doc.get("last_updated_datetime")),
        "record_source": "IATI",
        "finance_type_code": finance_code,
        "finance_type_name": FINANCE_TYPE_NAMES.get(finance_code, finance_code),
        "datastore_id": _text(doc.get("id")),
    }



def _activity_ids(value) -> list[str]:
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return []
    text = str(value).strip()
    if not text or text.lower() == "nan":
        return []
    return [part.strip() for part in text.split("|") if part.strip() and part.strip().lower() != "nan"]


def _apply_net_flow(frame: pd.DataFrame) -> pd.DataFrame:
    """Mark publisher outflow. Every transaction stays in the file.

    Outflow is disbursements plus expenditures. Incoming funds and
    commitments stay available for a flow view and are not added into that
    outflow. When an incoming fund cites an activity another publisher has
    already reported as a disbursement, the note says so and both lines stay.
    """
    if frame.empty:
        frame["in_publisher_outflow"] = pd.Series(dtype=str)
        frame["in_net_aid_flow"] = pd.Series(dtype=str)
        frame["net_flow_note"] = pd.Series(dtype=str)
        return frame

    disbursed_by: dict[str, set[str]] = {}
    for identifier, org, type_code in zip(
        frame["iati_identifier"], frame["reporting_org_ref"], frame["transaction_type_code"]
    ):
        if str(type_code) == "3":
            disbursed_by.setdefault(str(identifier), set()).add(str(org))

    incoming_matched: set[int] = set()
    for idx, type_code, org, provider_activity in zip(
        frame.index,
        frame["transaction_type_code"],
        frame["reporting_org_ref"],
        frame["provider_activity_id"],
    ):
        if str(type_code) != "1":
            continue
        receiver_org = str(org)
        for provider_id in _activity_ids(provider_activity):
            others = {item for item in disbursed_by.get(provider_id, set()) if item != receiver_org}
            if others:
                incoming_matched.add(idx)
                break

    outflow_flags = []
    net_flags = []
    notes = []
    for idx, type_code in zip(frame.index, frame["transaction_type_code"]):
        code = str(type_code)
        is_outflow = code in _OUTFLOW_TYPES
        if is_outflow:
            net = "Y"
            note = "Outflow: disbursement or expenditure."
        elif code == "1" and idx in incoming_matched:
            net = "N"
            note = (
                "Incoming fund. Another publisher has also reported this provider "
                "activity id as a disbursement. Both lines are kept."
            )
        elif code == "1":
            net = "N"
            note = "Incoming fund. A transfer in, not added to outflow."
        elif code == "2":
            net = "N"
            note = "Commitment. Not an outflow."
        elif code == "11":
            net = "N"
            note = "Incoming commitment. Not an outflow."
        else:
            net = "N"
            note = "Not an outflow."
        outflow_flags.append("Y" if is_outflow else "N")
        net_flags.append(net)
        notes.append(note)

    frame = frame.copy()
    frame["in_publisher_outflow"] = outflow_flags
    frame["in_net_aid_flow"] = net_flags
    frame["net_flow_note"] = notes
    return frame


# IMF SDR currency amounts in force since 1 August 2022. One XDR is this
# basket, valued here at the same monthly ECB rates as the other currencies.
_SDR_BASKET = {
    "USD": 0.57813,
    "EUR": 0.37379,
    "CNY": 1.0993,
    "JPY": 13.452,
    "GBP": 0.080870,
}


def _month_key(value) -> str:
    text = "" if value is None or (isinstance(value, float) and pd.isna(value)) else str(value).strip()
    if len(text) >= 7 and text[4] == "-" and text[:4].isdigit() and text[5:7].isdigit():
        return text[:7]
    return ""


def _fetch_json(url: str) -> dict:
    request = urllib.request.Request(
        url,
        headers={"User-Agent": "FAST-IATI-pull", "Accept": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=90) as response:
        return json.loads(response.read().decode("utf-8"))


def _frankfurter_monthly(currency: str, start_month: str, end_month: str) -> dict[str, float]:
    """USD per unit of currency, averaged over each month's ECB reference rates."""
    start = start_month + "-01"
    year, month = int(end_month[:4]), int(end_month[5:7])
    end = f"{end_month}-{calendar.monthrange(year, month)[1]:02d}"
    url = f"https://api.frankfurter.app/{start}..{end}?from={currency}&to=USD"
    payload = _fetch_json(url)
    buckets: dict[str, list[float]] = {}
    for day, item in (payload.get("rates") or {}).items():
        usd = item.get("USD")
        if usd is None:
            continue
        buckets.setdefault(str(day)[:7], []).append(float(usd))
    return {month_key: sum(samples) / len(samples) for month_key, samples in buckets.items() if samples}


def _sdr_monthly(component_rates: dict[str, dict[str, float]], months: set[str]) -> dict[str, float]:
    """USD per XDR from the IMF basket and the monthly ECB rates of its currencies."""
    rates = {}
    for month_key in months:
        total = _SDR_BASKET["USD"]
        complete = True
        for currency, amount in _SDR_BASKET.items():
            if currency == "USD":
                continue
            rate = component_rates.get(currency, {}).get(month_key)
            if rate is None:
                complete = False
                break
            total += amount * rate
        if complete:
            rates[month_key] = total
    return rates


def _drop_zero_lines(frame: pd.DataFrame) -> pd.DataFrame:
    """Drop a zero DRC line. Drop a grant whose lines from 2024 on are all zero.

    History is fetched only for grants that already have a non-zero line in
    the window. This still removes a line that converts to $0.00, and the
    earlier lines of a grant whose window lines are all zero.
    """
    if frame.empty:
        return frame
    native = pd.to_numeric(frame["value_for_drc"], errors="coerce")
    usd = pd.to_numeric(frame["value_for_drc_usd"], errors="coerce") if "value_for_drc_usd" in frame.columns else native
    zero = native.eq(0) | usd.eq(0)
    day = frame["transaction_date"].fillna("").astype(str).str.slice(0, 10)
    in_window = day.ge(TRANSACTION_START.isoformat())
    ident = frame["iati_identifier"].astype(str)
    zero_only = set(ident.loc[in_window]) - set(ident.loc[in_window & ~zero])
    return frame.loc[~(zero | ident.isin(zero_only))].copy()


def _converted(value, rate):
    if value is None or rate is None:
        return None
    if isinstance(value, float) and pd.isna(value):
        return None
    if isinstance(rate, float) and pd.isna(rate):
        return None
    return round(float(value) * float(rate), 2)


def _add_usd(frame: pd.DataFrame) -> pd.DataFrame:
    """Add the monthly USD rate and the converted amounts. Native amounts stay."""
    if frame.empty:
        frame["usd_rate"] = pd.Series(dtype=float)
        frame["usd_rate_month"] = pd.Series(dtype=str)
        frame["usd_rate_source"] = pd.Series(dtype=str)
        frame["value_usd"] = pd.Series(dtype=float)
        frame["value_for_drc_usd"] = pd.Series(dtype=float)
        return frame

    months = [_month_key(value) for value in frame["transaction_date"]]
    currencies = ["" if value is None or (isinstance(value, float) and pd.isna(value)) else str(value).strip() for value in frame["currency"]]
    needed: dict[str, set[str]] = {}
    for currency, month_key in zip(currencies, months):
        if currency and currency != "USD" and month_key:
            needed.setdefault(currency, set()).add(month_key)

    rates: dict[tuple[str, str], float] = {}
    sources: dict[str, str] = {"USD": "Reported in USD"}
    monthly_by_currency: dict[str, dict[str, float]] = {}
    fetch_list = sorted(needed)
    if "XDR" in needed:
        for component in _SDR_BASKET:
            if component != "USD" and component not in fetch_list:
                fetch_list.append(component)
    for currency in fetch_list:
        if currency == "XDR":
            continue
        month_keys = set(needed.get(currency, set()))
        if "XDR" in needed and currency in _SDR_BASKET:
            month_keys |= needed["XDR"]
        if not month_keys:
            continue
        start_month, end_month = min(month_keys), max(month_keys)
        try:
            monthly = _frankfurter_monthly(currency, start_month, end_month)
        except Exception as exc:
            monthly = {}
            print(f"WARNING: no USD rates for {currency}. Those lines stay unconverted. {exc}")
        monthly_by_currency[currency] = monthly
        if currency in needed:
            sources[currency] = "ECB monthly average (Frankfurter)"
            for month_key, rate in monthly.items():
                if month_key in needed[currency]:
                    rates[(currency, month_key)] = rate
            missing = sorted(needed[currency] - set(monthly))
            if missing:
                print(f"WARNING: {currency} has no USD rate for {', '.join(missing)}.")
    if "XDR" in needed:
        monthly = _sdr_monthly(monthly_by_currency, needed["XDR"])
        sources["XDR"] = "IMF SDR basket at ECB monthly rates"
        for month_key, rate in monthly.items():
            rates[("XDR", month_key)] = rate
        missing = sorted(needed["XDR"] - set(monthly))
        if missing:
            print(f"WARNING: XDR has no USD rate for {', '.join(missing)}.")

    usd_rates = []
    rate_months = []
    rate_sources = []
    values_usd = []
    drc_usd = []
    for currency, month_key, native, drc_value in zip(
        currencies, months, frame["transaction_value"], frame["value_for_drc"]
    ):
        if currency == "USD":
            rate = 1.0
            source = sources["USD"]
        else:
            rate = rates.get((currency, month_key))
            source = sources.get(currency, "") if rate is not None else ""
        usd_rates.append(None if rate is None else round(float(rate), 8))
        rate_months.append(month_key)
        rate_sources.append(source)
        values_usd.append(_converted(native, rate))
        drc_usd.append(_converted(drc_value, rate))

    frame = frame.copy()
    frame["usd_rate"] = usd_rates
    frame["usd_rate_month"] = rate_months
    frame["usd_rate_source"] = rate_sources
    frame["value_usd"] = values_usd
    frame["value_for_drc_usd"] = drc_usd
    converted = sum(rate is not None for rate in usd_rates)
    print(f"USD conversion: {converted} of {len(frame)} lines have a rate.")
    return frame


def _collect(
    query: str,
    country_code: str,
    earliest: date,
    label: str,
    latest: date | None = None,
) -> list[dict]:
    rows = []
    cursor = "*"
    pages = 0
    seen = 0
    while True:
        payload = _fetch_page(query, cursor)
        response = payload["response"]
        docs = response.get("docs") or []
        found = int(response.get("numFound") or 0)
        if pages == 0:
            pages_needed = max(1, (found + PAGE_SIZE - 1) // PAGE_SIZE) if found else 1
            print(
                f"{label}: datastore matches before the health and country-share checks: {found}. "
                f"About {pages_needed} calls. {_CALLS} calls used."
            )
            if _CALLS - 1 + pages_needed > DAILY_CALL_BUDGET:
                raise RuntimeError(
                    f"Stopped on {label}. Finishing it would pass {DAILY_CALL_BUDGET} calls."
                )
        if not docs:
            break
        for doc in docs:
            seen += 1
            row = _row(doc, country_code, earliest, latest)
            if row is not None:
                rows.append(row)
        pages += 1
        next_cursor = payload.get("nextCursorMark")
        print(f"{label} page {pages}: read {seen}, kept {len(rows)}. Calls used: {_CALLS}.")
        if not docs or not next_cursor or next_cursor == cursor or seen >= found:
            break
        cursor = next_cursor
    return rows


def run(country_code: str) -> Path:
    """Pull health transactions for one ISO country and write the CSV."""
    country_code = country_code.upper()
    print(
        f"IATI pull for {country_code}, transactions from {TRANSACTION_START.isoformat()}, "
        f"plus earlier lines for those grants. At most {DAILY_CALL_BUDGET} calls, "
        f"{CALL_GAP} seconds apart."
    )
    rows = _collect(_query(country_code), country_code, TRANSACTION_START, "Window")
    identifiers = sorted({
        row["iati_identifier"]
        for row in rows
        if row.get("iati_identifier")
    })
    print(f"Grants with a transaction on or after {TRANSACTION_START.isoformat()}: {len(identifiers)}.")
    history_floor = date(1900, 1, 1)
    for start in range(0, len(identifiers), HISTORY_BATCH):
        batch = identifiers[start:start + HISTORY_BATCH]
        label = f"History {start // HISTORY_BATCH + 1}"
        rows.extend(_collect(
            _history_query(country_code, batch),
            country_code,
            history_floor,
            label,
            TRANSACTION_START,
        ))
    earlier = sum(1 for row in rows if (row.get("transaction_date") or "") < TRANSACTION_START.isoformat())
    print(f"Earlier transactions kept for those grants: {earlier}. Datastore calls: {_CALLS}.")

    frame = pd.DataFrame(rows, columns=[name for name in COLUMNS if name not in {
        "in_publisher_outflow", "in_net_aid_flow", "net_flow_note",
    }])
    if not frame.empty:
        frame = frame.drop_duplicates(subset=["datastore_id"], keep="last")
        frame = frame.sort_values(
            ["donor_name", "iati_identifier", "transaction_date", "transaction_type_code"],
            kind="mergesort",
        )
    frame = _apply_net_flow(frame)
    frame = _add_usd(frame)
    frame = _drop_zero_lines(frame)
    frame = frame.reindex(columns=COLUMNS)
    if not frame.empty:
        matched = frame["net_flow_note"].str.startswith("Incoming fund. Another").sum()
        print(
            f"Trace: {matched} incoming funds cite a disbursement another publisher "
            f"already reported. Both lines are kept."
        )
    out = get_final_products_dir() / f"{country_code}_iati_transactions.csv"
    frame.to_csv(out, index=False)
    print(f"Wrote {len(frame)} transactions to {out}.")
    return out


def _country_codes(value: str) -> list[str]:
    codes = [part for part in value.upper().replace(" ", "").split(",") if part]
    if not codes or any(len(code) != 2 or not code.isalpha() for code in codes):
        raise SystemExit("--countries must be two-letter ISO codes. Default is CD (DRC).")
    return codes


def main(argv: list[str] | None = None) -> None:
    """Pull one or more countries. The default country is CD."""
    parser = argparse.ArgumentParser(
        description=(
            "Pull IATI health transactions from 2024 onward, and the earlier "
            "transactions of those grants."
        ),
    )
    parser.add_argument(
        "country",
        nargs="?",
        help="One ISO alpha-2 code. Default: CD (DRC).",
    )
    parser.add_argument(
        "--countries",
        help="ISO alpha-2 codes, comma-separated. Default: CD (DRC).",
    )
    args = parser.parse_args(argv)
    countries = _country_codes(args.countries or args.country or "CD")
    from shared_utils.pipeline_logger import setup_pipeline_logger

    logger = setup_pipeline_logger("iati_pull")
    logger.info("Pulling IATI for %s", ", ".join(countries))
    for country in countries:
        run(country)


if __name__ == "__main__":
    main()
