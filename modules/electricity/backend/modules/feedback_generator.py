"""Generate instructional feedback for incorrect options."""

from __future__ import annotations

from typing import Dict


def generate_feedback_text(option_text: str, misconception_label: str, correct_state: Dict[str, str]) -> str:
    correct_desc = ", ".join(f"{k} -> {v}" for k, v in correct_state.items())
    return (
        f"Your prediction '{option_text}' reflects the misconception: {misconception_label}. "
        f"However, the correct outcome is {correct_desc}."
    )
