"""Adapter layer for diffusion-based counterfactual rendering."""

from __future__ import annotations

from typing import Dict, Iterable, Optional

from .dynamic_ai_gen import generate_visual_with_diffusion


def generate_counterfactual_image(
    *,
    original_image: str,
    bulb_geometries: Iterable[Dict[str, object]],
    target_state: Dict[str, str],
    output_path: str,
    mode: str = "diffusion",
    seed: int = 123,
    denoising_strength: float = 0.25,
    n_frames: int = 4,
    fps: int = 4,
    guidance_scale: float = 6.0,
    num_inference_steps: int = 18,
) -> Dict[str, object]:
    diffusion_kwargs = {
        "seed": seed,
        "strength_start": max(0.10, min(0.45, denoising_strength)),
        "strength_end": max(0.15, min(0.55, denoising_strength + 0.10)),
        "n_frames": n_frames,
        "fps": fps,
        "guidance_scale": guidance_scale,
        "num_inference_steps": num_inference_steps,
    }

    return generate_visual_with_diffusion(
        image_path=original_image,
        bulb_geometries=list(bulb_geometries),
        target_state=target_state,
        output_path=output_path,
        mode=mode,
        annotate=True,
        diffusion_kwargs=diffusion_kwargs,
    )
