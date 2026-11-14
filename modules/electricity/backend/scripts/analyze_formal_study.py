#!/usr/bin/env python3
"""Compute formal CircuTutor pilot-study statistics for the paper tables.

The script intentionally filters to the formal participant IDs used in the
study: e01-e15 for CircuTutor and c01-c15 for control.
"""

import csv
import math
from pathlib import Path
from statistics import mean, stdev

import numpy as np
from scipy import stats


ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "outputs" / "study_analysis"
PARTICIPANT_METRICS = OUT_DIR / "participant_metrics.csv"
QUESTIONNAIRE = ROOT / "data" / "experiment_tables" / "questionnaire_responses.csv"
TASK_METRICS = OUT_DIR / "task_level_metrics.csv"

CONTROL_IDS = [f"c{i:02d}" for i in range(1, 16)]
EXPERIMENTAL_IDS = [f"e{i:02d}" for i in range(1, 16)]
FORMAL_IDS = set(CONTROL_IDS + EXPERIMENTAL_IDS)

OUTCOMES = [
    ("Pre-test score (\\%)", "pretest_pct"),
    ("Post-test score (\\%)", "posttest_pct"),
    ("Learning gain (pp)", "learning_gain_pct"),
    ("Transfer score (\\%)", "transfer_pct"),
    ("First-attempt accuracy (\\%)", "first_attempt_accuracy_pct"),
    ("Completion time (s/task)", "completion_time_s_per_task"),
    ("Retries per task", "retries_per_task"),
    ("SUS usability (0--100)", "sus"),
    ("Paas mental effort (1--9)", "paas_mental_effort"),
    ("IMI interest/enjoyment (1--7)", "imi_interest_enjoyment"),
    ("IMI value/usefulness (1--7)", "imi_value_usefulness"),
]


def read_csv(path):
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def write_csv(path, rows, fieldnames):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)


def to_float(value):
    if value in ("", None):
        return None
    return float(value)


def fmt(value, digits=2):
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return ""
    return f"{value:.{digits}f}"


def p_fmt(value):
    if value is None or math.isnan(value):
        return ""
    if value < 0.001:
        return "<.001"
    return f"={value:.3f}".replace("0.", ".")


def cohen_d(control, experimental):
    control_sd = stdev(control)
    exp_sd = stdev(experimental)
    pooled = math.sqrt(
        ((len(control) - 1) * control_sd**2 + (len(experimental) - 1) * exp_sd**2)
        / (len(control) + len(experimental) - 2)
    )
    return (mean(experimental) - mean(control)) / pooled if pooled else float("nan")


def welch_df(control, experimental):
    n1, n2 = len(control), len(experimental)
    v1, v2 = stdev(control) ** 2, stdev(experimental) ** 2
    numerator = (v1 / n1 + v2 / n2) ** 2
    denominator = ((v1 / n1) ** 2 / (n1 - 1)) + ((v2 / n2) ** 2 / (n2 - 1))
    return numerator / denominator if denominator else float("nan")


def ci95_diff(control, experimental):
    n1, n2 = len(control), len(experimental)
    diff = mean(experimental) - mean(control)
    se = math.sqrt(stdev(control) ** 2 / n1 + stdev(experimental) ** 2 / n2)
    df = welch_df(control, experimental)
    critical = stats.t.ppf(0.975, df)
    return diff - critical * se, diff + critical * se


def values(rows, condition, field):
    vals = []
    for row in rows:
        if row["condition"] != condition:
            continue
        value = to_float(row.get(field))
        if value is not None:
            vals.append(value)
    return vals


def main_results(rows):
    out = []
    tex_lines = []
    for label, field in OUTCOMES:
        control = values(rows, "control", field)
        experimental = values(rows, "experimental", field)
        test = stats.ttest_ind(experimental, control, equal_var=False)
        df = welch_df(control, experimental)
        d = cohen_d(control, experimental)
        ci_low, ci_high = ci95_diff(control, experimental)
        row = {
            "outcome": label.replace("\\%", "%"),
            "control_n": len(control),
            "control_m": fmt(mean(control)),
            "control_sd": fmt(stdev(control)),
            "circututor_n": len(experimental),
            "circututor_m": fmt(mean(experimental)),
            "circututor_sd": fmt(stdev(experimental)),
            "mean_diff_exp_minus_control": fmt(mean(experimental) - mean(control)),
            "ci95_low": fmt(ci_low),
            "ci95_high": fmt(ci_high),
            "welch_t": fmt(test.statistic),
            "welch_df": fmt(df),
            "p": p_fmt(test.pvalue),
            "cohen_d": fmt(d),
        }
        out.append(row)
        tex_lines.append(
            f"{label} & {row['control_m']} & {row['control_sd']} & "
            f"{row['circututor_m']} & {row['circututor_sd']} & "
            f"$t({row['welch_df']})={row['welch_t']}$, $p{row['p']}$ & "
            f"$d={row['cohen_d']}$ \\\\"
        )
    return out, tex_lines


def component_feedback(rows):
    latest = {}
    for row in rows:
        if row.get("instrument") != "component_feedback":
            continue
        if row.get("participant_id") not in EXPERIMENTAL_IDS:
            continue
        key = (row.get("participant_id"), row.get("session_id"), row.get("item_id"))
        latest[key] = row
    by_subscale = {}
    for row in latest.values():
        by_subscale.setdefault(row["subscale"], []).append(float(row["response_value"]))
    out = []
    for subscale in ["comparison", "causal_chain", "diagnosis", "followup"]:
        vals = by_subscale.get(subscale, [])
        out.append({
            "measure": subscale,
            "n": len(vals),
            "m": fmt(mean(vals)) if vals else "",
            "sd": fmt(stdev(vals)) if len(vals) >= 2 else "",
            "pct_ge_4": fmt(sum(1 for v in vals if v >= 4) / len(vals) * 100.0) if vals else "",
        })
    return out


def task_summary(rows):
    out = []
    fields = ["first_attempt_correct", "completion_time_s", "retries"]
    for qid in ["q2", "q25", "q26", "q29"]:
        for condition in ["control", "experimental"]:
            subset = [
                row for row in rows
                if row.get("qid") == qid
                and row.get("condition") == condition
                and row.get("participant_id") in FORMAL_IDS
            ]
            record = {"qid": qid, "condition": condition, "n": len(subset)}
            for field in fields:
                vals = [float(row[field]) for row in subset if row.get(field) not in ("", None)]
                record[f"{field}_m"] = fmt(mean(vals)) if vals else ""
                record[f"{field}_sd"] = fmt(stdev(vals)) if len(vals) >= 2 else ""
            out.append(record)
    return out


def ancova_summary(rows):
    out = []
    for label, outcome in [("Post-test score (%)", "posttest_pct"), ("Transfer score (%)", "transfer_pct")]:
        y = np.array([float(row[outcome]) for row in rows], dtype=float)
        group = np.array([1.0 if row["condition"] == "experimental" else 0.0 for row in rows], dtype=float)
        pretest = np.array([float(row["pretest_pct"]) for row in rows], dtype=float)
        design = np.column_stack([np.ones(len(rows)), group, pretest])
        beta = np.linalg.inv(design.T @ design) @ (design.T @ y)
        resid = y - design @ beta
        n, p = design.shape
        df = n - p
        mse = float((resid @ resid) / df)
        cov = mse * np.linalg.inv(design.T @ design)
        se = np.sqrt(np.diag(cov))
        t_vals = beta / se
        p_vals = 2.0 * (1.0 - stats.t.cdf(np.abs(t_vals), df=df))
        critical = stats.t.ppf(0.975, df)
        out.append({
            "outcome": label,
            "model": "outcome ~ condition + pretest_pct",
            "condition_effect_exp_minus_control": fmt(float(beta[1])),
            "se": fmt(float(se[1])),
            "t": fmt(float(t_vals[1])),
            "df": str(df),
            "p": p_fmt(float(p_vals[1])),
            "ci95_low": fmt(float(beta[1] - critical * se[1])),
            "ci95_high": fmt(float(beta[1] + critical * se[1])),
        })
    return out


def validate(rows):
    ids = {row["participant_id"] for row in rows}
    missing = sorted(FORMAL_IDS - ids)
    extra = sorted(ids - FORMAL_IDS)
    counts = {
        "control_n": sum(1 for row in rows if row["condition"] == "control"),
        "experimental_n": sum(1 for row in rows if row["condition"] == "experimental"),
    }
    if missing or extra or counts["control_n"] != 15 or counts["experimental_n"] != 15:
        raise SystemExit(f"Unexpected formal sample: missing={missing}, extra={extra}, counts={counts}")
    incomplete = [
        (row["participant_id"], row["tasks_completed"])
        for row in rows
        if row.get("tasks_completed") != "4"
    ]
    if incomplete:
        raise SystemExit(f"Incomplete task records: {incomplete}")


def main():
    participants = [
        row for row in read_csv(PARTICIPANT_METRICS)
        if row.get("participant_id") in FORMAL_IDS
    ]
    validate(participants)

    result_rows, tex_lines = main_results(participants)
    write_csv(
        OUT_DIR / "formal_results_table.csv",
        result_rows,
        [
            "outcome", "control_n", "control_m", "control_sd",
            "circututor_n", "circututor_m", "circututor_sd",
            "mean_diff_exp_minus_control", "ci95_low", "ci95_high",
            "welch_t", "welch_df", "p", "cohen_d",
        ],
    )
    (OUT_DIR / "formal_results_table.tex").write_text("\n".join(tex_lines) + "\n", encoding="utf-8")

    feedback_rows = component_feedback(read_csv(QUESTIONNAIRE))
    write_csv(OUT_DIR / "formal_component_feedback.csv", feedback_rows, ["measure", "n", "m", "sd", "pct_ge_4"])

    task_rows = task_summary(read_csv(TASK_METRICS))
    write_csv(
        OUT_DIR / "formal_task_summary_by_condition.csv",
        task_rows,
        [
            "qid", "condition", "n",
            "first_attempt_correct_m", "first_attempt_correct_sd",
            "completion_time_s_m", "completion_time_s_sd",
            "retries_m", "retries_sd",
        ],
    )

    ancova_rows = ancova_summary(participants)
    write_csv(
        OUT_DIR / "formal_ancova_pretest_adjusted.csv",
        ancova_rows,
        [
            "outcome", "model", "condition_effect_exp_minus_control", "se",
            "t", "df", "p", "ci95_low", "ci95_high",
        ],
    )

    print(f"Wrote {OUT_DIR / 'formal_results_table.csv'}")
    print(f"Wrote {OUT_DIR / 'formal_results_table.tex'}")
    print(f"Wrote {OUT_DIR / 'formal_component_feedback.csv'}")
    print(f"Wrote {OUT_DIR / 'formal_task_summary_by_condition.csv'}")
    print(f"Wrote {OUT_DIR / 'formal_ancova_pretest_adjusted.csv'}")


if __name__ == "__main__":
    main()
