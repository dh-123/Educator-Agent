#!/usr/bin/env python3
"""CLI helper to generate distractor variants for a specified question."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from modules.error_variant_pipeline import generate_variant_dataset, export_dataset_to_jsonl


def load_question_cfg(qid: str) -> dict:
    qpath = Path("data/questions") / f"{qid}.json"
    with open(qpath, "r", encoding="utf-8") as f:
        return json.load(f)


def build_bulb_geometries(cfg: dict):
    bboxes = cfg.get("image_bboxes", [])
    bulbs = cfg.get("bulbs", [])
    geometries = []
    for bulb, bbox in zip(bulbs, bboxes):
        geometries.append({"id": bulb["id"], "bbox": bbox})
    return geometries


def main():
    parser = argparse.ArgumentParser(description="Generate distractor variants for a circuit question")
    parser.add_argument("qid", help="Question ID, e.g. q29")
    parser.add_argument("--output-root", default="outputs/variants", help="Directory to store generated assets")
    parser.add_argument("--no-diffusion", action="store_true", help="Disable diffusion refinement")
    args = parser.parse_args()

    cfg = load_question_cfg(args.qid)
    correct_state = cfg.get("correct_state") or {
        bulb["id"]: "brighter" if idx == 0 else "dimmer"
        for idx, bulb in enumerate(cfg.get("bulbs", []))
    }
    objects = [bulb["id"] for bulb in cfg.get("bulbs", [])]
    geometries = build_bulb_geometries(cfg)
    image_path = cfg["image"]
    variants = generate_variant_dataset(
        question_id=args.qid,
        question_text=cfg.get("stem", ""),
        correct_state=correct_state,
        objects=objects,
        bulb_geometries=geometries,
        original_image=image_path,
        output_root=args.output_root,
        use_diffusion=not args.no_diffusion,
    )

    jsonl_path = Path(args.output_root) / args.qid / "variants.jsonl"
    export_dataset_to_jsonl(variants, str(jsonl_path))
    print(f"Generated {len(variants)} variants. JSONL written to {jsonl_path}")


if __name__ == "__main__":
    main()
