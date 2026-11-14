#!/usr/bin/env python3
"""Export CircuTutor study data into analysis-ready tables.

Inputs:
- data/logs/experiment_events.jsonl
- data/experiment_tables/test_scores.csv
- data/experiment_tables/questionnaire_responses.csv
- data/experiment_tables/expert_ratings.csv

Outputs are written to outputs/study_analysis/ by default.
"""

import argparse
import csv
import json
import math
from collections import defaultdict
from pathlib import Path
from statistics import mean, stdev

TASK_IDS = ["q2", "q25", "q26", "q29"]


def read_csv(path):
    if not path.exists() or path.stat().st_size == 0:
        return []
    with open(path, "r", encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def read_jsonl(path):
    if not path.exists():
        return []
    out = []
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                out.append(json.loads(line))
            except json.JSONDecodeError:
                continue
    return out


def write_csv(path, fieldnames, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames, extrasaction="ignore")
        writer.writeheader()
        for row in rows:
            writer.writerow(row)


def to_float(value):
    try:
        if value in (None, ""):
            return None
        return float(value)
    except (TypeError, ValueError):
        return None


def is_true(value):
    return str(value).strip().lower() in {"1", "true", "yes", "y"}


def mean_or_none(values):
    vals = [v for v in values if v is not None]
    return mean(vals) if vals else None


def sd_or_none(values):
    vals = [v for v in values if v is not None]
    return stdev(vals) if len(vals) >= 2 else None


def fmt(value):
    return "" if value is None else f"{value:.3f}"


def normal_p_from_z(z):
    return 2.0 * (1.0 - 0.5 * (1.0 + math.erf(abs(z) / math.sqrt(2.0))))


def cohen_d(a, b):
    a = [x for x in a if x is not None]
    b = [x for x in b if x is not None]
    if len(a) < 2 or len(b) < 2:
        return None
    sa = stdev(a)
    sb = stdev(b)
    pooled_num = (len(a) - 1) * sa * sa + (len(b) - 1) * sb * sb
    pooled_den = len(a) + len(b) - 2
    if pooled_den <= 0 or pooled_num <= 0:
        return None
    pooled = math.sqrt(pooled_num / pooled_den)
    return (mean(b) - mean(a)) / pooled if pooled else None


def welch_p_approx(a, b):
    a = [x for x in a if x is not None]
    b = [x for x in b if x is not None]
    if len(a) < 2 or len(b) < 2:
        return None
    va = stdev(a) ** 2
    vb = stdev(b) ** 2
    se = math.sqrt(va / len(a) + vb / len(b))
    if se == 0:
        return None
    t = (mean(b) - mean(a)) / se
    return normal_p_from_z(t)


def latest_test_scores(rows):
    latest = {}
    for row in rows:
        key = (row.get("participant_id"), row.get("condition"), row.get("session_id"), row.get("phase"), row.get("item_id"))
        latest[key] = row
    by_phase = defaultdict(lambda: {"score": 0.0, "max_score": 0.0})
    for (pid, condition, sid, phase, _item_id), row in latest.items():
        key = (pid, condition, sid, phase)
        by_phase[key]["score"] += to_float(row.get("score")) or 0.0
        by_phase[key]["max_score"] += to_float(row.get("max_score")) or 0.0
    result = {}
    for (pid, condition, sid, phase), data in by_phase.items():
        pct = data["score"] / data["max_score"] * 100.0 if data["max_score"] else None
        result[(pid, condition, sid, phase)] = pct
    return result


def task_metrics(events):
    grouped = defaultdict(list)
    interaction_counts = defaultdict(lambda: defaultdict(int))
    followup_done = defaultdict(int)
    for ev in events:
        pid = ev.get("participant_id")
        condition = ev.get("condition")
        sid = ev.get("session_id")
        qid = ev.get("qid")
        if not pid or not condition or not sid or qid not in TASK_IDS:
            continue
        key = (pid, condition, sid, qid)
        et = ev.get("event_type")
        if et == "answer_result":
            grouped[key].append(ev)
        elif et in {"parameter_change", "switch_toggle", "causal_chain_next", "causal_chain_prev", "causal_chain_auto_toggle", "followup_request", "followup_mcq_submit", "followup_param_complete"}:
            interaction_counts[key][et] += 1
        if et == "followup_param_complete":
            followup_done[key] += 1
        if et == "followup_mcq_submit" and (ev.get("payload") or {}).get("correct"):
            followup_done[key] += 1

    records = []
    for key, attempts in grouped.items():
        pid, condition, sid, qid = key
        first = attempts[0]
        completed = [ev for ev in attempts if (ev.get("payload") or {}).get("task_completed")]
        final = completed[-1] if completed else attempts[-1]
        first_payload = first.get("payload") or {}
        final_payload = final.get("payload") or {}
        attempt_count = to_float(final_payload.get("attempt_index")) or len(attempts)
        completion_ms = to_float(final_payload.get("completion_ms"))
        records.append({
            "participant_id": pid,
            "condition": condition,
            "session_id": sid,
            "qid": qid,
            "first_attempt_correct": 1.0 if first_payload.get("correct") else 0.0,
            "task_completed": 1.0 if final_payload.get("task_completed") else 0.0,
            "attempts": attempt_count,
            "retries": to_float(final_payload.get("retries")) if final_payload.get("retries") is not None else max(0.0, attempt_count - 1.0),
            "completion_time_s": completion_ms / 1000.0 if completion_ms is not None else None,
            "parameter_changes": interaction_counts[key].get("parameter_change", 0),
            "switch_toggles": interaction_counts[key].get("switch_toggle", 0),
            "causal_chain_events": sum(interaction_counts[key].get(name, 0) for name in ["causal_chain_next", "causal_chain_prev", "causal_chain_auto_toggle"]),
            "followup_requests": interaction_counts[key].get("followup_request", 0),
            "followup_submissions": interaction_counts[key].get("followup_mcq_submit", 0) + interaction_counts[key].get("followup_param_complete", 0),
            "followup_completed": followup_done[key],
        })
    return records


def questionnaire_metrics(rows):
    latest = {}
    for row in rows:
        key = (row.get("participant_id"), row.get("condition"), row.get("session_id"), row.get("item_id"), row.get("notes"))
        latest[key] = row
    by_participant = defaultdict(lambda: defaultdict(list))
    sus_items = defaultdict(list)
    component_items = defaultdict(lambda: defaultdict(list))
    for (pid, condition, sid, _item_id, _notes), row in latest.items():
        if not pid:
            continue
        value = to_float(row.get("response_value"))
        instrument = row.get("instrument")
        subscale = row.get("subscale")
        key = (pid, condition, sid)
        if value is None:
            continue
        scale_min = to_float(row.get("scale_min"))
        scale_max = to_float(row.get("scale_max"))
        scored = value
        if is_true(row.get("reverse_scored")) and scale_min is not None and scale_max is not None:
            scored = scale_min + scale_max - value
        if instrument == "Paas":
            by_participant[key]["paas_mental_effort"].append(value)
        elif instrument == "IMI":
            by_participant[key][f"imi_{subscale}"].append(scored)
        elif instrument == "SUS":
            sus_items[key].append((value, is_true(row.get("reverse_scored")), scale_min or 1.0, scale_max or 5.0))
        elif instrument == "component_feedback":
            component_items[key][subscale].append(value)

    result = {}
    for key, buckets in by_participant.items():
        result.setdefault(key, {})
        for name, values in buckets.items():
            result[key][name] = mean_or_none(values)
    for key, values in sus_items.items():
        if len(values) >= 8:
            total = 0.0
            for value, reverse, scale_min, scale_max in values:
                total += (scale_max - value) if reverse else (value - scale_min)
            result.setdefault(key, {})["sus"] = total * 2.5
    for key, buckets in component_items.items():
        for name, values in buckets.items():
            result.setdefault(key, {})[f"component_{name}"] = mean_or_none(values)
    return result


def participant_metrics(task_rows, test_scores, questionnaire):
    task_by_participant = defaultdict(list)
    for row in task_rows:
        task_by_participant[(row["participant_id"], row["condition"], row["session_id"])].append(row)
    participant_keys = set(task_by_participant) | {k[:3] for k in test_scores} | set(questionnaire)
    out = []
    for pid, condition, sid in sorted(participant_keys):
        tasks = task_by_participant.get((pid, condition, sid), [])
        row = {
            "participant_id": pid,
            "condition": condition,
            "session_id": sid,
            "tasks_completed": sum(1 for t in tasks if t.get("task_completed") == 1.0),
            "first_attempt_accuracy_pct": (mean([t["first_attempt_correct"] for t in tasks]) * 100.0) if tasks else None,
            "completion_time_s_per_task": mean_or_none([t.get("completion_time_s") for t in tasks]),
            "retries_per_task": mean_or_none([t.get("retries") for t in tasks]),
            "parameter_adjustments": sum(t.get("parameter_changes", 0) for t in tasks),
            "switch_operations": sum(t.get("switch_toggles", 0) for t in tasks),
            "followup_completed": sum(t.get("followup_completed", 0) for t in tasks),
            "pretest_pct": test_scores.get((pid, condition, sid, "pretest")),
            "posttest_pct": test_scores.get((pid, condition, sid, "posttest")),
            "transfer_pct": test_scores.get((pid, condition, sid, "transfer")),
        }
        if row["pretest_pct"] is not None and row["posttest_pct"] is not None:
            row["learning_gain_pct"] = row["posttest_pct"] - row["pretest_pct"]
        else:
            row["learning_gain_pct"] = None
        row.update(questionnaire.get((pid, condition, sid), {}))
        out.append(row)
    return out


def table2_summary(participant_rows):
    measures = [
        ("Pre-test (%)", "pretest_pct"),
        ("Post-test (%)", "posttest_pct"),
        ("Learning gain", "learning_gain_pct"),
        ("Transfer test (%)", "transfer_pct"),
        ("First-attempt accuracy (%)", "first_attempt_accuracy_pct"),
        ("Completion time (s/task)", "completion_time_s_per_task"),
        ("Retries (per task)", "retries_per_task"),
        ("Paas mental effort", "paas_mental_effort"),
        ("IMI interest/enjoyment", "imi_interest_enjoyment"),
        ("IMI value/usefulness", "imi_value_usefulness"),
        ("SUS", "sus"),
    ]
    rows = []
    for label, field in measures:
        control = [to_float(r.get(field)) for r in participant_rows if r.get("condition") == "control"]
        exp = [to_float(r.get(field)) for r in participant_rows if r.get("condition") == "experimental"]
        control_vals = [v for v in control if v is not None]
        exp_vals = [v for v in exp if v is not None]
        rows.append({
            "measure": label,
            "control_n": len(control_vals),
            "control_m": fmt(mean_or_none(control_vals)),
            "control_sd": fmt(sd_or_none(control_vals)),
            "circututor_n": len(exp_vals),
            "circututor_m": fmt(mean_or_none(exp_vals)),
            "circututor_sd": fmt(sd_or_none(exp_vals)),
            "cohen_d_exp_minus_control": fmt(cohen_d(control_vals, exp_vals)),
            "welch_p_normal_approx": fmt(welch_p_approx(control_vals, exp_vals)),
        })
    return rows


def table3_summary(questionnaire_rows, expert_rows):
    rows = []
    dims = [
        ("Expert review", "physical_correctness"),
        ("Expert review", "diagnostic_accuracy"),
        ("Expert review", "clarity"),
        ("Expert review", "causal_completeness"),
        ("Expert review", "remedial_relevance"),
    ]
    for group, field in dims:
        vals = [to_float(r.get(field)) for r in expert_rows]
        vals = [v for v in vals if v is not None]
        rows.append({
            "group": group,
            "measure": field,
            "n": len(vals),
            "m": fmt(mean_or_none(vals)),
            "sd": fmt(sd_or_none(vals)),
            "pct_ge_4": fmt((sum(1 for v in vals if v >= 4) / len(vals) * 100.0) if vals else None),
        })

    latest = {}
    for row in questionnaire_rows:
        if row.get("instrument") != "component_feedback":
            continue
        key = (row.get("participant_id"), row.get("session_id"), row.get("item_id"))
        latest[key] = row
    by_subscale = defaultdict(list)
    for row in latest.values():
        value = to_float(row.get("response_value"))
        if value is not None:
            by_subscale[row.get("subscale")].append(value)
    for subscale in ["comparison", "causal_chain", "diagnosis", "followup"]:
        vals = by_subscale.get(subscale, [])
        rows.append({
            "group": "Learner feedback",
            "measure": subscale,
            "n": len(vals),
            "m": fmt(mean_or_none(vals)),
            "sd": fmt(sd_or_none(vals)),
            "pct_ge_4": fmt((sum(1 for v in vals if v >= 4) / len(vals) * 100.0) if vals else None),
        })
    return rows


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--out", type=Path, default=None)
    args = parser.parse_args()
    root = args.root
    out_dir = args.out or (root / "outputs" / "study_analysis")

    event_rows = read_jsonl(root / "data" / "logs" / "experiment_events.jsonl")
    test_rows = read_csv(root / "data" / "experiment_tables" / "test_scores.csv")
    questionnaire_rows = read_csv(root / "data" / "experiment_tables" / "questionnaire_responses.csv")
    expert_rows = read_csv(root / "data" / "experiment_tables" / "expert_ratings.csv")

    task_rows = task_metrics(event_rows)
    tests = latest_test_scores(test_rows)
    questionnaire = questionnaire_metrics(questionnaire_rows)
    participants = participant_metrics(task_rows, tests, questionnaire)
    table2 = table2_summary(participants)
    table3 = table3_summary(questionnaire_rows, expert_rows)

    participant_fields = [
        "participant_id", "condition", "session_id", "tasks_completed",
        "pretest_pct", "posttest_pct", "learning_gain_pct", "transfer_pct",
        "first_attempt_accuracy_pct", "completion_time_s_per_task", "retries_per_task",
        "parameter_adjustments", "switch_operations", "followup_completed",
        "paas_mental_effort", "imi_interest_enjoyment", "imi_value_usefulness", "sus",
    ]
    write_csv(out_dir / "task_level_metrics.csv", list(task_rows[0].keys()) if task_rows else ["participant_id", "condition", "session_id", "qid"], task_rows)
    write_csv(out_dir / "participant_metrics.csv", participant_fields, participants)
    write_csv(out_dir / "table2_summary.csv", list(table2[0].keys()), table2)
    write_csv(out_dir / "table3_summary.csv", list(table3[0].keys()), table3)
    (out_dir / "analysis_notes.txt").write_text(
        "Table2 p-values are normal approximations to Welch t-tests. "
        "Use R, scipy, or statsmodels for final ANCOVA and mixed-effects models before filling the paper.\n",
        encoding="utf-8",
    )
    print(f"Wrote study analysis tables to {out_dir}")


if __name__ == "__main__":
    main()
