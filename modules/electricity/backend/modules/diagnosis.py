import math
import uuid
from copy import deepcopy

from modules.exercise_templates import get_template_for_code


def _fmt(v):
    return float(f"{v:.3f}")


def _power_map(physics, bulbs):
    elems = physics.get("elements", {}) if physics else {}
    out = {}
    for b in bulbs:
        key = f"R_{b['id']}"
        out[b["id"]] = elems.get(key, {}).get("power", 0.0)
    return out


def diagnose(qcfg, option, physics_before, physics_after):
    bulbs = qcfg.get("bulbs", [])
    claimed = option.get("claimed_powers") or {}
    pb = _power_map(physics_before, bulbs)
    pa = _power_map(physics_after, bulbs)

    diffs = {k: _fmt(pa.get(k, 0.0) - pb.get(k, 0.0)) for k in pa}

    if option.get("correct"):
        return {
            "code": "CORRECT",
            "title": "Correct Answer",
            "explanation": "Your prediction is consistent with the simulation-grounded physics. The panel below shows the numerical evidence, and you can continue exploring how parameters affect power and current.",
            "evidence": {"before": pb, "after": pa, "diff": diffs},
            "strategies": ["param_explore", "template_variant"],
        }

    custom_diag = option.get("diagnosis")
    if isinstance(custom_diag, dict):
        diag = deepcopy(custom_diag)
        diag.setdefault("code", "CUSTOM_MISCONCEPTION")
        diag.setdefault("title", "Conceptual Confusion")
        diag.setdefault("explanation", "Your prediction is not consistent with the simulation-grounded physics.")
        diag.setdefault("strategies", ["param_explore", "template_variant"])
        diag["evidence"] = {"before": pb, "after": pa, "diff": diffs}
        return diag

    # 规则库（可扩展）：基于 q29 类题型特征
    # 1) 并联-串联混淆：把 A 说成变暗、B 说成变亮（与实际相反）
    if "A" in claimed and "B" in claimed:
        ca, cb = float(claimed.get("A", 0)), float(claimed.get("B", 0))
        # q29: 实际 A↑ B↓；若宣称 A↓ B↑ 则判为混淆
        if (pa.get("A", 0) > pb.get("A", 0) and pa.get("B", 0) < pb.get("B", 0)
                and ca < pb.get("A", 0) and cb > pb.get("B", 0)):
            return {
                "code": "MC_SERIES_PARALLEL_CONFUSION",
                "title": "Series-Parallel Confusion",
                "explanation": (
                    "After the switch closes, B and C form a parallel branch, reducing equivalent resistance. The main circuit current increases, so A receives more power and brightens; "
                    "the parallel branch voltage drop decreases, so B receives less power and dims. Your prediction reverses this trend."
                ),
                "evidence": {"before": pb, "after": pa, "diff": diffs},
                "strategies": ["param_explore", "template_variant", "llm_variant"],
            }

    # 2) 灯泡烧毁假设：全部功率接近 0
    if claimed and all(abs(float(v)) < 0.2 for v in claimed.values()):
        return {
            "code": "MC_COMPONENT_FAILURE_FALLACY",
            "title": "Component-Failure Assumption",
            "explanation": (
                "Your prediction assumes that all bulbs go out or burn out. In the actual circuit, the supply continues operating, "
                "and after the parallel branch is connected, the bulbs still dissipate power, but at different magnitudes."
            ),
            "evidence": {"before": pb, "after": pa, "diff": diffs},
            "strategies": ["template_variant", "llm_variant"],
        }

    # 3) 恒定偏置：认为三灯都不变/都同时增减
    if claimed and len(set(round(v, 1) for v in claimed.values())) <= 2:
        return {
            "code": "MC_CONSTANT_BRIGHTNESS_BIAS",
            "title": "Constant-Brightness Bias",
            "explanation": (
                "Your prediction suggests that all bulb brightness changes should be identical or unchanged after the parallel branch is connected. "
                "In the simulation, voltage division and current redistribution can make bulbs in different positions change in opposite directions."
            ),
            "evidence": {"before": pb, "after": pa, "diff": diffs},
            "strategies": ["param_explore", "contrastive_pair", "llm_variant"],
        }

    # 4) 局部性谬误：认为开关只影响其相邻灯泡
    if claimed.get("A") == pb.get("A") and any(abs(claimed.get(x, 0) - pb.get(x, 0)) > 0.1 for x in ("B", "C")):
        return {
            "code": "MC_SWITCH_LOCALITY_FALLACY",
            "title": "Locality-Based Reasoning",
            "explanation": (
                "You may be treating the switch as affecting only the nearby branch. However, the change in main circuit current propagates through the whole circuit, "
                "so bulb A's power also changes."
            ),
            "evidence": {"before": pb, "after": pa, "diff": diffs},
            "strategies": ["param_explore", "template_variant"],
        }

    return {
        "code": "GENERIC_MISCONCEPTION",
        "title": "Conceptual Confusion",
        "explanation": "Your prediction is not consistent with the simulation-grounded physics. Use parameter exploration to connect voltage division, current redistribution, and equivalent resistance.",
        "evidence": {"before": pb, "after": pa, "diff": diffs},
        "strategies": ["param_explore", "template_variant", "llm_variant"],
    }


def generate_followup(qcfg, diagnosis, strategy="param_explore"):
    bulbs = qcfg.get("bulbs", [])
    comp = qcfg.get("components", [])
    switch_id = qcfg.get("switch_id")

    code = diagnosis.get("code") if isinstance(diagnosis, dict) else None
    custom_followups = qcfg.get("followups") or {}
    if code and isinstance(custom_followups, dict):
        bucket = custom_followups.get(code) or custom_followups.get(code.upper())
        if isinstance(bucket, dict):
            exercise = deepcopy(bucket.get(strategy) or bucket.get("default") or next(iter(bucket.values()), None))
            if exercise:
                exercise.setdefault("id", str(uuid.uuid4())[:8])
                exercise.setdefault("misconception_target", code)
                return exercise

    templated = get_template_for_code(code, strategy)
    if templated:
        exercise = templated
        exercise.setdefault("id", str(uuid.uuid4())[:8])
        if code:
            exercise.setdefault("misconception_target", code)
        return exercise

    if strategy == "param_explore":
        exercise = {
            "id": str(uuid.uuid4())[:8],
            "type": "param",
            "title": "Parameter Exploration: Power Changes After Parallel Connection",
            "goal": "After closing the switch, adjust the resistances so that A clearly brightens (P_A >= 6.0W) and B clearly dims (P_B <= 2.0W).",
            "require_switch_closed": True,
            "conditions": [
                {"metric": "R_A.power", "op": ">=", "value": 6.0},
                {"metric": "R_B.power", "op": "<=", "value": 2.0},
            ],
            "hint": "Hint: reducing the equivalent resistance of the parallel branch increases the main circuit current and A's power; the lower voltage drop across the parallel section reduces B's power.",
        }
        return exercise

    if strategy == "template_variant":
        # 使用当前题型生成等价选择题（不改图，仅变问法）。
        exercise = {
            "id": str(uuid.uuid4())[:8],
            "type": "mcq",
            "title": "Multiple Choice: Brightness Comparison After Parallel Connection",
            "question": "After switch S is closed, how do the brightness levels of bulbs A and B change?",
            "options": [
                {"key": "A", "text": "A brightens, B dims"},
                {"key": "B", "text": "A dims, B brightens"},
                {"key": "C", "text": "Both remain unchanged"},
                {"key": "D", "text": "Both brighten"}
            ],
            "answer_key": "A",
            "explanation": "B and C form a parallel branch, reducing equivalent resistance -> main circuit current increases -> A receives a larger voltage drop and brightens; the parallel section voltage drop decreases -> B's power decreases and B dims.",
        }
        return exercise

    if strategy == "contrastive_pair":
        exercise = {
            "id": str(uuid.uuid4())[:8],
            "type": "param",
            "title": "Contrastive Pair: Symmetric vs. Asymmetric Parallel Branches",
            "goal": "After closing the switch, set R_B equal to R_C and observe power, then separate R_B and R_C by at least a factor of two to compare B/C power changes.",
            "require_switch_closed": True,
            "conditions": [],
            "hint": "When R_B = R_C, the two branches share current equally; when they differ, current is distributed inversely to resistance. This practice task is not auto-graded, so inspect the numerical evidence.",
        }
        return exercise

    # 默认：生成式变式（此处提供等价 MCQ 文本，不依赖LLM）
    return {
        "id": str(uuid.uuid4())[:8],
        "type": "mcq",
        "title": "Multiple Choice: Trend After Parallel Connection",
        "question": "If the supply voltage remains fixed and S is closed, which statement best matches the actual physics?",
        "options": [
            {"key": "A", "text": "A brightens, B dims"},
            {"key": "B", "text": "A dims, B brightens"},
            {"key": "C", "text": "A and B remain unchanged"},
            {"key": "D", "text": "A and B both brighten"}
        ],
        "answer_key": "A",
        "explanation": "Connecting the parallel branch lowers equivalent resistance -> total current increases -> A's power increases and A brightens; the parallel section voltage drop decreases -> B's power decreases and B dims.",
    }
