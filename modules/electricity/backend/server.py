"""
Dynamic Circuit Tutor —— Flask 后端入口
========================================

第二步范围（仅"快速层"）：
  GET  /                         —— 题目列表
  GET  /q/<qid>                  —— 渲染指定题目页面
  POST /api/simulate             —— body: {qid, overrides} → 返回所有节点电压/元件功率
  POST /api/answer               —— body: {qid, choice}    → 返回是否正确（GIF 路径暂留空，第三步再接）

题目数据：data/questions/<qid>.json
"""

import csv
import json
import os
import uuid
import threading
import traceback
from datetime import datetime, timezone
from pathlib import Path
from difflib import SequenceMatcher
from urllib.parse import urlencode

from flask import Flask, jsonify, redirect, render_template, request, send_from_directory, url_for

from modules.physics_engine import simulate
from modules.diagnosis import diagnose, generate_followup
try:
    from modules.llm_gen import diagnose_with_llm, generate_exercise_with_llm, prepare_diagram_spec
except Exception:
    diagnose_with_llm = None
    generate_exercise_with_llm = None
    prepare_diagram_spec = None

try:
    from modules.diffusion_service import stylize_diagram
except Exception:
    stylize_diagram = None

ROOT = Path(__file__).resolve().parent
QUESTIONS_DIR = ROOT / "data" / "questions"
STUDY_DIR = ROOT / "data" / "study"
STUDY_CONFIG_PATH = STUDY_DIR / "study_config.json"
CACHE_DIR = ROOT / "data" / "cache"
LOG_DIR = ROOT / "data" / "logs"
EVENT_LOG_PATH = LOG_DIR / "experiment_events.jsonl"
CASE_LOG_PATH = LOG_DIR / "expert_cases.jsonl"
EXPERIMENT_TABLE_DIR = ROOT / "data" / "experiment_tables"
PARTICIPANTS_CSV = EXPERIMENT_TABLE_DIR / "participants.csv"
TEST_SCORES_CSV = EXPERIMENT_TABLE_DIR / "test_scores.csv"
QUESTIONNAIRE_CSV = EXPERIMENT_TABLE_DIR / "questionnaire_responses.csv"
EXPERT_RATINGS_CSV = EXPERIMENT_TABLE_DIR / "expert_ratings.csv"
EXPERT_PACKET_CSV = ROOT / "outputs" / "expert_review" / "expert_case_packet.csv"

PARTICIPANT_FIELDS = [
    "participant_id", "condition", "assigned_group", "age", "gender",
    "education_level", "prior_physics_course", "prior_circuit_experience", "notes",
]
TEST_SCORE_FIELDS = [
    "participant_id", "condition", "session_id", "phase", "item_id", "item_type",
    "concept", "answer", "correct_answer", "score", "max_score", "response_time_s", "notes",
]
QUESTIONNAIRE_FIELDS = [
    "participant_id", "condition", "session_id", "instrument", "subscale",
    "item_id", "item_text", "response_value", "scale_min", "scale_max",
    "reverse_scored", "notes",
]
EXPERT_RATING_FIELDS = [
    "case_id", "expert_id", "participant_id", "condition", "session_id",
    "qid", "student_choice", "diagnosis_code", "followup_id",
    "physical_correctness", "diagnostic_accuracy", "clarity",
    "causal_completeness", "remedial_relevance", "comments",
]
EXPERT_RATING_DIMENSIONS = [
    "physical_correctness", "diagnostic_accuracy", "clarity",
    "causal_completeness", "remedial_relevance",
]


def _options_similarity(new_opts, orig_opts):
    if not new_opts or not orig_opts:
        return 0.0
    ratios = []
    for no in new_opts:
        text_new = (no.get("text") or "").strip()
        if not text_new:
            continue
        best = 0.0
        for oo in orig_opts:
            text_old = (oo.get("text") or "").strip()
            if not text_old:
                continue
            best = max(best, SequenceMatcher(None, text_new, text_old).ratio())
        if best:
            ratios.append(best)
    return max(ratios) if ratios else 0.0


def _validate_generated_exercise(qcfg, diagnosis, exercise):
    """Return (exercise, warnings). Fallback to rule-based if invalid."""
    warnings = []
    if not isinstance(exercise, dict):
        return None, ["exercise_not_dict"]

    ex = exercise
    ex_type = ex.get("type")
    original_options = qcfg.get("options", [])

    if ex_type == "mcq":
        opts = ex.get("options") or []
        if len(opts) < 4 or len({o.get("key") for o in opts}) < 4:
            warnings.append("mcq_options_invalid")
        similarity = _options_similarity(opts, original_options)
        if similarity >= 0.88:
            warnings.append("mcq_too_similar")
        answer_key = ex.get("answer_key")
        if not answer_key or answer_key not in {o.get("key") for o in opts}:
            warnings.append("mcq_missing_answer")
    elif ex_type == "param":
        conds = ex.get("conditions") or []
        if not conds:
            warnings.append("param_missing_conditions")

    # diagram spec must contain overlays
    dspec = ex.get("diagram_spec") or {}
    if not dspec.get("focus_regions") and not dspec.get("callouts"):
        warnings.append("diagram_missing_overlays")

    if warnings:
        return None, warnings

    notes = ex.setdefault("notes", {})
    notes["diagnosis_code"] = diagnosis.get("code")
    return ex, warnings

app = Flask(
    __name__,
    template_folder=str(ROOT / "templates"),
    static_folder=str(ROOT / "static"),
)

# 程序化渲染版本（用于缓存名区分，避免旧版缓存命中）
PROG_RENDER_VER = "v4"
_log_lock = threading.Lock()


def _coerce_overrides(value):
    return value if isinstance(value, dict) else {}


def _switch_overrides(overrides, switch_id, closed):
    merged = dict(_coerce_overrides(overrides))
    if switch_id:
        merged[switch_id] = bool(closed)
    return merged


def _write_jsonl(path, record):
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    with _log_lock:
        with open(path, "a", encoding="utf-8") as f:
            f.write(json.dumps(record, ensure_ascii=False) + chr(10))


def _append_csv_rows(path, fieldnames, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with _log_lock:
        has_header = path.exists() and path.stat().st_size > 0
        with open(path, "a", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames, extrasaction="ignore")
            if not has_header:
                writer.writeheader()
            for row in rows:
                writer.writerow({field: row.get(field, "") for field in fieldnames})


def _read_csv_rows(path):
    if not path.exists() or path.stat().st_size == 0:
        return []
    with open(path, "r", encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def _write_csv_rows(path, fieldnames, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with _log_lock:
        with open(path, "w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames, extrasaction="ignore")
            writer.writeheader()
            for row in rows:
                writer.writerow({field: row.get(field, "") for field in fieldnames})


def _load_expert_packet():
    return _read_csv_rows(EXPERT_PACKET_CSV)


def _expert_rating_rows():
    return _read_csv_rows(EXPERT_RATINGS_CSV)


def _expert_rating_lookup(expert_id):
    return {
        row.get("case_id"): row
        for row in _expert_rating_rows()
        if row.get("expert_id") == expert_id and row.get("case_id")
    }


def _expert_progress(expert_id, cases=None):
    cases = cases if cases is not None else _load_expert_packet()
    rated = _expert_rating_lookup(expert_id)
    total = len(cases)
    done = sum(1 for case in cases if case.get("case_id") in rated)
    return {"done": done, "total": total}


def _coerce_expert_score(value, allow_blank=False):
    if value in (None, ""):
        if allow_blank:
            return ""
        raise ValueError("missing score")
    try:
        score = int(value)
    except (TypeError, ValueError) as exc:
        raise ValueError("score must be an integer") from exc
    if score < 1 or score > 5:
        raise ValueError("score must be between 1 and 5")
    return str(score)


def _upsert_expert_rating(row):
    existing = _expert_rating_rows()
    replaced = False
    out = []
    for old in existing:
        if old.get("case_id") == row.get("case_id") and old.get("expert_id") == row.get("expert_id"):
            out.append(row)
            replaced = True
        else:
            out.append(old)
    if not replaced:
        out.append(row)
    _write_csv_rows(EXPERT_RATINGS_CSV, EXPERT_RATING_FIELDS, out)


def _load_study_config():
    with open(STUDY_CONFIG_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def _study_task_ids():
    try:
        cfg = _load_study_config()
        task_ids = cfg.get("learning_tasks") or ["q2", "q25", "q26", "q29"]
    except Exception:
        task_ids = ["q2", "q25", "q26", "q29"]
    return [qid for qid in task_ids if qid in QUESTIONS]


def _normalize_condition(value):
    value = (value or "").strip().lower()
    return value if value in {"control", "experimental"} else None


def _study_args_from_request():
    pid = (
        request.args.get("pid")
        or request.args.get("participant_id")
        or f"p_{uuid.uuid4().hex[:8]}"
    )
    sid = (
        request.args.get("sid")
        or request.args.get("session_id")
        or f"s_{uuid.uuid4().hex[:10]}"
    )
    condition = _normalize_condition(request.args.get("condition") or request.args.get("group"))
    if condition is None:
        condition = "experimental" if uuid.uuid4().int % 2 else "control"
    return {"pid": pid, "sid": sid, "condition": condition}


def _study_query(args=None):
    args = args or _study_args_from_request()
    return urlencode({"pid": args["pid"], "sid": args["sid"], "condition": args["condition"]})


def _request_ids(data):
    return {
        "participant_id": data.get("participant_id") or data.get("pid"),
        "condition": _normalize_condition(data.get("condition") or data.get("group")) or data.get("condition"),
        "session_id": data.get("session_id") or data.get("sid"),
    }


def _request_context(data, qid=None):
    return {
        "participant_id": data.get("participant_id"),
        "condition": data.get("condition"),
        "session_id": data.get("session_id"),
        "stage": data.get("stage") or "learning_task",
        "qid": qid or data.get("qid"),
        "client_time": data.get("timestamp"),
        "elapsed_ms": data.get("elapsed_ms"),
    }


def _question_snapshot(q):
    return {
        "id": q.get("id"),
        "title": q.get("title"),
        "stem": q.get("stem"),
        "components": q.get("components", []),
        "switch_id": q.get("switch_id"),
        "bulbs": q.get("bulbs", []),
        "options": q.get("options", []),
        "image": q.get("image"),
        "reference_image": q.get("reference_image"),
        "comparison": q.get("comparison"),
        "feedback_explanation": q.get("feedback_explanation"),
    }


def _find_component_default(components, cid):
    for comp in components or []:
        if comp.get("id") == cid:
            if comp.get("type", "").upper() == "SW":
                return bool(comp.get("closed", False))
            return comp.get("value")
    return None


def _state_overrides(base_overrides, components, state_cfg):
    merged = dict(_coerce_overrides(base_overrides))
    for key, value in (state_cfg.get("overrides") or {}).items():
        merged[key] = value
    for key, spec in (state_cfg.get("adjustments") or {}).items():
        if not isinstance(spec, dict):
            continue
        base = merged.get(key, _find_component_default(components, key))
        try:
            base = float(base)
        except (TypeError, ValueError):
            continue
        op = spec.get("op")
        if op == "scale":
            merged[key] = base * float(spec.get("factor", 1.0))
        elif op == "add":
            merged[key] = base + float(spec.get("value", 0.0))
        elif op == "set":
            merged[key] = float(spec.get("value", base))
    return merged


def _comparison_labels(q):
    comp = q.get("comparison") or {}
    before_cfg = comp.get("before") or {}
    after_cfg = comp.get("after") or {}
    if comp:
        return {
            "before": before_cfg.get("label") or "Before",
            "after": after_cfg.get("label") or "After",
        }
    if q.get("switch_id"):
        return {"before": "Switch Open (initial state)", "after": "Switch Closed (actual outcome)"}
    return {"before": "Before", "after": "After"}


def _simulate_comparison(q, overrides, qid):
    comp = q.get("comparison") or {}
    if comp:
        before_cfg = comp.get("before") or {}
        after_cfg = comp.get("after") or {}
        before_components = before_cfg.get("components") or q.get("components", [])
        after_components = after_cfg.get("components") or q.get("components", [])
        before_overrides = _state_overrides(overrides, before_components, before_cfg)
        after_overrides = _state_overrides(overrides, after_components, after_cfg)
        physics_before = simulate(before_components, overrides=before_overrides, circuit_name=f"{qid}_before")
        physics_after = simulate(after_components, overrides=after_overrides, circuit_name=f"{qid}_after")
        return physics_before, physics_after, _comparison_labels(q)

    switch_id = q.get("switch_id")
    components = q.get("components", [])
    if switch_id:
        physics_before = simulate(components, overrides=_switch_overrides(overrides, switch_id, False), circuit_name=f"{qid}_open")
        physics_after = simulate(components, overrides=_switch_overrides(overrides, switch_id, True), circuit_name=f"{qid}_close")
    else:
        physics_before = simulate(components, overrides=overrides, circuit_name=f"{qid}_before")
        physics_after = simulate(components, overrides=overrides, circuit_name=f"{qid}_after")
    return physics_before, physics_after, _comparison_labels(q)


def _build_expert_case_record(
    data,
    q,
    opt,
    correct_opt,
    overrides,
    physics_before,
    physics_after,
    diagnosis,
    case_id,
    case_type,
    comparison_labels=None,
    followup_exercise=None,
    followup_strategy=None,
):
    context = _request_context(data, q.get("id"))
    return {
        "server_time": datetime.now(timezone.utc).isoformat(),
        "case_id": case_id,
        "case_type": case_type,
        **context,
        "attempt_index": data.get("attempt_index"),
        "first_attempt": data.get("first_attempt"),
        "overrides": _coerce_overrides(overrides),
        "original_task": _question_snapshot(q),
        "student_answer": {
            "choice": opt.get("key"),
            "text": opt.get("text"),
            "correct": bool(opt.get("correct")),
        },
        "correct_answer": {
            "choice": correct_opt.get("key"),
            "text": correct_opt.get("text"),
        },
        "simulation_ground_truth": {
            "physics_before": physics_before,
            "physics_after": physics_after,
            "bulbs": q.get("bulbs", []),
            "switch_id": q.get("switch_id"),
        },
        "comparison_feedback": {
            "type": "before_after_physics",
            "source": "PySpice",
            "labels": comparison_labels or _comparison_labels(q),
            "explanation": q.get("feedback_explanation"),
            "physics_before": physics_before,
            "physics_after": physics_after,
        },
        "causal_chain": q.get("causal_chain", []),
        "diagnosis": diagnosis,
        "followup_strategy": followup_strategy,
        "followup_exercise": followup_exercise,
    }

# ---------- 题目加载（启动时一次性读盘） ----------

def _load_questions():
    qs = {}
    if not QUESTIONS_DIR.exists():
        return qs
    for fp in QUESTIONS_DIR.glob("*.json"):
        with open(fp, "r", encoding="utf-8") as f:
            cfg = json.load(f)
        qs[cfg["id"]] = cfg
    return qs

QUESTIONS = _load_questions()
print(f"[server] 已加载 {len(QUESTIONS)} 道题目: {list(QUESTIONS.keys())}")


# ---------- 路由 ----------

@app.route("/")
def index():
    query_string = request.query_string.decode("utf-8")
    study_query = query_string if query_string else _study_query()
    return render_template(
        "index.html",
        questions=list(QUESTIONS.values()),
        query_string=query_string,
        study_query=study_query,
    )


@app.route("/study")
def study_home():
    args = _study_args_from_request()
    expected_query = _study_query(args)
    if request.query_string.decode("utf-8") != expected_query:
        return redirect(url_for("study_home") + "?" + expected_query)

    task_ids = _study_task_ids()
    tasks = [QUESTIONS[qid] for qid in task_ids]
    return render_template(
        "study.html",
        tasks=tasks,
        query_args=args,
        query_string=expected_query,
    )


@app.route("/study/test/<phase>")
def study_test_page(phase):
    cfg = _load_study_config()
    phase_cfg = (cfg.get("test_phases") or {}).get(phase)
    if phase_cfg is None:
        return f"Unknown study test phase: {phase}", 404
    args = _study_args_from_request()
    return render_template(
        "test.html",
        phase=phase,
        phase_cfg=phase_cfg,
        query_args=args,
        query_string=_study_query(args),
    )


@app.route("/study/questionnaire")
def study_questionnaire_page():
    cfg = _load_study_config()
    args = _study_args_from_request()
    condition = args["condition"]
    items = []
    for item in (cfg.get("questionnaire") or {}).get("items", []):
        if item.get("condition") == "experimental_only" and condition != "experimental":
            continue
        if item.get("condition") == "control_only" and condition != "control":
            continue
        items.append(item)
    return render_template(
        "questionnaire.html",
        items=items,
        query_args=args,
        query_string=_study_query(args),
    )


@app.route("/expert_review")
def expert_review_page():
    expert_id = (request.args.get("expert_id") or request.args.get("expert") or "phy01").strip()
    cases = _load_expert_packet()
    ratings = _expert_rating_lookup(expert_id)
    progress = _expert_progress(expert_id, cases)
    return render_template(
        "expert_review.html",
        expert_id=expert_id,
        cases=cases,
        cases_json=json.dumps(cases, ensure_ascii=False),
        ratings_json=json.dumps(ratings, ensure_ascii=False),
        progress=progress,
    )


@app.post("/api/expert_review/rating")
def api_expert_review_rating():
    data = request.get_json(force=True)
    expert_id = (data.get("expert_id") or "").strip()
    case_id = (data.get("case_id") or "").strip()
    if not expert_id or not case_id:
        return jsonify({"error": "expert_id and case_id are required"}), 400

    cases = _load_expert_packet()
    case = next((row for row in cases if row.get("case_id") == case_id), None)
    if case is None:
        return jsonify({"error": "unknown expert review case"}), 404

    row = {
        "case_id": case_id,
        "expert_id": expert_id,
        "participant_id": case.get("participant_id", ""),
        "condition": case.get("condition", ""),
        "session_id": case.get("session_id", ""),
        "qid": case.get("qid", ""),
        "student_choice": case.get("student_choice", ""),
        "diagnosis_code": case.get("diagnosis_code", ""),
        "followup_id": case.get("followup_id", ""),
        "comments": data.get("comments", ""),
    }

    for dim in EXPERT_RATING_DIMENSIONS:
        allow_blank = dim == "remedial_relevance" and case.get("remedial_relevance_applicable") != "yes"
        try:
            row[dim] = _coerce_expert_score(data.get(dim), allow_blank=allow_blank)
        except ValueError as exc:
            return jsonify({"error": f"{dim}: {exc}"}), 400

    _upsert_expert_rating(row)
    return jsonify({"ok": True, "progress": _expert_progress(expert_id, cases)})


@app.route("/q/<qid>")
def question_page(qid):
    if qid not in QUESTIONS:
        return f"Question {qid} not found", 404
    cfg = QUESTIONS[qid]
    query_string = request.query_string.decode("utf-8")
    return render_template(
        "simulation.html",
        q=cfg,
        q_json=json.dumps(cfg, ensure_ascii=False),
        query_string=query_string,
        study_tasks_json=json.dumps(_study_task_ids(), ensure_ascii=False),
    )


@app.route("/question_image/<qid>")
def question_image(qid):
    if qid not in QUESTIONS:
        return f"Question {qid} not found", 404
    rel = QUESTIONS[qid].get("reference_image") or QUESTIONS[qid].get("image")
    if not rel:
        return "Question image not configured", 404
    img_path = (ROOT / rel).resolve()
    try:
        img_path.relative_to(ROOT)
    except ValueError:
        return "Invalid image path", 400
    if not img_path.exists():
        return "Question image not found", 404
    return send_from_directory(str(img_path.parent), img_path.name)


@app.post("/api/log")
def api_log():
    data = request.get_json(silent=True) or {}
    event = {
        "server_time": datetime.now(timezone.utc).isoformat(),
        "client_time": data.get("timestamp"),
        "participant_id": data.get("participant_id"),
        "condition": data.get("condition"),
        "session_id": data.get("session_id"),
        "stage": data.get("stage"),
        "qid": data.get("qid"),
        "case_id": data.get("case_id"),
        "event_type": data.get("event_type"),
        "elapsed_ms": data.get("elapsed_ms"),
        "overrides": _coerce_overrides(data.get("overrides", {})),
        "payload": data.get("payload", {}),
        "remote_addr": request.headers.get("X-Forwarded-For", request.remote_addr),
        "user_agent": request.headers.get("User-Agent", ""),
    }
    _write_jsonl(EVENT_LOG_PATH, event)
    return jsonify({"ok": True})


@app.post("/api/study/participant")
def api_study_participant():
    data = request.get_json(force=True)
    ids = _request_ids(data)
    row = {
        "participant_id": ids["participant_id"],
        "condition": ids["condition"],
        "assigned_group": ids["condition"],
        "age": data.get("age", ""),
        "gender": data.get("gender", ""),
        "education_level": data.get("education_level", ""),
        "prior_physics_course": data.get("prior_physics_course", ""),
        "prior_circuit_experience": data.get("prior_circuit_experience", ""),
        "notes": data.get("notes", ""),
    }
    _append_csv_rows(PARTICIPANTS_CSV, PARTICIPANT_FIELDS, [row])
    _write_jsonl(EVENT_LOG_PATH, {
        "server_time": datetime.now(timezone.utc).isoformat(),
        "client_time": data.get("timestamp"),
        **ids,
        "stage": "participant_profile",
        "qid": None,
        "case_id": None,
        "event_type": "participant_profile_submit",
        "elapsed_ms": data.get("elapsed_ms"),
        "overrides": {},
        "payload": {"consent": bool(data.get("consent")), "assigned_group": ids["condition"]},
        "remote_addr": request.headers.get("X-Forwarded-For", request.remote_addr),
        "user_agent": request.headers.get("User-Agent", ""),
    })
    return jsonify({"ok": True})


@app.post("/api/study/test")
def api_study_test():
    data = request.get_json(force=True)
    ids = _request_ids(data)
    phase = data.get("phase")
    cfg = _load_study_config()
    phase_cfg = (cfg.get("test_phases") or {}).get(phase)
    if phase_cfg is None:
        return jsonify({"error": f"unknown phase: {phase}"}), 404

    responses = data.get("responses") or {}
    response_time_s = data.get("response_time_s", "")
    rows = []
    score_total = 0.0
    max_total = 0.0
    for item in phase_cfg.get("items", []):
        item_id = item.get("item_id")
        answer = responses.get(item_id, "")
        correct = item.get("correct_answer", "")
        max_score = float(item.get("max_score", 1))
        score = max_score if str(answer) == str(correct) else 0.0
        score_total += score
        max_total += max_score
        rows.append({
            **ids,
            "phase": phase,
            "item_id": item_id,
            "item_type": item.get("item_type", "mcq"),
            "concept": item.get("concept", ""),
            "answer": answer,
            "correct_answer": correct,
            "score": score,
            "max_score": max_score,
            "response_time_s": response_time_s,
            "notes": item.get("prompt", ""),
        })
    _append_csv_rows(TEST_SCORES_CSV, TEST_SCORE_FIELDS, rows)
    _write_jsonl(EVENT_LOG_PATH, {
        "server_time": datetime.now(timezone.utc).isoformat(),
        "client_time": data.get("timestamp"),
        **ids,
        "stage": phase,
        "qid": None,
        "case_id": None,
        "event_type": "test_submit",
        "elapsed_ms": data.get("elapsed_ms"),
        "overrides": {},
        "payload": {"phase": phase, "score": score_total, "max_score": max_total},
        "remote_addr": request.headers.get("X-Forwarded-For", request.remote_addr),
        "user_agent": request.headers.get("User-Agent", ""),
    })
    pct = (score_total / max_total * 100.0) if max_total else 0.0
    return jsonify({"ok": True, "score": score_total, "max_score": max_total, "percent": pct})


@app.post("/api/study/questionnaire")
def api_study_questionnaire():
    data = request.get_json(force=True)
    ids = _request_ids(data)
    qid = data.get("qid")
    rows = []
    for item in data.get("responses") or []:
        notes = item.get("notes") or data.get("notes") or ""
        if qid and "qid=" not in str(notes):
            notes = (str(notes) + f"; qid={qid}").strip("; ")
        rows.append({
            **ids,
            "instrument": item.get("instrument", ""),
            "subscale": item.get("subscale", ""),
            "item_id": item.get("item_id", ""),
            "item_text": item.get("item_text", ""),
            "response_value": item.get("response_value", ""),
            "scale_min": item.get("scale_min", ""),
            "scale_max": item.get("scale_max", ""),
            "reverse_scored": item.get("reverse_scored", False),
            "notes": notes,
        })
    _append_csv_rows(QUESTIONNAIRE_CSV, QUESTIONNAIRE_FIELDS, rows)
    _write_jsonl(EVENT_LOG_PATH, {
        "server_time": datetime.now(timezone.utc).isoformat(),
        "client_time": data.get("timestamp"),
        **ids,
        "stage": data.get("stage") or "questionnaire",
        "qid": qid,
        "case_id": data.get("case_id"),
        "event_type": data.get("event_type") or "questionnaire_submit",
        "elapsed_ms": data.get("elapsed_ms"),
        "overrides": {},
        "payload": {"items": len(rows), "instrument": data.get("instrument")},
        "remote_addr": request.headers.get("X-Forwarded-For", request.remote_addr),
        "user_agent": request.headers.get("User-Agent", ""),
    })
    return jsonify({"ok": True, "items": len(rows)})


@app.post("/api/simulate")
def api_simulate():
    """
    body: {"qid": "q29", "overrides": {"1": 12.0, "A": 10.0, "S": true}}
    返回 simulate() 的原始结果。
    """
    data = request.get_json(force=True)
    qid = data.get("qid")
    overrides = _coerce_overrides(data.get("overrides", {}))

    if qid not in QUESTIONS:
        return jsonify({"error": f"unknown qid: {qid}"}), 404

    q = QUESTIONS[qid]
    comp = q.get("comparison") or {}
    after_cfg = comp.get("after") or {}
    components = q.get("components") or after_cfg.get("components", [])

    # JSON 里 switch overrides 是 bool，电源/电阻是数字；simulate 内部已正确分发
    try:
        result = simulate(components, overrides=overrides, circuit_name=qid)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
    return jsonify(result)


@app.post("/api/answer")
def api_answer():
    """
    body: {"qid": "q29", "choice": "A", "overrides": {...}}
    返回是否正确 + 开关闭合前/后的真实物理数据，供前端渲染对比面板。
    """
    data = request.get_json(force=True)
    qid = data.get("qid")
    choice = data.get("choice")
    overrides = _coerce_overrides(data.get("overrides", {}))
    case_id = data.get("case_id") or str(uuid.uuid4())[:12]

    if qid not in QUESTIONS:
        return jsonify({"error": "unknown qid"}), 404

    q = QUESTIONS[qid]
    opt = next((o for o in q["options"] if o["key"] == choice), None)
    if opt is None:
        return jsonify({"error": "unknown choice"}), 400

    correct_opt = next(o for o in q["options"] if o["correct"])
    switch_id = q.get("switch_id")

    # 计算学生当前参数下 before/after 两种状态的物理量
    physics_before, physics_after, comparison_labels = _simulate_comparison(q, overrides, qid)

    # 允许使用 LLM 做错因诊断（需要配置 OPENAI_API_KEY）。
    use_llm = os.getenv("ENABLE_LLM_DIAGNOSIS", "0") == "1"
    if use_llm and diagnose_with_llm is not None:
        try:
            diagnosis = diagnose_with_llm(q, opt, physics_before, physics_after)
        except Exception as e:
            diagnosis = diagnose(q, opt, physics_before, physics_after)
            diagnosis.setdefault("notes", {})["llm_error"] = str(e)
    else:
        diagnosis = diagnose(q, opt, physics_before, physics_after)

    case_record = _build_expert_case_record(
        data=data,
        q=q,
        opt=opt,
        correct_opt=correct_opt,
        overrides=overrides,
        physics_before=physics_before,
        physics_after=physics_after,
        diagnosis=diagnosis,
        case_id=case_id,
        case_type="answer_case",
        comparison_labels=comparison_labels,
    )
    _write_jsonl(CASE_LOG_PATH, case_record)

    return jsonify({
        "case_id": case_id,
        "session_id": data.get("session_id"),
        "correct": opt["correct"],
        "your_choice": opt["key"],
        "your_text": opt["text"],
        "correct_choice": correct_opt["key"],
        "correct_text": correct_opt["text"],
        "physics_before": physics_before,
        "physics_after": physics_after,
        "comparison_labels": comparison_labels,
        "feedback_explanation": q.get("feedback_explanation"),
        "bulbs": q.get("bulbs", []),
        "switch_id": switch_id,
        "overrides": overrides,
        "causal_chain": q.get("causal_chain", []),
        "diagnosis": diagnosis,
        "followup_strategies": diagnosis.get("strategies", []),
    })


# ---------- 反事实 SD 生成（异步） ----------

# 任务状态池：{task_id: {"status": "pending"|"running"|"done"|"error", "gif_url": ..., "error": ...}}
_cf_tasks = {}
_cf_lock = threading.Lock()


def _run_programmatic_task(task_id, image_path, bboxes_map, output_path,
                           claimed_effects, real_effects=None):
    """后台线程：程序化物理驱动渲染（bbox 内 contained tint + 底部状态面板）。

    - real_effects=None  → 单图模式（正确选项）
    - real_effects 给出  → 对比模式（左=错答 / 右=真实物理 + 红 X 中线）
    """
    with _cf_lock:
        _cf_tasks[task_id]["status"] = "running"
    try:
        from modules.programmatic_render import (
            render_programmatic_gif, render_comparison_gif,
        )
        if real_effects is None:
            render_programmatic_gif(
                image_path=image_path,
                bboxes_map=bboxes_map,
                bulb_effects=claimed_effects,
                output_path=output_path,
                n_frames=12,
                fps=8,
            )
        else:
            render_comparison_gif(
                image_path=image_path,
                bboxes_map=bboxes_map,
                claimed_effects=claimed_effects,
                real_effects=real_effects,
                output_path=output_path,
                n_frames=12,
                fps=8,
            )
        with _cf_lock:
            _cf_tasks[task_id]["status"] = "done"
            _cf_tasks[task_id]["gif_url"] = f"/cache/{os.path.basename(output_path)}"
    except Exception as e:
        traceback.print_exc()
        with _cf_lock:
            _cf_tasks[task_id]["status"] = "error"
            _cf_tasks[task_id]["error"] = str(e)


def _run_counterfactual_task_lama(
    task_id,
    image_path,
    prompt,
    output_path,
    bulb_specs=None,
    seed=None,
    use_sd_enhancement=False,
):
    """LaMa + SD 混合反事实 GIF。先用 LaMa 精确填充颜色，再可选地用 SD 增强光晕。"""
    with _cf_lock:
        _cf_tasks[task_id]["status"] = "running"
    try:
        from modules.dynamic_ai_gen import render_counterfactual_gif_lama_first

        render_counterfactual_gif_lama_first(
            image_path=image_path,
            bboxes=[],  # 不需要，因为 bulb_specs 已包含
            prompt=prompt,
            output_path=output_path,
            n_frames=4,
            fps=5,
            seed=seed or 42,
            bulb_prompts=bulb_specs,
            use_sd_enhancement=use_sd_enhancement,
            sd_strength=0.2,
        )
        with _cf_lock:
            _cf_tasks[task_id]["status"] = "done"
            _cf_tasks[task_id]["gif_url"] = f"/cache/{os.path.basename(output_path)}"
    except Exception as e:
        traceback.print_exc()
        with _cf_lock:
            _cf_tasks[task_id]["status"] = "error"
            _cf_tasks[task_id]["error"] = str(e)


def _run_counterfactual_task(
    task_id,
    image_path,
    bboxes,
    prompt,
    output_path,
    bulb_prompts=None,
    seed=None,
    control_mode=None,
    base_image_path=None,
    use_segmentation=False,
    segmentation_margin_px=3,
    baseline_overlay=True,
):
    """[Legacy] SD+ControlNet 反事实 GIF。仅在 ?mode=sd 时启用。"""
    with _cf_lock:
        _cf_tasks[task_id]["status"] = "running"
    try:
        from modules.dynamic_ai_gen import render_counterfactual_gif

        render_counterfactual_gif(
            image_path=image_path,
            bboxes=bboxes,
            prompt=prompt,
            output_path=output_path,
            # 使用 v2 较快的默认值（n_frames=4, steps=14, guidance=6.0）
            seed=seed or 42,
            bulb_prompts=bulb_prompts,
            control_mode=control_mode or "canny",
            base_image_path=base_image_path,
            use_segmentation=use_segmentation,
            segmentation_margin_px=segmentation_margin_px,
            baseline_overlay=baseline_overlay,
        )
        with _cf_lock:
            _cf_tasks[task_id]["status"] = "done"
            _cf_tasks[task_id]["gif_url"] = f"/cache/{os.path.basename(output_path)}"
    except Exception as e:
        traceback.print_exc()
        with _cf_lock:
            _cf_tasks[task_id]["status"] = "error"
            _cf_tasks[task_id]["error"] = str(e)


def _bboxes_map_from_q(q):
    """从 q.bulbs + q.image_bboxes（顺序一一对应）派生 {id: bbox}。"""
    bbs = q.get("image_bboxes", [])
    out = {}
    for i, b in enumerate(q.get("bulbs", [])):
        if i < len(bbs):
            out[b["id"]] = bbs[i]
    return out


@app.post("/api/counterfactual")
def api_counterfactual():
    """body: {"qid": "q29", "choice": "B", "mode": "programmatic"|"sd"}
    默认 programmatic（物理驱动 bloom），mode=sd 走老 SD 路径。
    """
    data = request.get_json(force=True)
    qid = data.get("qid")
    choice = data.get("choice")
    mode_req = (data.get("mode") or request.args.get("mode") or "programmatic").lower()
    seed_req = data.get("seed")
    try:
        seed_req = int(seed_req) if seed_req is not None else None
    except Exception:
        seed_req = None
    control_mode_req = (data.get("control_mode") or "canny").lower()
    use_seg_req = bool(data.get("use_segmentation", False))
    seg_margin_req = int(data.get("segmentation_margin_px", 3))
    baseline_overlay_req = bool(data.get("baseline_overlay", True))

    if qid not in QUESTIONS:
        return jsonify({"error": "unknown qid"}), 404

    q = QUESTIONS[qid]
    opt = next((o for o in q["options"] if o["key"] == choice), None)
    if opt is None:
        return jsonify({"error": "unknown choice"}), 400

    image_path = str(ROOT / q.get("image", ""))

    auto_sd_enabled = os.getenv("ENABLE_DIFFUSION_COUNTERFACTUALS", "0") == "1"
    supports_sd = bool(q.get("image_bboxes")) and bool(opt.get("counterfactual_prompt"))

    mode = mode_req
    if mode_req in {"auto", "programmatic"} and auto_sd_enabled and not opt.get("correct"):
        if supports_sd:
            mode = "sd"
        else:
            current_app.logger.info(
                "Diffusion counterfactual requested but missing prompts/bboxes for %s-%s", qid, choice
            )

    # 缓存名：SD 包含 seed/control_mode，避免不同参数互相命中；程序化带版本后缀
    if mode == "sd":
        try:
            from modules.dynamic_ai_gen import ALGO_REV as _ALGO_REV
        except Exception:
            _ALGO_REV = "r0"
        extra = f"seg{int(use_seg_req)}m{seg_margin_req}b{int(baseline_overlay_req)}_{_ALGO_REV}"
        cache_name = f"{qid}_{choice}_sd_seed{seed_req or 'auto'}_{control_mode_req}_{extra}.gif"
    else:
        cache_name = f"{qid}_{choice}_{PROG_RENDER_VER}.gif"
    cache_path = CACHE_DIR / cache_name
    if cache_path.exists():
        return jsonify({"task_id": None, "status": "done",
                        "gif_url": f"/cache/{cache_name}"})

    task_id = str(uuid.uuid4())[:8]
    with _cf_lock:
        _cf_tasks[task_id] = {"status": "pending", "gif_url": None, "error": None}

    if mode == "lama" and supports_sd:
        # ---- LaMa + SD 混合路径 ----
        bboxes = q.get("image_bboxes", [])
        prompt = data.get("prompt") or opt.get("counterfactual_prompt") or "add warm glow around the bulb"
        bulb_prompts = opt.get("sd_bulb_prompts", None)
        
        # 准备灯泡配置（包含颜色和强度）
        if bulb_prompts:
            bulb_specs = []
            for bp in bulb_prompts:
                bulb_specs.append({
                    "bbox": bp.get("bbox"),
                    "color": tuple(bp.get("color", (255, 200, 100))),
                    "intensity": bp.get("intensity", 0.7),
                })
        else:
            bulb_specs = []
            for bb in bboxes:
                bulb_specs.append({
                    "bbox": bb,
                    "color": (255, 200, 100),
                    "intensity": 0.7,
                })
        
        t = threading.Thread(
            target=_run_counterfactual_task_lama,
            args=(task_id, image_path, prompt, str(cache_path)),
            kwargs={"bulb_specs": bulb_specs, "seed": seed_req, "use_sd_enhancement": False},
            daemon=True,
        )
    elif mode == "sd" and supports_sd:
        # ---- 老 SD 路径 ----
        bboxes = q.get("image_bboxes", [])
        prompt = (
            data.get("prompt")
            or opt.get("counterfactual_prompt")
            or "technical line-art circuit diagram, clean wiring, no overlaps, bulb B bright golden glow, bulb A very dim faint gray halo, labeled A,B,C, straight-on view, white background, engineering blueprint"
        )
        bulb_prompts = opt.get("sd_bulb_prompts", None)
        # 程序化生成高对比底图（单帧 PNG），供扩散作为 img2img base
        from modules.programmatic_render import render_programmatic_frame, effects_from_physics
        from modules.physics_engine import simulate
        bboxes_map = _bboxes_map_from_q(q)
        bulbs = q.get("bulbs", [])
        claimed = opt.get("claimed_powers")
        if claimed:
            fake_physics = {"elements": {f"R_{k}": {"power": float(v)} for k, v in claimed.items()}}
            bulb_effects = effects_from_physics(fake_physics, bulbs, P_ref=6.0, labels=opt.get("claimed_labels"))
        else:
            bulb_effects = opt.get("bulb_effects")
        base_png = CACHE_DIR / f"{qid}_{choice}_prog_base_seed{seed_req or 'auto'}_{control_mode_req}.png"
        if bulb_effects and bboxes_map:
            try:
                render_programmatic_frame(image_path, bboxes_map, bulb_effects, str(base_png))
            except Exception:
                base_png = None
        else:
            base_png = None
        t = threading.Thread(
            target=_run_counterfactual_task,
            args=(task_id, image_path, bboxes, prompt, str(cache_path)),
            kwargs={
                "bulb_prompts": bulb_prompts,
                "seed": seed_req,
                "control_mode": control_mode_req,
                "base_image_path": str(base_png) if base_png else None,
                "use_segmentation": use_seg_req,
                "segmentation_margin_px": seg_margin_req,
                "baseline_overlay": baseline_overlay_req,
            },
            daemon=True,
        )
    elif mode == "sd" and not supports_sd:
        # 缺少必要配置，回退
        mode = "programmatic"
    if mode != "sd":
        # ---- 默认：程序化物理驱动 ----
        from modules.programmatic_render import effects_from_physics
        from modules.physics_engine import simulate
        bboxes_map = _bboxes_map_from_q(q)
        if not bboxes_map:
            return jsonify({"error": "missing image_bboxes/bulbs"}), 500

        bulbs = q.get("bulbs", [])
        claimed = opt.get("claimed_powers")
        if claimed:
            fake_physics = {"elements": {
                f"R_{k}": {"power": float(v)} for k, v in claimed.items()
            }}
            claimed_effects = effects_from_physics(
                fake_physics, bulbs,
                P_ref=6.0, labels=opt.get("claimed_labels", {}),
            )
        else:
            claimed_effects = opt.get("bulb_effects")
            if not claimed_effects:
                return jsonify({"error": "option missing claimed_powers/bulb_effects"}), 500

        # 正确选项 → 单图；错误选项 → 对比（右侧用 physics_engine 算真实闭合状态）
        real_effects = None
        if not opt.get("correct"):
            components = q.get("components", [])
            switch_id = q.get("switch_id")
            if components and switch_id:
                real_phys = simulate(components, overrides={switch_id: True})
                elems = real_phys["elements"]
                real_powers = {b["id"]: elems[f"R_{b['id']}"]["power"] for b in bulbs}
                real_labels = {bid: f"{bid} {P:.2f}W" for bid, P in real_powers.items()}
                real_effects = effects_from_physics(
                    real_phys, bulbs, P_ref=6.0, labels=real_labels,
                )

        t = threading.Thread(
            target=_run_programmatic_task,
            args=(task_id, image_path, bboxes_map, str(cache_path),
                  claimed_effects),
            kwargs={"real_effects": real_effects},
            daemon=True,
        )

    t.start()
    return jsonify({"task_id": task_id, "status": "pending"})


@app.post("/api/generate_followup")
def api_generate_followup():
    data = request.get_json(force=True)
    qid = data.get("qid")
    choice = data.get("choice")
    overrides = _coerce_overrides(data.get("overrides", {}))
    case_id = data.get("case_id") or str(uuid.uuid4())[:12]
    strategy = (data.get("strategy") or "param_explore").strip()

    if qid not in QUESTIONS:
        return jsonify({"error": "unknown qid"}), 404

    q = QUESTIONS[qid]
    opt = next((o for o in q["options"] if o["key"] == choice), None)
    if opt is None:
        return jsonify({"error": "unknown choice"}), 400
    correct_opt = next(o for o in q["options"] if o["correct"])

    switch_id = q.get("switch_id")
    physics_before, physics_after, comparison_labels = _simulate_comparison(q, overrides, qid)

    # 诊断：可走 LLM，也可走规则
    use_llm = (strategy == "llm_variant") or (os.getenv("ENABLE_LLM_DIAGNOSIS", "0") == "1")
    if use_llm and diagnose_with_llm is not None:
        try:
            diag = diagnose_with_llm(q, opt, physics_before, physics_after)
        except Exception:
            diag = diagnose(q, opt, physics_before, physics_after)
    else:
        diag = diagnose(q, opt, physics_before, physics_after)

    # 练习题生成
    llm_err = None
    if use_llm and generate_exercise_with_llm is not None:
        try:
            exercise = generate_exercise_with_llm(q, diag, choice)
        except Exception as e:
            llm_err = str(e)
            exercise = generate_followup(q, diag, strategy=strategy)
    else:
        exercise = generate_followup(q, diag, strategy=strategy)

    # 附加 LLM 失败信息
    if llm_err:
        exercise.setdefault("notes", {})["llm_error"] = llm_err

    # LLM 结果校验与兜底
    if use_llm and generate_exercise_with_llm is not None:
        validated, warnings = _validate_generated_exercise(q, diag, exercise)
        if validated is None:
            # 回退
            exercise = generate_followup(q, diag, strategy=strategy)
            exercise.setdefault("notes", {})["llm_warnings"] = warnings
        else:
            exercise = validated

    # 若缺少 diagram_spec，构造一个最小可用的默认图（保证前端总有图片可看）
    def _default_spec_from_q(qcfg):
        bulbs = qcfg.get("bulbs", [])
        ids = [b.get("id", chr(65 + i)) for i, b in enumerate(bulbs[:3])]
        if not ids:
            ids = ["A", "B", "C"]
        return {
            "layout": "series_parallel",
            "style": "textbook",
            "bulbs": [{"id": bid, "R": 10.0} for bid in ids],
            "battery": {"V": 3.0},
            "switch": {"present": True if qcfg.get("switch_id") else False, "state": "closed", "position": "series"},
        }

    diagram_spec = exercise.get("diagram_spec") if isinstance(exercise, dict) else None
    if prepare_diagram_spec is not None:
        diagram_spec = prepare_diagram_spec(diagram_spec, q, diag)
    elif diagram_spec is None:
        diagram_spec = _default_spec_from_q(q)
    else:
        if isinstance(diagram_spec, dict) and not diagram_spec.get("style"):
            if (diagram_spec.get("layout") or "").lower() == "series_parallel":
                diagram_spec["style"] = "textbook"

    omit_diagram = isinstance(diagram_spec, dict) and diagram_spec.get("omit_diagram")
    if omit_diagram:
        diagram_spec = None

    # 若开启扩散风格化但模板要求省略图像，则回退到默认结构图，方便展示效果
    if diagram_spec is None and os.getenv("ENABLE_DIFFUSION_STYLING", "0") == "1":
        diagram_spec = _default_spec_from_q(q)

    exercise["diagram_spec"] = diagram_spec

    # 从诊断证据推导亮度趋势，注入到 diagram_spec 供渲染标注
    if diagram_spec is not None:
        try:
            ev = diag.get("evidence", {}) if isinstance(diag, dict) else {}
            before = ev.get("before", {}) or {}
            after = ev.get("after", {}) or {}
            emphasis = {}
            for bid, a in after.items():
                b = float(before.get(bid, 0.0) or 0.0)
                d = float(a) - b
                if d > 0.05:
                    pct = (d / b * 100.0) if b > 1e-3 else None
                    emphasis[bid] = {"dir": "up", "before": b, "after": float(a), "pct": pct}
                elif d < -0.05:
                    pct = (abs(d) / b * 100.0) if b > 1e-3 else None
                    emphasis[bid] = {"dir": "down", "before": b, "after": float(a), "pct": pct}
                else:
                    emphasis[bid] = {"dir": "same", "before": b, "after": float(a), "pct": 0.0}
            if emphasis:
                diagram_spec.setdefault("emphasis", emphasis)
            # 主回路电流（可选）
            I_b = ev.get("I_before") or ev.get("I_main_before")
            if not isinstance(I_b, (int, float)):
                I_b = (ev.get("summary_before") or {}).get("I_main") if isinstance(ev.get("summary_before"), dict) else None
            I_a = ev.get("I_after") or ev.get("I_main_after")
            if not isinstance(I_a, (int, float)):
                I_a = (ev.get("summary_after") or {}).get("I_main") if isinstance(ev.get("summary_after"), dict) else None
            if isinstance(I_b, (int, float)) and isinstance(I_a, (int, float)):
                diagram_spec.setdefault("summary", {})["I_before"] = float(I_b)
                diagram_spec.setdefault("summary", {})["I_after"] = float(I_a)
        except Exception as _:
            pass

    # 绘制 PNG/SVG 并附上 URL（优先用 SVG 以获得清晰线条）
    if diagram_spec:
        try:
            from modules.diagram_draw import render_diagram_png, render_diagram_svg
            ex_id = exercise.get("id") or str(uuid.uuid4())[:8]
            out_dir = CACHE_DIR / "exercises"
            out_dir.mkdir(parents=True, exist_ok=True)
            out_png = out_dir / f"{ex_id}.png"
            out_svg = out_dir / f"{ex_id}.svg"
            render_diagram_png(diagram_spec, str(out_png))
            render_diagram_svg(diagram_spec, str(out_svg))
            exercise["image_url"] = f"/cache/exercises/{ex_id}.svg"
            exercise["image_url_png"] = f"/cache/exercises/{ex_id}.png"

            if stylize_diagram is not None and os.getenv("ENABLE_DIFFUSION_STYLING", "0") == "1":
                styled_path = out_dir / f"{ex_id}_styled.png"
                prompt = exercise.get("diffusion_prompt") or "Clean textbook circuit on grid paper, inked lines, classroom lighting"
                styled = stylize_diagram(str(out_png), str(styled_path), prompt=prompt)
                if styled:
                    exercise["image_url_styled"] = f"/cache/exercises/{styled_path.name}"
        except Exception as e:
            exercise.setdefault("notes", {})["diagram_error"] = str(e)

    case_record = _build_expert_case_record(
        data=data,
        q=q,
        opt=opt,
        correct_opt=correct_opt,
        overrides=overrides,
        physics_before=physics_before,
        physics_after=physics_after,
        diagnosis=diag,
        case_id=case_id,
        case_type="followup_case",
        comparison_labels=comparison_labels,
        followup_exercise=exercise,
        followup_strategy=strategy,
    )
    _write_jsonl(CASE_LOG_PATH, case_record)

    return jsonify({"case_id": case_id, "session_id": data.get("session_id"), "exercise": exercise, "diagnosis": diag, "overrides": overrides})


@app.get("/api/counterfactual_status/<task_id>")
def api_counterfactual_status(task_id):
    """轮询反事实生成任务状态。"""
    with _cf_lock:
        task = _cf_tasks.get(task_id)
    if task is None:
        return jsonify({"error": "unknown task_id"}), 404
    return jsonify(task)


@app.route("/cache/<path:fname>")
def cache_file(fname):
    return send_from_directory(str(CACHE_DIR), fname)


if __name__ == "__main__":
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    app.run(host="0.0.0.0", port=5000, debug=True)
