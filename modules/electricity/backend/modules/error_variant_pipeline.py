"""Top-level pipeline for generating distractor variants and exporting datasets."""

from __future__ import annotations

from pathlib import Path
from typing import Dict, Iterable, List

from .counterfactual_visualizer import render_counterfactual_variant
from .distractor_variant_generator import (
    DistractorVariant,
    export_variants_to_jsonl,
    generate_distractor_variants,
)

StateMap = Dict[str, str]


def generate_variant_dataset(
    *,
    question_id: str,
    question_text: str,
    correct_state: StateMap,
    objects: Iterable[str],
    bulb_geometries: Iterable[Dict[str, object]],
    original_image: str,
    output_root: str,
    use_diffusion: bool = True,
) -> List[DistractorVariant]:
    output_dir = Path(output_root) / question_id
    output_dir.mkdir(parents=True, exist_ok=True)

    correct_viz = render_counterfactual_variant(
        original_image=original_image,
        bulb_geometries=bulb_geometries,
        target_state=correct_state,
        output_dir=str(output_dir),
        base_filename=f"{question_id}_correct",
        use_diffusion=use_diffusion,
    )

    variants = generate_distractor_variants(
        question_id=question_id,
        question_text=question_text,
        correct_state=correct_state,
        objects=objects,
        bulb_geometries=bulb_geometries,
        original_image=original_image,
        output_dir=str(output_dir),
        correct_visualization_path=correct_viz["final_path"],
        use_diffusion=use_diffusion,
    )

    return variants


def export_dataset_to_jsonl(
    variants: Iterable[DistractorVariant],
    output_path: str,
) -> None:
    Path(output_path).parent.mkdir(parents=True, exist_ok=True)
    export_variants_to_jsonl(variants, output_path)
