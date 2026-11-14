from __future__ import annotations

from copy import deepcopy
from typing import Dict, Any


TEMPLATE_MAP: Dict[str, Dict[str, Dict[str, Any]]] = {
    "CORRECT": {
        "default": {
            "type": "mcq",
            "title": "Deepening Understanding: Minimal Change for Voltage Division",
            "question": "After closing the switch, which adjustment is most effective for keeping bulb B at approximately the same brightness?",
            "options": [
                {"key": "A", "text": "Increase bulb A's resistance moderately"},
                {"key": "B", "text": "Increase bulb C's resistance moderately"},
                {"key": "C", "text": "Decrease the resistances of bulbs B and C together"},
                {"key": "D", "text": "Turn the power supply off and on again"},
            ],
            "answer_key": "B",
            "explanation": (
                "In a circuit where A is in series with the parallel section (B, C), increasing one branch resistance in the parallel section raises that branch's voltage drop and helps maintain B's power."
            ),
            "diagram_spec": {"omit_diagram": True},
        }
    },
    "MC_SERIES_PARALLEL_CONFUSION": {
        "default": {
            "type": "mcq",
            "title": "Correcting Series-Parallel Reasoning",
            "question": "As shown, bulb A is in series with a branch controlled by switch S. Bulbs B and C are in parallel in that branch. After the switch closes, which description is correct?",
            "options": [
                {"key": "A", "text": "The total resistance increases, so A dims"},
                {"key": "B", "text": "Branch current increases, so B brightens and C turns off"},
                {"key": "C", "text": "The main circuit current increases, A brightens, and B's voltage drop decreases"},
                {"key": "D", "text": "Current flows only through the branch with the switch"},
            ],
            "answer_key": "C",
            "explanation": (
                "Connecting the parallel branch lowers the equivalent resistance of the parallel section, reducing total circuit resistance and increasing main circuit current, so A brightens; "
                "the voltage drop across B's branch decreases, so B dims."
            ),
            "diagram_spec": {
                "layout": "series_parallel",
                "style": "textbook",
                "bulbs": [
                    {"id": "A", "R": 10.0},
                    {"id": "B", "R": 10.0},
                    {"id": "C", "R": 10.0},
                ],
                "switch": {"present": True, "state": "open", "position": "series"},
                "structure": {
                    "series": ["A"],
                    "parallel": [
                        {"bulbs": ["B"]},
                        {"bulbs": ["C"], "switch": True, "switch_state": "open"},
                    ],
                },
            },
        },
        "template_variant": {
            "type": "mcq",
            "title": "Trend After Parallel Connection",
            "question": "In the textbook experiment, A is in series with a parallel branch containing B and C. After the switch closes, which option best matches the actual physics?",
            "options": [
                {"key": "A", "text": "A dims, B brightens"},
                {"key": "B", "text": "A and B remain unchanged"},
                {"key": "C", "text": "A brightens, and B dims because its voltage drop decreases"},
                {"key": "D", "text": "Only C becomes powered and lights up"},
            ],
            "answer_key": "C",
            "explanation": "The parallel branch lowers equivalent resistance and increases the main circuit current, so series bulb A brightens; the lower voltage drop across the branch makes B dimmer.",
            "diagram_spec": {"omit_diagram": True},
        },
        "param_explore": {
            "type": "mcq",
            "title": "Parameter Exploration: Making A Brighter and B Dimmer",
            "question": "To make bulb A about 20% brighter while B becomes slightly dimmer, which adjustment is most reasonable?",
            "options": [
                {"key": "A", "text": "Decrease A's resistance"},
                {"key": "B", "text": "Decrease the resistance of the new C branch"},
                {"key": "C", "text": "Increase B's resistance"},
                {"key": "D", "text": "Move the switch before A"},
            ],
            "answer_key": "B",
            "explanation": "Reducing the parallel branch resistance lowers equivalent resistance and increases the main circuit current -> A brightens; the branch voltage drop is lower, so B becomes relatively dimmer.",
            "diagram_spec": {"omit_diagram": True},
        },
        "llm_variant": {
            "type": "mcq",
            "title": "Scenario: Correcting Series-Parallel Confusion",
            "question": "A learner thinks that after closing the switch, A will dim and B will brighten. Which explanation best addresses this misconception?",
            "options": [
                {"key": "A", "text": "After the switch closes, the main circuit is shorted and all bulbs turn off"},
                {"key": "B", "text": "The main circuit current increases, so the series bulb receives more power, while the voltage drop across B's branch decreases"},
                {"key": "C", "text": "The switch changes the direction of the supply voltage"},
                {"key": "D", "text": "Only the branch containing the switch lights up"},
            ],
            "answer_key": "B",
            "explanation": "The key is that the parallel branch lowers total resistance -> main circuit current increases, so A brightens; B's voltage drop decreases after current redistribution.",
            "diagram_spec": {"omit_diagram": True},
        },
    },
    "MC_CONSTANT_BRIGHTNESS_BIAS": {
        "default": {
            "type": "mcq",
            "title": "Distinguishing the Brightness Effects of a Parallel Branch",
            "question": "In another experiment, the circuit contains series bulb A and a parallel branch (B, C) controlled by switch S. After the switch closes, which brightness-change prediction is most reasonable?",
            "options": [
                {"key": "A", "text": "All bulbs remain at the same brightness"},
                {"key": "B", "text": "All bulbs brighten by the same amount"},
                {"key": "C", "text": "The main circuit current increases, A brightens, and B dims because its voltage drop decreases"},
                {"key": "D", "text": "Only the newly connected bulb C lights up"},
            ],
            "answer_key": "C",
            "explanation": "The larger main circuit current brightens the series bulb, while the smaller branch voltage drop makes B dimmer.",
            "diagram_spec": {"omit_diagram": True},
        },
        "param_explore": {
            "type": "mcq",
            "title": "Parameter Analysis: Voltage Drops Do Not Change Uniformly",
            "question": "After closing the switch, I_total changes from 0.6A to 0.8A, and A's power changes from 3.6W to 6.4W. Which conclusion is most credible?",
            "options": [
                {"key": "A", "text": "All bulbs have the same power, so brightness stays unchanged"},
                {"key": "B", "text": "A is brighter, while B dims because the branch voltage drops"},
                {"key": "C", "text": "A is dimmer and B is brighter"},
                {"key": "D", "text": "Only C is connected; A and B are unaffected"},
            ],
            "answer_key": "B",
            "explanation": "The higher total current shows that the overall power distribution changes, but the parallel branch voltage drop decreases, so B does not keep its original brightness.",
            "diagram_spec": {"omit_diagram": True},
        },
        "llm_variant": {
            "type": "mcq",
            "title": "Scenario: Does Brightness Change Uniformly?",
            "question": "A learner insists that all bulbs must either brighten together or dim together. Which statement best refutes this idea?",
            "options": [
                {"key": "A", "text": "Series bulbs have the same current, so their brightness changes uniformly"},
                {"key": "B", "text": "Current redistribution in the parallel branch can lower some branch voltages, so brightness can differ"},
                {"key": "C", "text": "Whenever a switch is present, bulbs do not light"},
                {"key": "D", "text": "Identical bulb labels guarantee identical brightness"},
            ],
            "answer_key": "B",
            "explanation": "After current redistribution in the parallel section, each bulb may have different voltage and power, so brightness does not necessarily change uniformly.",
            "diagram_spec": {"omit_diagram": True},
        },
    },
    "MC_SWITCH_LOCALITY_FALLACY": {
        "default": {
            "type": "mcq",
            "title": "Reasoning Task: How a Switch Affects a Distant Bulb",
            "question": "In the same circuit, switch S controls the branch near bulb C. After switch S closes, the brightness change of bulb A is mainly caused by:",
            "options": [
                {"key": "A", "text": "The switch affects only the nearby branch and is unrelated to A"},
                {"key": "B", "text": "The main circuit current changes, so A's current changes as well"},
                {"key": "C", "text": "A's resistance is short-circuited by the switch"},
                {"key": "D", "text": "A is completely disconnected from the supply"},
            ],
            "answer_key": "B",
            "explanation": "The series section shares the same current. Introducing a new branch changes total resistance, which changes the current through A.",
            "diagram_spec": {"omit_diagram": True},
        }
    },
    "MC_COMPONENT_FAILURE_FALLACY": {
        "default": {
            "type": "mcq",
            "title": "Fault Assumption vs. Normal Operation",
            "question": "In an experiment, a student thinks all bulbs will turn off after the switch closes because the circuit is shorted. Which explanation better matches the actual physics?",
            "options": [
                {"key": "A", "text": "The new branch shorts the supply, so all bulb currents become 0"},
                {"key": "B", "text": "The power supply turns off and burns out every bulb"},
                {"key": "C", "text": "After current redistribution in the parallel branch, each bulb still has current, but the power values change"},
                {"key": "D", "text": "Only series bulb A continues to light"},
            ],
            "answer_key": "C",
            "explanation": "After the switch closes, the circuit is still normally powered. The power distribution changes, but the bulbs do not all turn off.",
            "diagram_spec": {"omit_diagram": True},
        },
        "template_variant": {
            "type": "mcq",
            "title": "Troubleshooting: Why the Bulbs Do Not All Turn Off",
            "question": "If all bulb powers actually drop to 0 in an experiment, which condition is the most likely real fault?",
            "options": [
                {"key": "A", "text": "The supply is disconnected or damaged"},
                {"key": "B", "text": "The parallel branch reduces equivalent resistance"},
                {"key": "C", "text": "The switch changes from open to closed"},
                {"key": "D", "text": "The bulb sockets are swapped"},
            ],
            "answer_key": "A",
            "explanation": "If all bulb powers are 0, the supply or the whole loop is more likely disconnected; the parallel branch itself does not cause that outcome.",
            "diagram_spec": {"omit_diagram": True},
        },
    },
    "GENERIC_MISCONCEPTION": {
        "default": {
            "type": "mcq",
            "title": "Core Practice: Trend After Closing a Parallel Branch",
            "question": "After the switch closes, the added parallel branch has the same resistance as the original branch. Which statement is correct?",
            "options": [
                {"key": "A", "text": "Total resistance is unchanged"},
                {"key": "B", "text": "Main circuit current decreases"},
                {"key": "C", "text": "Main circuit current increases, and series bulb A brightens"},
                {"key": "D", "text": "All bulbs remain at the same brightness"},
            ],
            "answer_key": "C",
            "explanation": "The parallel branch lowers total resistance -> main circuit current increases -> the series bulb brightens.",
            "diagram_spec": {"omit_diagram": True},
        }
    },
}


def get_template_for_code(code: str | None, strategy: str | None) -> Dict[str, Any] | None:
    if not code:
        return None
    bucket = TEMPLATE_MAP.get(code.upper())
    if not bucket:
        return None

    candidates = []
    if strategy:
        candidates.append(strategy)
    candidates.append("default")

    for key in candidates:
        if key and key in bucket:
            return deepcopy(bucket[key])

    # fallback to first available variant
    first = next(iter(bucket.values()), None)
    return deepcopy(first) if first else None
