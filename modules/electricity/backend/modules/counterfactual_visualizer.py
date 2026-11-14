"""Deterministic + diffusion counterfactual visualisation pipeline."""

from __future__ import annotations

from pathlib import Path
from typing import Dict, Iterable, Optional

from .dynamic_ai_gen import generate_visual_with_diffusion


def render_counterfactual_variant(
    *,
    original_image: str,
    bulb_geometries: Iterable[Dict[str, object]],
    target_state: Dict[str, str],
    output_dir: str,
    base_filename: str,
    use_diffusion: bool = True,
) -> Dict[str, str]:
    Path(output_dir).mkdir(parents=True, exist_ok=True)
    overlay_path = str(Path(output_dir) / f"{base_filename}_overlay.png")
    diffusion_path = str(Path(output_dir) / f"{base_filename}_sd.gif")

    overlay_result = generate_visual_with_diffusion(
        image_path=original_image,
        bulb_geometries=list(bulb_geometries),
        target_state=target_state,
        output_path=overlay_path,
        mode="overlay",
        annotate=True,
        title="Prediction",
    )

    final_path = overlay_path
    if use_diffusion:
        diff_result = generate_visual_with_diffusion(
            image_path=original_image,
            bulb_geometries=list(bulb_geometries),
            target_state=target_state,
            output_path=diffusion_path,
            mode="diffusion",
            annotate=True,
            title="Prediction",
            diffusion_kwargs={
                "seed": 321,
                "n_frames": 4,
                "fps": 4,
                "num_inference_steps": 18,
                "guidance_scale": 6.0,
            },
        )
        final_path = diff_result["output_path"] or diffusion_path

    return {
        "overlay_path": overlay_result["output_path"],
        "final_path": final_path,
    }
