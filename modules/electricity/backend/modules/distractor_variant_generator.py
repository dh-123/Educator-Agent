"""Generate distractor variants with structured states and visualisations."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, Iterable, List, Optional

from .feedback_generator import generate_feedback_text
from .misconception_templates import generate_states_from_templates
from .option_text_generator import generate_option_text
from .counterfactual_visualizer import render_counterfactual_variant

StateMap = Dict[str, str]


@dataclass
class DistractorVariant:
    base_question_id: str
    option_id: str
    option_text: str
    target_state: StateMap
    misconception: str
    is_correct: bool
    counterfactual_visualization: str
    correct_visualization: str
    feedback_text: str


def _filter_duplicate_states(states: List[Dict[str, object]], correct_state: StateMap) -> List[Dict[str, object]]:
    seen = set()
    filtered: List[Dict[str, object]] = []
    for entry in states:
        state = entry.get("state", {})
        state_items = tuple(sorted(state.items()))
        if state_items == tuple(sorted(correct_state.items())):
            continue
        if state_items in seen:
            continue
        seen.add(state_items)
        filtered.append(entry)
    return filtered


def generate_distractor_variants(
    *,
    question_id: str,
    question_text: str,
    correct_state: StateMap,
    objects: Iterable[str],
    bulb_geometries: Iterable[Dict[str, object]],
    original_image: str,
    output_dir: str,
    correct_visualization_path: Optional[str] = None,
    use_diffusion: bool = True,
) -> List[DistractorVariant]:
    """Create distractor variants with associated visualisations."""

    Path(output_dir).mkdir(parents=True, exist_ok=True)

    generated_states = generate_states_from_templates(
        correct_state=correct_state,
        objects=list(objects),
    )
    candidates = _filter_duplicate_states(generated_states, correct_state)

    variants: List[DistractorVariant] = []

    for idx, candidate in enumerate(candidates, start=1):
        target_state = candidate["state"]
        option_text = candidate.get("option_text")
        if not option_text:
            option_text = generate_option_text(target_state)
        misconception_label = candidate["label"]
        option_id = f"{question_id}_distractor_{idx}"

        viz = render_counterfactual_variant(
            original_image=original_image,
            bulb_geometries=bulb_geometries,
            target_state=target_state,
            output_dir=output_dir,
            base_filename=option_id,
            use_diffusion=use_diffusion,
        )

        feedback_text = generate_feedback_text(option_text, misconception_label, correct_state)

        variant = DistractorVariant(
            base_question_id=question_id,
            option_id=option_id,
            option_text=option_text,
            target_state=target_state,
            misconception=misconception_label,
            is_correct=False,
            counterfactual_visualization=viz["final_path"],
            correct_visualization=correct_visualization_path or "",
            feedback_text=feedback_text,
        )
        variants.append(variant)

    return variants


def export_variants_to_jsonl(variants: Iterable[DistractorVariant], output_path: str) -> None:
    with open(output_path, "w", encoding="utf-8") as f:
        for variant in variants:
            record = {
                "base_question_id": variant.base_question_id,
                "option_id": variant.option_id,
                "option_text": variant.option_text,
                "target_state": variant.target_state,
                "misconception": variant.misconception,
                "is_correct": variant.is_correct,
                "counterfactual_visualization_path": variant.counterfactual_visualization,
                "correct_visualization_path": variant.correct_visualization,
                "feedback_text": variant.feedback_text,
            }
            f.write(json.dumps(record, ensure_ascii=False) + "\n")
