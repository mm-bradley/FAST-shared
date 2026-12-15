"""Write dashboard/data.js from the IATI extract and the domestic and cost-effectiveness tables.

Funding charts use value_for_drc_usd. A line of $0 for the DRC is left out, and a
grant whose only line from 2024 on is $0 is left out with its earlier lines.
Domestic financing keeps completed years through 2025.
"""

from __future__ import annotations

import calendar
import json
import re
from datetime import datetime
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
IATI = ROOT / "backend" / "data_pipeline" / "outputs" / "final_products" / "CD_iati_transactions.csv"
DATA = ROOT / "backend" / "data"
OUT = ROOT / "dashboard" / "data.js"
YEARS = ["2024", "2025", "2026"]

HEALTH_GROUPS = [
    ("Health systems", {"12110", "12181", "12191", "12196", "12230", "12261", "12281", "13010", "13081", "13096"}),
    ("Nutrition", {"12240"}),
    ("Infectious disease control", {"12250"}),
    ("Malaria", {"12262"}),
    ("HIV and other STIs", {"13040", "16064"}),
    ("Reproductive health", {"13020", "13030"}),
    ("Tuberculosis", {"12263"}),
    ("Basic health care", {"12220"}),
    ("NCDs and mental health", {"12310", "12320", "12330", "12340", "12350", "12382"}),
]

SHORT = {
    "The Global Fund to Fight AIDS, Tuberculosis and Malaria": "Global Fund",
    "World Health Organization": "WHO",
    "United Nations Development Programme": "UNDP",
    "United Nations Office for Project Services (UNOPS)": "UNOPS",
    "United Nations Population Fund": "UNFPA",
    "European Commission - Directorate-General for International Partnerships": "European Commission",
    "Foreign Affairs, Trade and Development Canada (DFATD)": "Canada",
    "UK - Foreign, Commonwealth Development Office (FCDO)": "FCDO",
    "Bundesministerium für wirtschaftliche Zusammenarbeit und Entwicklung (BMZ)": "BMZ",
    "Gates Foundation": "Gates Foundation",
    "World Bank Trust Funds": "World Bank trust funds",
    "UNICEF (FOR GR ALLOCATIONS ONLY)": "UNICEF allocations",
    "Democratic Republic of the Congo": "DRC government",
    "United States Fund for UNICEF": "US Fund for UNICEF",
    "Bureau for Humanitarian Assistance": "USAID BHA",
    "European Commission / ECHO": "ECHO",
    "European Investment Bank": "EIB",
}


_PRESERVE_TARGETS = {"Direct spending", "Ministry of Health", "Provincial divisions"}

# A single country's government or public agency. The identifier is the
# reporting-org or provider-org reference. The United States does not publish
# its own activities here; USAID, BHA, State, and CDC appear as the provider.
_BILATERAL = {
    "DE-1": "Germany",
    "CA-3": "Canada",
    "XM-DAC-301-2": "Canada",
    "GB-GOV-1": "United Kingdom",
    "BE-BCE_KBO-0264814354": "Belgium",
    "XM-DAC-2-10": "Belgium",
    "KR-GOV-010": "Korea",
    "FR-3": "France",
    "CH-4": "Switzerland",
    "NO-BRC-971277882": "Norway",
    "XM-DAC-7": "Netherlands",
    "NL-KVK-27378529": "Netherlands",
    "XM-OCHA-HPC6770": "Saudi Arabia",
    "US-GOV-1": "United States",
    "US-USAGOV": "United States",
    "XM-DAC-302": "United States",
}
_US_PROVIDER_NAMES = {
    "bureau for humanitarian assistance": "United States",
    "centers for disease control and prevention (cdc), united states of america": "United States",
    "usa (state) af": "United States",
    "usa (state) dhr": "United States",
    "usa (state) ghsd": "United States",
    "usa usaid": "United States",
    "usaid united states agency for international development": "United States",
    "usaid/food for peace": "United States",
    "united states agency for international development (usaid)": "United States",
    "united states of america": "United States",
    "usa cdc": "United States",
}


def _provincial_health(text: str) -> bool:
    """A provincial health division, not a provincial office of another ministry."""
    upper = text.upper().replace("É", "E").replace("È", "E").replace("Ê", "E")
    if any(skip in upper for skip in (
        "AFFAIRES SOCIALES", "JEUNESSE", "JUSTICE", "INTERIEUR",
        "DEVELOPPEMENT RURAL", "EPSP", "EPST", "COMMUNICATION", "EDUCATION",
    )):
        return False
    if "INSPECTION MEDICALE PROV" in upper or "INSPECTION PROVINCIALE DE SANTE" in upper:
        return True
    health = "SANTE" in upper
    division = (
        "DIVISION PROVINCIALE" in upper
        or "DIVISION PROVINCIAL" in upper
        or "DIVISION PROV " in upper
    )
    if division and health:
        return True
    tokens = upper.replace("/", " ").replace("-", " ").replace(",", " ").split()
    return "DPS" in tokens and health


_PROVINCES = (
    ("KASAI CENTRAL", "Kasaï-Central"),
    ("KASAI ORIENTAL", "Kasaï-Oriental"),
    ("HAUT KATANGA", "Haut-Katanga"),
    ("HAUT LOMAMI", "Haut-Lomami"),
    ("HAUT UELE", "Haut-Uélé"),
    ("BAS UELE", "Bas-Uélé"),
    ("NORD KIVU", "Nord-Kivu"),
    ("SUD KIVU", "Sud-Kivu"),
    ("NORD UBANGI", "Nord-Ubangi"),
    ("SUD UBANGI", "Sud-Ubangi"),
    ("MAI NDOMBE", "Mai-Ndombe"),
    ("KONGO CENTRAL", "Kongo Central"),
    ("KINSHASA", "Kinshasa"),
    ("TANGANYIKA", "Tanganyika"),
    ("TSHOPO", "Tshopo"),
    ("SANKURU", "Sankuru"),
    ("ITURI", "Ituri"),
    ("MANIEMA", "Maniema"),
    ("KWANGO", "Kwango"),
    ("KWILU", "Kwilu"),
    ("KASAI", "Kasaï"),
    ("LOMAMI", "Lomami"),
    ("EQUATEUR", "Équateur"),
    ("TSHUAPA", "Tshuapa"),
    ("MONGALA", "Mongala"),
    ("LUALABA", "Lualaba"),
)


def _provincial_label(text: str) -> str:
    """Short hover name for a provincial health division or inspection."""
    upper = text.upper().replace("É", "E").replace("È", "E").replace("Ê", "E").replace("-", " ")
    province = next((label for token, label in _PROVINCES if token in upper), "")
    if not province:
        return text
    tokens = upper.replace("/", " ").replace(",", " ").split()
    if "INSPECTION" in tokens and "DPS" not in tokens and "DIVISION" not in tokens:
        return f"Provincial Health Inspection, {province}"
    return f"DPS, {province}"


def _flow_target(raw) -> tuple[str, str]:
    """Flow node for a disbursement receiver, and the hover line inside that node."""
    if raw is None or (isinstance(raw, float) and pd.isna(raw)):
        return "Partner not named", ""
    text = str(raw).strip()
    if not text or text.lower() == "nan":
        return "Partner not named", ""
    upper = text.upper()
    if _provincial_health(text):
        return "Provincial divisions", _provincial_label(text)
    if "PRONANUT" in upper or "NUTRITION PROGRAM" in upper:
        return "Ministry of Health", "PRONANUT"
    if "PROGRAMME ELARGI" in upper:
        return "Ministry of Health", "Immunisation programme"
    if "CHOLERA" in upper and "PROGRAMME" in upper:
        return "Ministry of Health", "Cholera programme"
    if "PNSA" in upper or "SANTE DES ADOLESCENTS" in upper:
        return "Ministry of Health", "Adolescent health programme"
    if "SANTE REPRODUCTION" in upper:
        return "Ministry of Health", "Reproductive health programme"
    if "PNLS" in upper and "MINISTERE DE LA SANTE" in upper:
        return "Ministry of Health", "PNLS"
    if text.lower().startswith("ministry of public health") or "MINISTERE DE LA SANTE" in upper:
        return "Ministry of Health", "Ministry of Health"
    return _label(text), ""


def _org(raw, fallback: str) -> str:
    if raw is None or (isinstance(raw, float) and pd.isna(raw)):
        text = ""
    else:
        text = str(raw).strip()
    if not text or text.lower() == "nan":
        return fallback
    return text


def _reporters(frame: pd.DataFrame) -> set[str]:
    """Organisations that report their own disbursement or expenditure."""
    return _publishers_reporting(frame, ["3", "4"], positive=True)


def _commitment_reporters(frame: pd.DataFrame) -> set[str]:
    """Organisations that report their own outgoing commitment."""
    return _publishers_reporting(frame, ["2"], positive=False)


def _publishers_reporting(frame: pd.DataFrame, codes: list[str], positive: bool) -> set[str]:
    kind = frame["transaction_type_code"].astype(str)
    values = frame["value_for_drc_usd"]
    part = frame[kind.isin(codes) & values.notna() & (values > 0 if positive else values != 0)]
    names = set()
    for name in part["publisher"].dropna():
        text = str(name).strip()
        if text and text.lower() != "nan":
            names.add(text)
    return names


def _receiver_reporter(name, reporters: set[str]) -> str:
    """The reporting organisation named as receiver, when this extract contains its outflow."""
    if name is None or (isinstance(name, float) and pd.isna(name)):
        return ""
    text = str(name).strip()
    if not text or text.lower() == "nan":
        return ""
    label = _label(text)
    if label in reporters:
        return label
    simplified = text
    while "(" in simplified and ")" in simplified:
        start = simplified.find("(")
        end = simplified.find(")", start)
        if end < 0:
            break
        simplified = f"{simplified[:start]} {simplified[end + 1:]}"
    simplified = " ".join(simplified.split())
    if simplified.lower().startswith("stichting "):
        simplified = simplified[10:].strip()
    for candidate in (simplified, simplified.replace("Organisation", "Organization")):
        if not candidate or candidate == text:
            continue
        label = _label(candidate)
        if label in reporters:
            return label
    return ""


def _pass_through(frame: pd.DataFrame, reporters: set[str]) -> pd.Series:
    """A disbursement to an organisation that reports its own outflow. Expenditure is never a pass-through."""
    return _passed_to_reporter(frame, reporters, "3")


def _passed_to_reporter(frame: pd.DataFrame, reporters: set[str], code: str) -> pd.Series:
    codes = frame["transaction_type_code"].astype(str)
    targets = frame["receiver_org_name"].map(lambda name: _receiver_reporter(name, reporters))
    publishers = frame["publisher"].fillna("").astype(str)
    return codes.eq(code) & targets.ne("") & targets.ne(publishers)


def _terminal_commitment_values(frame: pd.DataFrame) -> pd.Series:
    """Type-2 dollars kept in terminal commitments.

    Gross counts every commitment. When Org B recommits part of what Org A
    committed to it, that part stays in the terminal total and is counted for
    Org B. Org A keeps the part Org B did not recommit. The two pieces add
    back to Org A's original commitment.
    """
    values = pd.to_numeric(frame["value_for_drc_usd"], errors="coerce").fillna(0.0)
    codes = frame["transaction_type_code"].astype(str)
    kept = values.where(codes.eq("2"), 0.0).astype(float).copy()
    reporters = _commitment_reporters(frame)
    if not reporters:
        return kept
    publishers = frame["publisher"].fillna("").astype(str)
    receivers = frame["receiver_org_name"].map(lambda name: _receiver_reporter(name, reporters))
    recommitted: dict[tuple[str, str], float] = {}
    recipient_rows = frame.loc[
        publishers.isin(reporters),
        ["publisher", "iati_identifier", "transaction_type_code", "value_for_drc_usd", "provider_org_name"],
    ]
    for (recipient, activity), group in recipient_rows.groupby(["publisher", "iati_identifier"], sort=False):
        activity_id = "" if activity is None or (isinstance(activity, float) and pd.isna(activity)) else str(activity).strip()
        if not activity_id or activity_id.lower() == "nan":
            continue
        gcode = group["transaction_type_code"].astype(str)
        gval = pd.to_numeric(group["value_for_drc_usd"], errors="coerce").fillna(0.0)
        committed = float(gval[gcode.eq("2")].sum())
        if committed <= 0:
            continue
        by_provider: dict[str, float] = {}
        incoming = group.loc[gcode.eq("1")]
        incoming_values = pd.to_numeric(incoming["value_for_drc_usd"], errors="coerce").fillna(0.0)
        for provider_name, amount in zip(incoming["provider_org_name"], incoming_values):
            provider = _label(provider_name)
            amount = float(amount)
            if not provider or provider == recipient or amount <= 0:
                continue
            by_provider[provider] = by_provider.get(provider, 0.0) + amount
        total_in = sum(by_provider.values())
        if total_in <= 0:
            continue
        for provider, amount in by_provider.items():
            share = min(amount, committed * (amount / total_in))
            key = (str(recipient), provider)
            recommitted[key] = recommitted.get(key, 0.0) + share

    sender = codes.eq("2") & receivers.ne("") & receivers.ne(publishers)
    if not bool(sender.any()):
        return kept
    pair_rows: dict[tuple[str, str], list[tuple[object, float]]] = {}
    pair_net: dict[tuple[str, str], float] = {}
    for idx in frame.index[sender]:
        pair = (publishers.at[idx], receivers.at[idx])
        amount = float(values.at[idx])
        pair_net[pair] = pair_net.get(pair, 0.0) + amount
        pair_rows.setdefault(pair, []).append((idx, amount))
    for (sender_name, recipient), net in pair_net.items():
        attributed = recommitted.get((recipient, sender_name), 0.0)
        exclusion = min(max(net, 0.0), max(attributed, 0.0))
        if exclusion <= 0:
            continue
        positive = [(idx, amount) for idx, amount in pair_rows[(sender_name, recipient)] if amount > 0]
        pos_total = sum(amount for _, amount in positive)
        if pos_total <= 0:
            continue
        for idx, amount in positive:
            kept.at[idx] = amount - exclusion * (amount / pos_total)
    return kept


def _label(name) -> str:
    if name is None or (isinstance(name, float) and pd.isna(name)):
        return ""
    text = str(name).strip()
    if not text or text.lower() == "nan":
        return ""
    if text in SHORT:
        return SHORT[text]
    if text.startswith("Swiss Agency"):
        return "Switzerland"
    if text.lower().startswith("ministry of public health"):
        return "Ministry of Health"
    if "PRONANUT" in text or "Nutrition Program" in text:
        return "Nutrition programme"
    if "SANRU" in text:
        return "SANRU"
    if "PROGRAMME ELARGI" in text.upper():
        return "Immunisation programme"
    if text.startswith("Directorate-general Development"):
        return "Belgium"
    if "MALTESER" in text.upper():
        return "Malteser"
    if "ULB-COOPERATION" in text.upper() or "ULB COOPERATION" in text.upper():
        return "ULB Cooperation"
    if text.startswith("USA (State)"):
        return "US State"
    if "Enabel" in text:
        return "Enabel"
    return text


def _text_ref(value) -> str:
    return "" if value is None or (isinstance(value, float) and pd.isna(value)) else str(value).strip()


def _commitment_country(provider_ref, provider_name, reporter_ref) -> str:
    """Country of a commitment: the provider when it is a government, otherwise the reporter."""
    provider = _BILATERAL.get(_text_ref(provider_ref), "")
    if provider:
        return provider
    named = _US_PROVIDER_NAMES.get(_text_ref(provider_name).lower(), "")
    if named:
        return named
    return _BILATERAL.get(_text_ref(reporter_ref), "")


def _group(code: str) -> str:
    for name, codes in HEALTH_GROUPS:
        if code in codes:
            return name
    return "Other health"


def _millions(frame: pd.DataFrame) -> dict[str, float]:
    totals = frame.groupby("year")["value_for_drc_usd"].sum()
    return {year: round(float(totals.get(year, 0.0)) / 1e6, 1) for year in YEARS}


def _member_rows(totals: dict[str, float]) -> list[dict]:
    return [
        {"name": name, "amount": round(amount, 2)}
        for name, amount in sorted(totals.items(), key=lambda item: -item[1])
        if name and amount > 0
    ]


def _series(frame: pd.DataFrame, names: list[str]) -> list[dict]:
    rows = []
    clipped = pd.Series(0.0, index=YEARS)
    for name in names:
        values = _millions(frame[frame["publisher"].eq(name)])
        shown = {year: max(values[year], 0.0) for year in YEARS}
        clipped = clipped.add(pd.Series(shown), fill_value=0)
        rows.append({"name": name, "values": [shown[year] for year in YEARS]})
    totals = _millions(frame)
    chosen = set(names)
    by_year = {year: {} for year in YEARS}
    grouped = frame.groupby(["publisher", "year"], dropna=True)["value_for_drc_usd"].sum()
    for (publisher, year), value in grouped.items():
        publisher = "" if publisher is None or (isinstance(publisher, float) and pd.isna(publisher)) else str(publisher).strip()
        year = str(year)
        if not publisher or publisher.lower() == "nan" or publisher in chosen or year not in by_year:
            continue
        amount = float(value) / 1e6
        if amount > 0:
            by_year[year][publisher] = by_year[year].get(publisher, 0.0) + amount
    rows.append({
        "name": "Other",
        "values": [round(max(totals[year], 0.0) - float(clipped.get(year, 0.0)), 1) for year in YEARS],
        "members": [_member_rows(by_year[year]) for year in YEARS],
    })
    return rows


def _choose_publishers(commit: pd.DataFrame, outflow: pd.DataFrame) -> list[str]:
    totals = {}
    for frame in (commit, outflow):
        grouped = frame.groupby("publisher")["value_for_drc_usd"].sum()
        for name, value in grouped.items():
            if name == "World Bank":
                continue
            totals[name] = totals.get(name, 0.0) + float(value)
    wb = float(outflow.loc[outflow["publisher"].eq("World Bank"), "value_for_drc_usd"].sum())
    ranked = ["World Bank"] if wb else []
    ranked += [name for name, _ in sorted(totals.items(), key=lambda item: -item[1])]
    chosen = []
    for name in ranked:
        amount = wb if name == "World Bank" else totals.get(name, 0.0)
        if name == "World Bank" or amount >= 30_000_000:
            chosen.append(name)
        if len(chosen) == 7:
            break
    return chosen


def _flows(frame: pd.DataFrame):
    result = {}
    groups = {}
    lines_by_year = {}
    for year in YEARS:
        links: dict[tuple[str, str], float] = {}
        breakdown: dict[str, dict[str, float]] = {}
        parts: dict[tuple[str, str], dict[str, float]] = {}
        link_lines: dict[tuple[str, str], list] = {}

        folded = {"Other organisations", "UNICEF allocations", "US Fund for UNICEF"}

        def add(source: str, target: str, value: float, part: str = "") -> tuple[str, str] | None:
            original = source
            if source in folded:
                source = "Other providers"
            if source and target and source != target and value > 0:
                links[(source, target)] = links.get((source, target), 0.0) + value
                if source == "Other providers":
                    slot = breakdown.setdefault(target, {})
                    slot[original] = slot.get(original, 0.0) + value
                if part:
                    slot = parts.setdefault((source, target), {})
                    slot[part] = slot.get(part, 0.0) + value
                return source, target
            return None

        part = frame[frame["year"].eq(year)]
        for row in part.itertuples(index=False):
            raw = 0.0 if pd.isna(row.value_for_drc_usd) else float(row.value_for_drc_usd)
            value = raw / 1e6
            code = str(row.transaction_type_code)
            publisher = row.publisher
            date = str(row.transaction_date)[:10]
            key = None
            provider = ""
            recipient = ""
            if code == "1":
                source = _label(row.provider_org_name)
                provider = _org(row.provider_org_name, source or "Partner not named")
                recipient = _org(row.donor_name, publisher)
                key = add(source, publisher, value)
            elif code == "3":
                target, piece = _flow_target(row.receiver_org_name)
                provider = _org(row.donor_name, publisher)
                recipient = _org(row.receiver_org_name, target)
                key = add(publisher, target, value, piece)
            elif code == "4":
                provider = _org(row.donor_name, publisher)
                recipient = _org(row.receiver_org_name, "Direct spending")
                key = add(publisher, "Direct spending", value)
            if key:
                link_lines.setdefault(key, []).append([provider, recipient, code, date, int(round(raw))])
        kept = {pair: value for pair, value in links.items() if value >= 10}
        shown = {name for pair in kept for name in pair}
        dropped = {}
        for pair, value in links.items():
            if pair in kept:
                continue
            source, target = pair
            # A small link still belongs on Direct spending, the ministry, or the
            # provincial divisions when the publisher is already on the chart.
            if source in shown and (target in shown or target in _PRESERVE_TARGETS):
                kept[pair] = value
            else:
                dropped[pair] = value
        direct_pairs = set(kept)
        shown = {name for pair in kept for name in pair}
        other_in: dict[str, float] = {}
        other_out: dict[str, float] = {}
        other_out_parts: dict[str, dict[str, float]] = {}
        for (source, target), value in dropped.items():
            if target in shown and source not in shown:
                other_in[target] = other_in.get(target, 0.0) + value
            elif source in shown:
                other_out[source] = other_out.get(source, 0.0) + value
                slot = other_out_parts.setdefault(source, {})
                slot[target] = slot.get(target, 0.0) + value
        providers: dict[str, float] = {}
        for (source, target), _value in kept.items():
            if source == "Other providers":
                for name, amount in breakdown.get(target, {}).items():
                    providers[name] = providers.get(name, 0.0) + amount
        for target, value in other_in.items():
            if value >= 8:
                kept[("Other providers", target)] = kept.get(("Other providers", target), 0.0) + value
                for (source, tgt), amount in dropped.items():
                    if tgt != target or target not in shown or source in shown:
                        continue
                    if source == "Other providers":
                        for name, part in breakdown.get(target, {}).items():
                            providers[name] = providers.get(name, 0.0) + part
                    else:
                        providers[source] = providers.get(source, 0.0) + amount
        partners: dict[str, float] = {}
        for source, value in other_out.items():
            if value >= 8:
                kept[(source, "Other partners")] = kept.get((source, "Other partners"), 0.0) + value
                for name, amount in other_out_parts.get(source, {}).items():
                    partners[name] = partners.get(name, 0.0) + amount
        result[year] = [
            {"source": source, "target": target, "value": round(value, 1)}
            for (source, target), value in sorted(kept.items(), key=lambda item: -item[1])
        ]
        detail: dict[str, dict[str, float]] = {}
        seen_parts: set[tuple[str, str]] = set()

        def take_parts(source: str, target: str) -> None:
            if (source, target) in seen_parts:
                return
            seen_parts.add((source, target))
            for name, amount in parts.get((source, target), {}).items():
                slot = detail.setdefault(target, {})
                slot[name] = slot.get(name, 0.0) + amount

        for source, target in kept:
            take_parts(source, target)
        for (source, target), _amount in dropped.items():
            if target in shown and source not in shown and other_in.get(target, 0.0) >= 8:
                take_parts(source, target)
        groups[year] = {
            "Other providers": _member_rows(providers),
            "Other partners": _member_rows(partners),
        }
        for name in ("Ministry of Health", "Provincial divisions"):
            rows = _member_rows(detail.get(name, {}))
            if rows:
                groups[year][name] = rows
        node_lines: dict[str, list] = {}

        def give(node: str, records: list) -> None:
            if records:
                node_lines.setdefault(node, []).extend(records)

        for source, target in direct_pairs:
            records = link_lines.get((source, target), [])
            give(source, records)
            give(target, records)
        for (source, target) in dropped:
            records = link_lines.get((source, target), [])
            if target in shown and source not in shown and other_in.get(target, 0.0) >= 8:
                give("Other providers", records)
                give(target, records)
            elif source in shown and other_out.get(source, 0.0) >= 8:
                give(source, records)
                give("Other partners", records)
        for records in node_lines.values():
            records.sort(key=lambda item: (item[3], item[4]), reverse=True)
        lines_by_year[year] = node_lines
    return result, groups, lines_by_year


def _month_series(frame: pd.DataFrame, months: list[str]) -> list[float]:
    dated = frame["transaction_date"].astype(str).str.slice(0, 7)
    totals = frame.groupby(dated)["value_for_drc_usd"].sum()
    return [round(float(totals.get(month, 0.0)) / 1e6, 2) for month in months]


def _active(frame: pd.DataFrame) -> list[dict]:
    """Once-counted commitment on each activity, so the page can test which grants are open on a day."""
    rows = []
    identifier = frame["iati_identifier"].fillna("")
    for _, group in frame.groupby(identifier, sort=False):
        ident = group["iati_identifier"].iloc[0]
        if ident is None or (isinstance(ident, float) and pd.isna(ident)) or not str(ident).strip():
            continue
        dates = group["transaction_date"].dropna().astype(str)
        start = _activity_date(group, "activity_start", dates, min)
        end = _activity_date(group, "activity_end", dates, max)
        if not start or not end:
            continue
        committed = group.loc[group["transaction_type_code"].astype(str).eq("2"), "terminal_commitment_usd"].sum()
        spent_rows = group["transaction_type_code"].astype(str).isin(["3", "4"]) & ~group["pass_through"].fillna(False)
        spent = group.loc[spent_rows, "value_for_drc_usd"].sum()
        titles = group["activity_title"].dropna().astype(str).str.strip()
        titles = titles[titles.ne("") & titles.str.lower().ne("nan")]
        publishers = group["publisher"].dropna().astype(str).str.strip()
        publishers = publishers[publishers.ne("") & publishers.str.lower().ne("nan")]
        parts: dict[str, float] = {}
        commitments = group[group["transaction_type_code"].astype(str).eq("2")]
        for provider_ref, provider_name, reporter_ref, value in zip(
            commitments["provider_org_ref"],
            commitments["provider_org_name"],
            commitments["reporting_org_ref"],
            commitments["terminal_commitment_usd"],
        ):
            country = _commitment_country(provider_ref, provider_name, reporter_ref)
            if country:
                parts[country] = parts.get(country, 0.0) + float(value)
        row = {
            "title": str(titles.mode().iloc[0]) if not titles.empty else "",
            "donor": str(publishers.mode().iloc[0]) if not publishers.empty else "",
            "start": start,
            "end": end,
            "commitment": round(float(committed) / 1e6, 3),
            "outflow": round(float(spent) / 1e6, 3),
        }
        bilateral = [
            {"country": name, "commitment": round(amount / 1e6, 3)}
            for name, amount in sorted(parts.items(), key=lambda item: -item[1])
            if round(amount / 1e6, 3)
        ]
        if bilateral:
            row["bilateral"] = bilateral
        rows.append(row)
    return rows


def _raw_shares(codes_text, pct_text) -> list[tuple[str, float]]:
    codes = [part.strip() for part in str(codes_text or "").split("|") if part.strip() and part.strip().lower() != "nan"]
    if not codes:
        return []
    pcts = []
    for part in str(pct_text or "").split("|"):
        part = part.strip()
        try:
            pcts.append(float(part) if part and part.lower() != "nan" else None)
        except ValueError:
            pcts.append(None)
    if len(pcts) < len(codes):
        pcts += [None] * (len(codes) - len(pcts))
    known = [item for item in pcts[: len(codes)] if item is not None]
    if len(codes) == 1:
        shares = [1.0]
    elif known and sum(known) > 0:
        shares = [(item or 0) / sum(known) for item in pcts[: len(codes)]]
    else:
        shares = [1.0 / len(codes)] * len(codes)
    return list(zip(codes, shares))


def _sector_shares(codes_text, pct_text) -> list[tuple[str, float]]:
    return [(_group(code), share) for code, share in _raw_shares(codes_text, pct_text)]


def _prior_cutoff(cutoff: str) -> str:
    year, month, day = (int(part) for part in cutoff.split("-"))
    last = calendar.monthrange(year - 1, month)[1]
    return f"{year - 1:04d}-{month:02d}-{min(day, last):02d}"


def _walk_areas(frame: pd.DataFrame, months: list[str] | None, cutoff: str):
    """Split each row across its health areas. Amounts are millions of dollars."""
    monthly: dict[str, dict[str, float]] = {}
    yearly = {year: {} for year in YEARS}
    ytd: dict[str, float] = {}
    prior: dict[str, float] = {}
    donors: dict[tuple[str, str], dict[str, float]] = {}
    month_set = set(months or [])
    prior_end = _prior_cutoff(cutoff) if cutoff else ""
    for row in frame.itertuples(index=False):
        value = 0.0 if pd.isna(row.value_for_drc_usd) else float(row.value_for_drc_usd)
        shares = _sector_shares(row.health_sector_codes, row.health_sector_percentages)
        if not shares or value == 0:
            continue
        raw_date = "" if pd.isna(row.transaction_date) else str(row.transaction_date)[:10]
        month = raw_date[:7]
        year = str(row.year)
        donor = getattr(row, "publisher", "")
        donor = "" if donor is None or (isinstance(donor, float) and pd.isna(donor)) else str(donor).strip()
        if not donor or donor.lower() == "nan":
            donor = "Other"
        for name, share in shares:
            amount = value * share / 1e6
            if year in yearly:
                yearly[year][name] = yearly[year].get(name, 0.0) + amount
                slot = donors.setdefault((year, name), {})
                slot[donor] = slot.get(donor, 0.0) + amount
            if months is not None and month in month_set:
                bucket = monthly.setdefault(name, {})
                bucket[month] = bucket.get(month, 0.0) + amount
            if cutoff and raw_date and raw_date <= cutoff and year == cutoff[:4]:
                ytd[name] = ytd.get(name, 0.0) + amount
            if prior_end and raw_date and raw_date <= prior_end and year == prior_end[:4]:
                prior[name] = prior.get(name, 0.0) + amount
    return monthly, yearly, ytd, prior, donors


def _month_line(monthly: dict, name: str, months: list[str]) -> list[float]:
    return [round(monthly.get(name, {}).get(month, 0.0), 2) for month in months]


def _health(
    outflow: pd.DataFrame,
    months: list[str] | None = None,
    cutoff: str = "",
    commit: pd.DataFrame | None = None,
    disbursed: pd.DataFrame | None = None,
    spent: pd.DataFrame | None = None,
    gross: pd.DataFrame | None = None,
) -> list[dict]:
    """Yearly outflow by health area, the monthly series, and the top donors."""
    monthly, buckets, ytd, prior, donors = _walk_areas(outflow, months, cutoff)
    others = {}
    if months is not None:
        for key, frame in (("gross_commitment", gross), ("commitment", commit), ("disbursement", disbursed), ("expenditure", spent)):
            if frame is None:
                continue
            series, _, _, _, _ = _walk_areas(frame, months, "")
            others[key] = series
    order = [name for name, _ in HEALTH_GROUPS]
    rows = []
    for name in order:
        item = {"name": name, "values": [round(buckets[year].get(name, 0.0), 1) for year in YEARS]}
        if months is not None:
            item["monthly"] = _month_line(monthly, name, months)
            item["ytd"] = round(ytd.get(name, 0.0), 1)
            item["prior"] = round(prior.get(name, 0.0), 1)
            item["series"] = {
                "gross_commitment": _month_line(others.get("gross_commitment", {}), name, months),
                "commitment": _month_line(others.get("commitment", {}), name, months),
                "disbursement": _month_line(others.get("disbursement", {}), name, months),
                "expenditure": _month_line(others.get("expenditure", {}), name, months),
                "outflow": item["monthly"],
            }
            item["contributors"] = []
            for year in YEARS:
                ranked = sorted(donors.get((year, name), {}).items(), key=lambda pair: -pair[1])
                item["contributors"].append([
                    {"name": donor, "amount": round(amount, 2)}
                    for donor, amount in ranked
                    if amount > 0
                ][:5])
        rows.append(item)
    return rows


def _active_grants(frame: pd.DataFrame) -> list[dict]:
    """Once-counted commitment on each activity, split by health area, for grants the page can treat as open today."""
    rows = []
    identifier = frame["iati_identifier"].fillna("")
    for _, group in frame.groupby(identifier, sort=False):
        ident = group["iati_identifier"].iloc[0]
        if ident is None or (isinstance(ident, float) and pd.isna(ident)) or not str(ident).strip():
            continue
        commits = group[group["transaction_type_code"].astype(str).eq("2")]
        if commits.empty:
            continue
        dates = group["transaction_date"].dropna().astype(str)
        start = _activity_date(group, "activity_start", dates, min)
        end = _activity_date(group, "activity_end", dates, max)
        if not start or not end:
            continue
        areas: dict[str, float] = {}
        codes: dict[str, float] = {}
        for row in commits.itertuples(index=False):
            value = 0.0 if pd.isna(row.terminal_commitment_usd) else float(row.terminal_commitment_usd)
            if value == 0:
                continue
            for code, share in _raw_shares(row.health_sector_codes, row.health_sector_percentages):
                amount = value * share
                areas[_group(code)] = areas.get(_group(code), 0.0) + amount
                codes[code] = codes.get(code, 0.0) + amount
        positive = {name: amount for name, amount in areas.items() if amount > 0}
        if not positive:
            continue
        donors = commits["publisher"].dropna().astype(str)
        donors = donors[donors.str.strip().ne("") & donors.str.lower().ne("nan")]
        donor = str(donors.mode().iloc[0]) if not donors.empty else "Other"
        rows.append({
            "donor": donor,
            "start": start,
            "end": end,
            "areas": [{"name": name, "amount": round(amount / 1e6, 3)} for name, amount in positive.items()],
            "codes": [{"code": code, "amount": round(amount / 1e6, 3)} for code, amount in codes.items() if amount > 0],
        })
    return rows


def _blank_count(series: pd.Series) -> int:
    text = series.fillna("").astype(str).str.strip()
    return int((text.eq("") | text.str.lower().isin(["nan", "none", "<na>"])).sum())


def _coverage(frame: pd.DataFrame, latest: str) -> dict:
    """Counts for the About window. Yearly charts do not read this object."""
    lines = int(len(frame))
    day = frame["transaction_date"].fillna("").astype(str).str.slice(0, 10)
    dated = day.str.match(r"\d{4}-\d{2}-\d{2}")
    before = int((dated & day.lt("2024-01-01")).sum())
    after = int((dated & day.ge("2024-01-01")).sum())
    refs = frame["reporting_org_ref"].fillna("").astype(str).str.strip()
    refs = refs[~refs.str.lower().isin(["", "nan", "none"])]
    grants = frame["iati_identifier"].fillna("").astype(str).str.strip()
    grants = grants[~grants.str.lower().isin(["", "nan", "none"])]
    codes = frame["health_sector_codes"].fillna("").astype(str)
    percentages = frame["health_sector_percentages"].fillna("").astype(str)
    several = 0
    several_blank = 0
    for code, percentage in zip(codes, percentages):
        parts = [part.strip() for part in code.split("|") if part.strip() and part.strip().lower() != "nan"]
        if len(parts) < 2:
            continue
        several += 1
        values = [
            part.strip()
            for part in percentage.split("|")
            if part.strip() and part.strip().lower() not in ("nan", "none")
        ]
        if len(values) < len(parts):
            several_blank += 1
    fields = [
        ("activity_title", _blank_count(frame["activity_title"]), lines),
        ("activity_start", _blank_count(frame["activity_start"]), lines),
        ("activity_end", _blank_count(frame["activity_end"]), lines),
        ("donor_name", _blank_count(frame["donor_name"]), lines),
        ("currency", _blank_count(frame["currency"]), lines),
        ("transaction_value", _blank_count(frame["transaction_value"]), lines),
        ("value_for_drc_usd", _blank_count(frame["value_for_drc_usd"]), lines),
        ("health_sector_percentages", several_blank, several),
    ]
    return {
        "organizations": int(refs.nunique()),
        "grants": int(grants.nunique()),
        "lines": lines,
        "lines_from_2024": after,
        "lines_before_2024": before,
        "latest_transaction": latest,
        "pulled": datetime.fromtimestamp(IATI.stat().st_mtime).strftime("%Y-%m-%d"),
        "missing": [{"field": name, "blank": blank, "of": total} for name, blank, total in fields],
    }


def _drop_zero_lines(frame: pd.DataFrame) -> pd.DataFrame:
    """Leave a $0 DRC line out of the charts. Leave out a grant whose lines from 2024 on are all $0, including its earlier lines."""
    native = pd.to_numeric(frame["value_for_drc"], errors="coerce")
    usd = pd.to_numeric(frame["value_for_drc_usd"], errors="coerce")
    zero = native.eq(0) | usd.eq(0)
    day = frame["transaction_date"].fillna("").astype(str).str.slice(0, 10)
    in_window = day.ge("2024-01-01")
    ident = frame["iati_identifier"].astype(str)
    zero_only = set(ident.loc[in_window]) - set(ident.loc[in_window & ~zero])
    return frame.loc[~(zero | ident.isin(zero_only))].copy()


def _funding() -> dict:
    frame = _drop_zero_lines(pd.read_csv(IATI, low_memory=False))
    dates = pd.to_datetime(frame["transaction_date"], errors="coerce")
    updated = "" if dates.isna().all() else dates.max().strftime("%Y-%m-%d")
    frame["publisher"] = frame["donor_name"].map(lambda name: "World Bank" if name == "World Bank" else _label(name))
    frame["pass_through"] = _pass_through(frame, _reporters(frame))
    frame["terminal_commitment_usd"] = _terminal_commitment_values(frame)
    history = frame
    frame = frame.copy()
    frame["year"] = frame["transaction_date"].astype(str).str.slice(0, 4)
    frame = frame[frame["year"].isin(YEARS)].copy()
    gross = frame[frame["transaction_type_code"].astype(str).eq("2")]
    commit = gross.copy()
    commit["value_for_drc_usd"] = commit["terminal_commitment_usd"]
    disbursed = frame[frame["transaction_type_code"].astype(str).eq("3")]
    spent = frame[frame["transaction_type_code"].astype(str).eq("4")]
    outflow_rows = frame["transaction_type_code"].astype(str).isin(["3", "4"]) & ~frame["pass_through"]
    outflow = frame[outflow_rows]
    last_month = (updated or f"{YEARS[-1]}-12")[:7]
    months = [str(period) for period in pd.period_range("2024-01", last_month, freq="M")]
    names = _choose_publishers(commit, outflow)
    wb = commit[commit["publisher"].eq("World Bank")]
    revision = round(float(wb.loc[wb["year"].eq("2025"), "value_for_drc_usd"].sum()) / 1e6, 1)
    pool = pd.concat([
        commit.loc[commit["year"].isin(["2025", "2026"]), "publisher"],
        outflow.loc[outflow["year"].isin(["2025", "2026"]), "publisher"],
    ])
    portions = []
    for name in pool.dropna().unique():
        if not isinstance(name, str) or not name.strip() or name.lower() == "nan":
            continue
        commitment = _millions(commit[commit["publisher"].eq(name)])
        sent = _millions(outflow[outflow["publisher"].eq(name)])
        if not any(commitment.values()) and not any(sent.values()):
            continue
        portions.append({"name": name, "commitment": commitment, "outflow": sent})
    flows, flow_other, flow_lines = _flows(frame)
    return {
        "years": YEARS,
        "year_labels": ["2024", "2025", "2026 to date"],
        "commitment": _millions(commit),
        "gross_commitment": _millions(gross),
        "outflow": _millions(outflow),
        "months": months,
        "monthly": {
            "gross_commitment": _month_series(gross, months),
            "commitment": _month_series(commit, months),
            "disbursement": _month_series(disbursed, months),
            "expenditure": _month_series(spent, months),
            "outflow": _month_series(outflow, months),
        },
        "active": _active(frame),
        "active_grants": _active_grants(frame),
        "commitment_by_publisher": _series(commit, names),
        "outflow_by_publisher": _series(outflow, names),
        "disbursed_portion": portions,
        "health": _health(outflow, months, updated, commit, disbursed, spent, gross),
        "flows": flows,
        "flow_other": flow_other,
        "flow_lines": flow_lines,
        "updated": updated,
        "coverage": _coverage(history, updated),
        "world_bank_commitment_revision_2025": revision,
        "donors": _donor_views(frame, commit, disbursed, spent, outflow, months, history, gross),
    }


def _activity_area(rows: pd.DataFrame) -> str:
    weights: dict[str, float] = {}
    for row in rows.itertuples(index=False):
        value = 0.0 if pd.isna(row.value_for_drc_usd) else abs(float(row.value_for_drc_usd))
        weight = value if value else 1.0
        for name, share in _sector_shares(row.health_sector_codes, row.health_sector_percentages):
            weights[name] = weights.get(name, 0.0) + weight * share
    if not weights:
        return "Other"
    top = max(weights, key=weights.get)
    return "Other" if top == "Other health" else top


def _activity_date(rows: pd.DataFrame, column: str, transactions: pd.Series, pick) -> str:
    """Published activity date, or the transaction date when the activity date is missing or implausible."""
    values = rows[column].dropna().astype(str).str.slice(0, 10)
    values = values[values.str.match(r"^(19|20)\d{2}-\d{2}-\d{2}$")]
    years = values.str.slice(0, 4).astype(int)
    values = values[years.between(1990, 2040)]
    if not values.empty:
        return str(pick(values))
    if transactions.empty:
        return ""
    return str(pick(transactions))[:10]


def _full_activity_sums(history: pd.DataFrame, publisher: str, identifier: str) -> tuple[float, float] | None:
    """Life-of-grant commitment and outflow. The yearly charts do not use this sum.

    Commitment is every outgoing commitment line this donor reported on the activity.
    It is not reduced when another organisation recommits part of the funds.
    """
    if not identifier:
        return None
    rows = history[history["publisher"].eq(publisher) & history["iati_identifier"].fillna("").eq(identifier)]
    if rows.empty:
        return None
    committed = rows.loc[rows["transaction_type_code"].astype(str).eq("2"), "value_for_drc_usd"].sum()
    spent_rows = rows["transaction_type_code"].astype(str).isin(["3", "4"]) & ~rows["pass_through"].fillna(False)
    spent_value = rows.loc[spent_rows, "value_for_drc_usd"].sum()
    return float(committed), float(spent_value)


def _donor_views(frame: pd.DataFrame, commit: pd.DataFrame, disbursed: pd.DataFrame, spent: pd.DataFrame, outflow: pd.DataFrame, months: list[str], history: pd.DataFrame, gross: pd.DataFrame) -> list[dict]:
    """Donor-detail charts and the grant timeline. The timeline commitment is the donor's own type-2 lines."""
    score: dict[str, float] = {}
    for part in (commit, outflow):
        grouped = part.groupby("publisher")["value_for_drc_usd"].sum()
        for name, value in grouped.items():
            score[name] = score.get(name, 0.0) + abs(float(value))
    names = [name for name, value in sorted(score.items(), key=lambda item: -item[1]) if value >= 15_000_000]
    views = []
    for name in names:
        part = frame[frame["publisher"].eq(name)]
        activities = []
        identifier = part["iati_identifier"].fillna("")
        for ident, rows in part.groupby(identifier, sort=False):
            titles = rows["activity_title"].dropna().astype(str)
            title = titles.iloc[0] if len(titles) else ""
            committed = rows.loc[rows["transaction_type_code"].astype(str).eq("2"), "value_for_drc_usd"].sum()
            spent_rows = rows["transaction_type_code"].astype(str).isin(["3", "4"]) & ~rows["pass_through"].fillna(False)
            spent_value = rows.loc[spent_rows, "value_for_drc_usd"].sum()
            dates = rows["transaction_date"].dropna().astype(str)
            activities.append({
                "title": title,
                "start": _activity_date(rows, "activity_start", dates, min),
                "end": _activity_date(rows, "activity_end", dates, max),
                "commitment": round(float(committed)),
                "outflow": round(float(spent_value)),
                "area": _activity_area(rows),
                "identifier": "" if ident is None else str(ident),
            })
        activities.sort(key=lambda item: -(abs(item["commitment"]) + item["outflow"]))
        for item in activities:
            full = _full_activity_sums(history, name, item.pop("identifier"))
            if full is not None:
                item["commitment"] = round(full[0])
                item["outflow"] = round(full[1])
        views.append({
            "name": name,
            "source": "iati",
            "commitment": _millions(commit[commit["publisher"].eq(name)]),
            "outflow": _millions(outflow[outflow["publisher"].eq(name)]),
            "monthly": {
                "gross_commitment": _month_series(gross[gross["publisher"].eq(name)], months),
                "commitment": _month_series(commit[commit["publisher"].eq(name)], months),
                "disbursement": _month_series(disbursed[disbursed["publisher"].eq(name)], months),
                "expenditure": _month_series(spent[spent["publisher"].eq(name)], months),
                "outflow": _month_series(outflow[outflow["publisher"].eq(name)], months),
            },
            "health": _health(outflow[outflow["publisher"].eq(name)]),
            "activities": activities,
        })
    return views


def _number(value):
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return None
    text = str(value).strip().replace(",", "")
    if not text:
        return None
    try:
        return float(text)
    except ValueError:
        return None


def _domestic() -> list[dict]:
    budget = pd.read_csv(DATA / "clean_budget_execution.csv")
    budget["year"] = pd.to_numeric(budget["year"], errors="coerce")
    provisional = budget["is_provisional"].astype(str).str.strip().str.lower().isin(["true", "1", "yes"])
    budget = budget.loc[~provisional & budget["year"].le(2025)].sort_values("year")
    rows = []
    for row in budget.itertuples(index=False):
        rows.append({
            "year": int(row.year),
            "admin": float(row.health_admin_forecast),
            "function": float(row.health_function_forecast),
            "function_share": float(row.health_function_share_of_budget),
            "function_exec_rate": float(row.health_function_exec_rate),
        })
    return rows


# Same disease order, names, and burden measure as the existing comparison.
_CE_ROWS = [
    ("hiv", "HIV/AIDS", "Estimated Annual Deaths", "estimated no. annual deaths", "#21D9E3"),
    ("imm", "Immunization", "Deaths Averted", "estimated no. annual deaths", "#4328E7"),
    ("mal", "Malaria", "Estimated Annual Deaths", "estimated no. annual deaths", "#1AA7EE"),
    ("mnch", "Maternal & Child Health", "Estimated Annual Deaths Among Children Under Five", "estimated no. annual deaths", "#E94ACB"),
    ("nutr", "Nutrition", "Stunting (Under Five)", "stunting", "#FF8C42"),
    ("rh", "Reproductive Health", "Maternal Mortality Ratio (per 100,000 live births)", "maternal mortality ratio", "#FF6FAE"),
    ("tb", "TB/HIV", "Estimated Annual Deaths", "estimated no. annual deaths", "#D1A400"),
]
_CE_AREA = {
    "hiv": "hiv",
    "immunization": "imm",
    "malaria": "mal",
    "maternal & child health": "mnch",
    "nutrition": "nutr",
    "reproductive health": "rh",
    "tuberculosis": "tb",
}


def _cost_effectiveness() -> dict:
    """The comparison already on the cost-effectiveness tab: cost per DALY, 2010 onward, under $5,000."""
    ce = pd.read_csv(DATA / "ce_metrics_adj.csv")
    impact = pd.read_csv(DATA / "impact_metrics.csv")
    ce = ce[ce["ce_measure"].eq("Cost per DALY averted")].copy()
    for column in ("ce_value_adj", "ce_range_low_adj", "ce_range_high_adj", "ce_year"):
        ce[column] = pd.to_numeric(ce[column], errors="coerce")
    ce["x_low"] = ce["ce_value_adj"].where(ce["ce_value_adj"].notna(), ce["ce_range_low_adj"])
    ce["x_high"] = ce["ce_value_adj"].where(ce["ce_value_adj"].notna(), ce["ce_range_high_adj"])
    ce = ce[ce["x_low"].notna() & ce["x_high"].notna()]
    ce["x_point"] = ce["ce_value_adj"].where(ce["ce_value_adj"].notna(), (ce["x_low"] + ce["x_high"]) / 2)
    ce = ce[(ce["ce_year"] >= 2010) & (ce["x_point"] < 5000)]
    ce["key"] = ce["disease_area"].map(_CE_AREA)
    ce = ce.dropna(subset=["key"])

    impact["im_year"] = pd.to_numeric(impact["im_year"], errors="coerce")
    impact["im_value"] = pd.to_numeric(impact["im_value"], errors="coerce")
    impact["key"] = impact["disease_area"].map(_CE_AREA)

    rows = []
    for key, name, burden_label, measure, color in _CE_ROWS:
        studies = ce[ce["key"].eq(key)]
        points = []
        for row in studies.itertuples(index=False):
            points.append({
                "x": round(float(row.x_point), 2),
                "name": "" if pd.isna(row.intervention) else str(row.intervention),
                "year": int(row.ce_year),
            })
        series = impact[impact["key"].eq(key) & impact["im_measure"].eq(measure)]
        series = series.dropna(subset=["im_year", "im_value"]).sort_values("im_year")
        rows.append({
            "name": name,
            "color": color,
            "burden_label": burden_label,
            "low": None if studies.empty else round(float(studies["x_low"].min()), 2),
            "high": None if studies.empty else round(float(studies["x_high"].max()), 2),
            "points": points,
            "burden": [
                {"year": int(row.im_year), "value": float(row.im_value)}
                for row in series.itertuples(index=False)
            ],
        })
    return {"rows": rows}


def main() -> None:
    payload = {
        "funding": _funding(),
        "domestic": _domestic(),
        "cost_effectiveness": _cost_effectiveness(),
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text("window.FAST_DATA = " + json.dumps(payload, ensure_ascii=False) + ";\n", encoding="utf-8")
    version = str(payload["funding"]["coverage"]["pulled"]).replace("-", "")
    page = ROOT / "dashboard" / "index.html"
    html = page.read_text(encoding="utf-8")
    stamped = re.sub(r"data\.js\?v=[^\"']+", f"data.js?v={version}", html, count=1)
    if stamped != html:
        page.write_text(stamped, encoding="utf-8")
    print(f"Wrote {OUT}")


if __name__ == "__main__":
    main()
