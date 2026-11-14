import json
import os
from copy import deepcopy
from typing import Any, Dict, Optional, List

from openai import OpenAI


def _client() -> OpenAI:
    api_key = os.getenv("OPENAI_API_KEY")
    base_url = os.getenv("OPENAI_BASE_URL") or "https://dashscope.aliyuncs.com/compatible-mode/v1"  # OpenAI-compatible endpoint
    if not api_key:
        raise RuntimeError("OPENAI_API_KEY missing. Configure it to enable LLM generation; OPENAI_BASE_URL may point to any OpenAI-compatible endpoint.")
    kwargs = {"api_key": api_key}
    if base_url:
        kwargs["base_url"] = base_url
    return OpenAI(**kwargs)


def _model_name() -> str:
    return os.getenv("OPENAI_MODEL", "gpt-4o-mini")


def _fallback_bulbs(qcfg: Dict[str, Any]) -> List[Dict[str, Any]]:
    bulbs = qcfg.get("bulbs", [])
    if bulbs:
        return [
            {
                "id": b.get("id") or chr(65 + i),
                "R": float(b.get("R", 10.0)),
            }
            for i, b in enumerate(bulbs[:4])
        ]
    # default three bulbs A/B/C
    return [
        {"id": "A", "R": 10.0},
        {"id": "B", "R": 10.0},
        {"id": "C", "R": 10.0},
    ]


def _augment_diagram_spec(diagram_spec: Dict[str, Any] | None,
                          qcfg: Dict[str, Any],
                          diagnosis: Dict[str, Any]) -> Dict[str, Any]:
    if isinstance(diagram_spec, dict) and diagram_spec.get("omit_diagram"):
        return {"omit_diagram": True}

    spec = deepcopy(diagram_spec) if isinstance(diagram_spec, dict) else {}
    spec.setdefault("layout", "series_parallel")
    spec.setdefault("style", "textbook")

    bulbs = spec.get("bulbs")
    if not isinstance(bulbs, list) or not bulbs:
        bulbs = _fallback_bulbs(qcfg)
        spec["bulbs"] = bulbs
    else:
        # ensure structure
        clean = []
        for i, b in enumerate(bulbs):
            clean.append({
                "id": b.get("id") or chr(65 + i),
                "R": float(b.get("R", 10.0)),
            })
        spec["bulbs"] = clean

    spec.setdefault("battery", {"V": float(qcfg.get("battery", {}).get("V", 6.0))})
    switch_default = {
        "present": bool(qcfg.get("switch_id")),
        "state": "closed",
        "position": "series",
    }
    switch = spec.get("switch") or {}
    switch_default.update({k: switch.get(k, switch_default[k]) for k in switch_default})
    spec["switch"] = switch_default

    # Structure hints to emphasise topology clarity
    structure = spec.get("structure") if isinstance(spec.get("structure"), dict) else {}
    if not structure:
        bulb_ids = [b["id"] for b in spec["bulbs"]]
        series = []
        parallel = []
        if bulb_ids:
            series = [bulb_ids[0]]
            for bid in bulb_ids[1:]:
                parallel.append({"bulbs": [bid]})
        structure = {
            "series": series,
            "parallel": parallel,
            "series_switch": bool(qcfg.get("switch_id")),
            "series_switch_state": "open",
        }
        spec["structure"] = structure
    else:
        # ensure keys exist
        structure.setdefault("series", [])
        structure.setdefault("parallel", [])
        structure.setdefault("series_switch", bool(qcfg.get("switch_id")))
        structure.setdefault("series_switch_state", "open")

    # Derive branch switch placement based on original circuit topology
    components = qcfg.get("components", []) if isinstance(qcfg, dict) else []
    switch_id = qcfg.get("switch_id") if isinstance(qcfg, dict) else None
    switch_comp = None
    if switch_id:
        for comp in components:
            if comp.get("id") == switch_id:
                switch_comp = comp
                break
    resistor_nodes = {
        comp.get("id"): set(comp.get("nodes", []))
        for comp in components
        if isinstance(comp, dict) and str(comp.get("type", "")).upper().startswith("R")
    }
    if switch_comp and isinstance(structure.get("parallel"), list):
        sw_nodes = set(switch_comp.get("nodes", []))

        # 推断串联支路末端节点，作为并联支路的公共结点
        junction_node = None
        series_ids = list(structure.get("series", []))
        while series_ids and junction_node is None:
            sid = series_ids.pop()
            nodes = resistor_nodes.get(sid, set())
            for node in nodes:
                if any(
                    node in resistor_nodes.get(bid, set())
                    for br in structure.get("parallel", [])
                    if isinstance(br, dict)
                    for bid in br.get("bulbs", [])
                ):
                    junction_node = node
                    break

        for branch in structure["parallel"]:
            if not isinstance(branch, dict):
                continue
            bulbs_in_branch = branch.get("bulbs") if isinstance(branch, dict) else []
            bulb_nodes: set[str] = set()
            for bid in bulbs_in_branch:
                bulb_nodes |= set(resistor_nodes.get(bid, set()))

            intersects_switch = bool(sw_nodes & bulb_nodes)
            touches_junction = junction_node is not None and junction_node in bulb_nodes
            if intersects_switch and not touches_junction:
                branch["switch"] = True
                branch["switch_state"] = "closed" if switch_comp.get("closed") else "open"
            else:
                # 清理可能的遗留标记，避免错误多画开关
                branch.pop("switch", None)
                branch.pop("switch_state", None)

        structure["parallel"] = sorted(
            structure["parallel"],
            key=lambda br: 0 if isinstance(br, dict) and br.get("switch") else 1,
        )

    # Clean visual overlays for minimalist schematic
    if "focus_regions" in spec:
        spec.pop("focus_regions", None)
    if "callouts" in spec:
        spec.pop("callouts", None)
    if "legend" in spec:
        spec.pop("legend", None)

    return spec


def prepare_diagram_spec(diagram_spec: Dict[str, Any] | None,
                          qcfg: Dict[str, Any],
                          diagnosis: Dict[str, Any]) -> Dict[str, Any]:
    """Public wrapper to normalise diagram specifications."""
    return _augment_diagram_spec(diagram_spec, qcfg, diagnosis)


def diagnose_with_llm(qcfg: Dict[str, Any], option: Dict[str, Any],
                      physics_before: Optional[Dict[str, Any]],
                      physics_after: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """使用大语言模型输出结构化错因诊断。返回与 diagnosis.py 兼容的结构。"""
    client = _client()
    model = _model_name()

    sys = (
        "You are an expert physics tutor for middle-school electricity. "
        "Given a circuit question, user's chosen option, and real physics simulation before/after closing a switch, "
        "identify the most plausible misconception, write a concise title and explanation, use English only, and return JSON only."
    )
    user = {
        "question_id": qcfg.get("id"),
        "stem": qcfg.get("stem"),
        "bulbs": qcfg.get("bulbs", []),
        "choice": {"key": option.get("key"), "text": option.get("text"), "claimed_powers": option.get("claimed_powers")},
        "physics_before": physics_before,
        "physics_after": physics_after,
    }
    schema = {
        "type": "object",
        "properties": {
            "code": {"type": "string"},
            "title": {"type": "string"},
            "explanation": {"type": "string"},
            "evidence": {"type": "object"},
            "strategies": {"type": "array", "items": {"type": "string"}},
        },
        "required": ["code", "title", "explanation", "strategies"],
        "additionalProperties": True,
    }
    msgs = [
        {"role": "system", "content": sys},
        {"role": "user", "content": json.dumps(user, ensure_ascii=False)},
    ]
    resp = client.chat.completions.create(
        model=model,
        messages=msgs,
        response_format={"type": "json_object"},
        temperature=0.2,
    )
    out = json.loads(resp.choices[0].message.content)
    out["llm_model"] = model
    # 若 LLM 未提供证据，最少给空壳
    out.setdefault("evidence", {})
    # 给默认策略集合
    if not out.get("strategies"):
        out["strategies"] = ["llm_variant", "param_explore"]
    return out


def generate_exercise_with_llm(qcfg: Dict[str, Any], diagnosis: Dict[str, Any],
                               choice_key: str) -> Dict[str, Any]:
    """基于错因生成一题‘针对性练习’+电路图规格。默认返回 1 题。"""
    client = _client()
    model = _model_name()

    sys = (
        "You are an expert physics question designer. Given a student's misconception, "
        "you must craft ONE follow-up exercise that (a) directly confronts the misconception, "
        "and (b) uses a circuit topology that differs from the original problem in at least one meaningful way.\n"
        "Return STRICT JSON with the following keys: {type, title, question?, options? [{key,text}], answer_key?, "
        "goal?, conditions? [{metric, op, value}], hint, misconception_target, changes_from_original, diagram_spec}.\n"
        "Constraints: type must be 'mcq' or 'param'. If mcq, supply 4 options A-D with exactly one correct answer.\n"
        "diagram_spec MUST describe a clean schematic without explanatory text overlays or color blocks: include only standard circuit symbols and simple labels A/B/C/S. "
        "diagram_spec must include layout ('series'|'parallel'|'series_parallel'), style ('textbook'|'simple'), bulbs (list of {id,R}), battery {V}, switch {present,state,position}.\n"
        "Use English only. Use fresh wording that avoids copying the original stem or options verbatim."
    )

    # summarize original question for divergence signal
    original_options = [f"{opt.get('key')}: {opt.get('text')}" for opt in qcfg.get("options", [])]
    components_summary = [
        {
            "type": comp.get("type"),
            "id": comp.get("id"),
            "nodes": comp.get("nodes"),
            "value": comp.get("value"),
            "closed": comp.get("closed")
        }
        for comp in qcfg.get("components", [])
    ]
    diagnosis_summary = {
        "code": diagnosis.get("code"),
        "title": diagnosis.get("title"),
        "explanation": diagnosis.get("explanation"),
        "evidence": diagnosis.get("evidence", {}),
    }

    user = {
        "question_id": qcfg.get("id"),
        "choice_key": choice_key,
        "original_question": {
            "stem": qcfg.get("stem"),
            "options": original_options,
            "components": components_summary,
        },
        "diagnosis": diagnosis_summary,
        "constraints": {
            "rendering": "We will programmatically draw the diagram from diagram_spec.",
            "required_changes": [
                "alter at least one of: bulb arrangement, switch placement/state, battery voltage, or narrative context",
                "highlight the corrected reasoning path inside focus_regions or callouts"
            ],
            "metrics": "For param tasks, use metrics like R_A.power, R_B.power, summary.I_main if needed.",
            "difficulty": "middle-school level",
        },
    }
    msgs = [
        {"role": "system", "content": sys},
        {"role": "user", "content": json.dumps(user, ensure_ascii=False)},
    ]
    resp = client.chat.completions.create(
        model=model,
        messages=msgs,
        response_format={"type": "json_object"},
        temperature=0.5,
    )
    ex = json.loads(resp.choices[0].message.content)
    ex.setdefault("id", choice_key + "_" + (diagnosis.get("code", "EX") or "EX")[:6])
    ex.setdefault("misconception_target", diagnosis.get("code"))
    ex.setdefault("changes_from_original", "")
    ex["llm_model"] = model
    # Normalise diagram spec to ensure downstream renderer receives richer metadata
    ex["diagram_spec"] = prepare_diagram_spec(ex.get("diagram_spec"), qcfg, diagnosis)
    # 兜底：若类型不符合，转成 mcq
    if ex.get("type") not in ("mcq", "param"):
        ex["type"] = "mcq"
    return ex
