"""Utility for verbalising structured target states into option text."""

from __future__ import annotations

from typing import Dict, Iterable, List


STATE_PHRASES = {
    "brighter": "gets brighter",
    "dimmer": "gets dimmer",
    "same": "stays the same",
    "on": "turns on",
    "off": "turns off",
}


def _format_subject_list(subjects: List[str]) -> str:
    if not subjects:
        return ""
    if len(subjects) == 1:
        return subjects[0]
    return ", ".join(subjects[:-1]) + f" and {subjects[-1]}"


def generate_option_text(target_state: Dict[str, str]) -> str:
    """Generate natural language description for the provided target state."""

    if not target_state:
        return "No change"

    grouped: Dict[str, List[str]] = {}
    for obj, state in target_state.items():
        canonical = STATE_PHRASES.get(state, state)
        grouped.setdefault(canonical, []).append(obj)

    parts: List[str] = []
    for phrase, subjects in grouped.items():
        subj_text = _format_subject_list(subjects)
        parts.append(f"{subj_text} {phrase}")

    if not parts:
        return "No change"
    if len(parts) == 1:
        return parts[0].capitalize()
    return (parts[0].capitalize() + "; " + "; ".join(parts[1:])).strip()
