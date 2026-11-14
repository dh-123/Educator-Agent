#!/usr/bin/env python3
"""Summarize CircuTutor expert-review ratings.

Reads data/experiment_tables/expert_ratings.csv and the selected expert case
packet under outputs/expert_review/. Writes summary tables for paper reporting.
"""

import csv
from collections import defaultdict
from pathlib import Path
from statistics import mean, stdev


ROOT = Path(__file__).resolve().parents[1]
RATINGS_CSV = ROOT / "data" / "experiment_tables" / "expert_ratings.csv"
PACKET_CSV = ROOT / "outputs" / "expert_review" / "expert_case_packet.csv"
OUT_DIR = ROOT / "outputs" / "expert_review"
EXPERT_IDS = ["phy01", "phy02", "phy03"]
DIMENSIONS = [
    "physical_correctness",
    "diagnostic_accuracy",
    "clarity",
    "causal_completeness",
    "remedial_relevance",
]


def read_csv(path):
    if not path.exists() or path.stat().st_size == 0:
        return []
    with path.open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def write_csv(path, rows, fieldnames):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def to_float(value):
    if value in (None, ""):
        return None
    try:
        return float(value)
    except ValueError:
        return None


def fmt(value):
    return "" if value is None else f"{value:.2f}"


def selected_case_lookup():
    return {row["case_id"]: row for row in read_csv(PACKET_CSV) if row.get("case_id")}


def main():
    case_lookup = selected_case_lookup()
    case_ids = set(case_lookup)
    rows = [row for row in read_csv(RATINGS_CSV) if row.get("case_id") in case_ids]

    summary = []
    for dim in DIMENSIONS:
        dim_rows = rows
        if dim == "remedial_relevance":
            dim_rows = [
                row for row in rows
                if case_lookup.get(row.get("case_id"), {}).get("remedial_relevance_applicable") == "yes"
            ]
        vals = [to_float(row.get(dim)) for row in dim_rows]
        vals = [v for v in vals if v is not None]
        summary.append({
            "dimension": dim,
            "n": len(vals),
            "m": fmt(mean(vals)) if vals else "",
            "sd": fmt(stdev(vals)) if len(vals) >= 2 else "",
            "pct_ge_4": fmt(sum(1 for v in vals if v >= 4) / len(vals) * 100.0) if vals else "",
        })
    write_csv(OUT_DIR / "expert_review_summary.csv", summary, ["dimension", "n", "m", "sd", "pct_ge_4"])

    completion = []
    for expert_id in EXPERT_IDS:
        expert_rows = [row for row in rows if row.get("expert_id") == expert_id]
        completed_cases = {row.get("case_id") for row in expert_rows if row.get("case_id")}
        completion.append({
            "expert_id": expert_id,
            "completed_cases": len(completed_cases),
            "total_cases": len(case_ids),
            "completion_pct": fmt(len(completed_cases) / len(case_ids) * 100.0) if case_ids else "",
        })
    write_csv(OUT_DIR / "expert_review_completion.csv", completion, ["expert_id", "completed_cases", "total_cases", "completion_pct"])

    # Simple agreement audit: for each dimension, compare all expert pairs on cases
    # with at least two valid ratings. This is intentionally transparent for n=3.
    by_case = defaultdict(list)
    for row in rows:
        by_case[row.get("case_id")].append(row)
    agreement = []
    for dim in DIMENSIONS:
        diffs = []
        within_one = 0
        pairs = 0
        for case_id, case_rows in by_case.items():
            if dim == "remedial_relevance" and case_lookup.get(case_id, {}).get("remedial_relevance_applicable") != "yes":
                continue
            vals = [to_float(row.get(dim)) for row in case_rows]
            vals = [v for v in vals if v is not None]
            for i in range(len(vals)):
                for j in range(i + 1, len(vals)):
                    diff = abs(vals[i] - vals[j])
                    diffs.append(diff)
                    pairs += 1
                    if diff <= 1:
                        within_one += 1
        agreement.append({
            "dimension": dim,
            "rated_pairs": pairs,
            "mean_abs_diff": fmt(mean(diffs)) if diffs else "",
            "pct_pairs_within_1_point": fmt(within_one / pairs * 100.0) if pairs else "",
        })
    write_csv(OUT_DIR / "expert_review_agreement.csv", agreement, ["dimension", "rated_pairs", "mean_abs_diff", "pct_pairs_within_1_point"])

    print(f"Read {len(rows)} selected expert-rating rows from {RATINGS_CSV}")
    print(f"Wrote {OUT_DIR / 'expert_review_summary.csv'}")
    print(f"Wrote {OUT_DIR / 'expert_review_completion.csv'}")
    print(f"Wrote {OUT_DIR / 'expert_review_agreement.csv'}")


if __name__ == "__main__":
    main()
