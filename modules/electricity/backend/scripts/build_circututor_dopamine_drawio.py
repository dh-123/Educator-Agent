#!/usr/bin/env python3
"""Build a coarse-grained editable draw.io framework figure for CircuTutor."""

from __future__ import annotations

import xml.etree.ElementTree as ET
from pathlib import Path


OUTS = [
    Path("my paper/circututor_framework.drawio"),
    Path("my paper/circututor_framework_dopamine.drawio"),
]
STYLE_MD = Path("my paper/circututor_framework_dopamine_style.md")
BRIEF = Path("my paper/circututor_framework_diagram_brief.md")
LOG = Path("my paper/circututor_framework_defect_log.md")
DLOG = Path("my paper/circututor_framework_dopamine_defect_log.md")

W, H = 1700, 860

COL = {
    "paper": "#FBFAF7",
    "ink": "#243447",
    "muted": "#5B6773",
    "stroke": "#52616F",
    "stroke_light": "#BAC3CC",
    "white": "#FFFFFF",
    "gray": "#F7F9FC",
    "blue": "#EAF3FF",
    "green": "#EAF8F0",
    "orange": "#FFF4E6",
    "purple": "#F4ECFF",
    "red": "#FFEDED",
    "yellow": "#FFF7DE",
    "accent": "#D49A45",
}


def text_style(fs: int = 12, *, bold: bool = False, color: str | None = None, align: str = "left") -> str:
    return (
        "text;html=1;strokeColor=none;fillColor=none;whiteSpace=wrap;overflow=visible;"
        f"fontFamily=Helvetica;fontSize={fs};fontColor={color or COL['ink']};"
        f"fontStyle={1 if bold else 0};align={align};verticalAlign=middle;"
    )


def card_style(fill: str, fs: int = 12, *, bold: bool = False, stroke: str | None = None) -> str:
    return (
        "rounded=1;whiteSpace=wrap;html=1;arcSize=10;"
        f"fillColor={fill};strokeColor={stroke or COL['stroke']};strokeWidth=1.5;"
        f"fontFamily=Helvetica;fontSize={fs};fontColor={COL['ink']};"
        f"fontStyle={1 if bold else 0};align=center;verticalAlign=middle;spacing=8;"
    )


def container_style(fs: int = 14) -> str:
    return (
        "rounded=1;whiteSpace=wrap;html=1;arcSize=8;fillColor=none;"
        f"strokeColor={COL['stroke']};strokeWidth=1.4;dashed=1;dashPattern=8 6;"
        f"fontFamily=Helvetica;fontSize={fs};fontColor={COL['ink']};"
        "fontStyle=1;align=left;verticalAlign=top;spacing=10;"
    )


def edge_style(color: str = COL["stroke"], width: float = 1.8, *, dashed: bool = False, arrow: bool = True) -> str:
    dash = "dashed=1;dashPattern=8 6;" if dashed else ""
    end = "endArrow=blockThin;endFill=1;" if arrow else "endArrow=none;startArrow=none;"
    return (
        "edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;"
        f"{end}strokeColor={color};strokeWidth={width};{dash}"
        "fontFamily=Helvetica;fontSize=10;fontColor=#52616F;"
    )


def add_cell(root, cid, value="", style="", *, vertex=False, edge=False, parent="1",
             source=None, target=None, x=None, y=None, w=None, h=None,
             points=None, source_point=None, target_point=None):
    attrs = {"id": cid, "value": value, "style": style, "parent": parent}
    if vertex:
        attrs["vertex"] = "1"
    if edge:
        attrs["edge"] = "1"
    if source:
        attrs["source"] = source
    if target:
        attrs["target"] = target
    cell = ET.SubElement(root, "mxCell", attrs)
    geom_attrs = {"as": "geometry"}
    if edge:
        geom_attrs["relative"] = "1"
    else:
        geom_attrs.update({"x": str(x), "y": str(y), "width": str(w), "height": str(h)})
    geom = ET.SubElement(cell, "mxGeometry", geom_attrs)
    if source_point:
        ET.SubElement(geom, "mxPoint", {"x": str(source_point[0]), "y": str(source_point[1]), "as": "sourcePoint"})
    if target_point:
        ET.SubElement(geom, "mxPoint", {"x": str(target_point[0]), "y": str(target_point[1]), "as": "targetPoint"})
    if points:
        arr = ET.SubElement(geom, "Array", {"as": "points"})
        for px, py in points:
            ET.SubElement(arr, "mxPoint", {"x": str(px), "y": str(py)})
    return cell


def add_text(root, cid, x, y, w, h, label, fs=12, *, bold=False, color=None, align="left"):
    return add_cell(root, cid, label, text_style(fs, bold=bold, color=color, align=align), vertex=True, x=x, y=y, w=w, h=h)


def add_rect(root, cid, x, y, w, h, label, fill, fs=12, *, bold=False, stroke=None):
    return add_cell(root, cid, label, card_style(fill, fs, bold=bold, stroke=stroke), vertex=True, x=x, y=y, w=w, h=h)


def add_container(root, cid, x, y, w, h, label):
    return add_cell(root, cid, label, container_style(), vertex=True, x=x, y=y, w=w, h=h)


def add_edge(root, cid, label, source, target, sp, tp, *, color=COL["stroke"], width=1.8, dashed=False, points=None):
    return add_cell(
        root,
        cid,
        label,
        edge_style(color, width, dashed=dashed),
        edge=True,
        source=source,
        target=target,
        source_point=sp,
        target_point=tp,
        points=points or [],
    )


def add_line(root, cid, x1, y1, x2, y2, *, color=COL["accent"], width=4):
    return add_cell(root, cid, "", edge_style(color, width, arrow=False), edge=True, source_point=(x1, y1), target_point=(x2, y2))


def add_chip(root, cid, x, y, label, fill, w=130):
    return add_rect(root, cid, x, y, w, 30, label, fill, 10, bold=True, stroke=COL["stroke_light"])


def build_tree() -> ET.Element:
    mxfile = ET.Element("mxfile", {"host": "app.diagrams.net", "agent": "Codex", "version": "26.0.9", "pages": "1"})
    diagram = ET.SubElement(mxfile, "diagram", {"id": "circututor-framework-coarse", "name": "CircuTutor Framework"})
    model = ET.SubElement(
        diagram,
        "mxGraphModel",
        {
            "dx": str(W),
            "dy": str(H),
            "grid": "1",
            "gridSize": "10",
            "guides": "1",
            "tooltips": "1",
            "connect": "1",
            "arrows": "1",
            "fold": "1",
            "page": "1",
            "pageScale": "1",
            "pageWidth": str(W),
            "pageHeight": str(H),
            "background": COL["paper"],
            "math": "0",
            "shadow": "0",
        },
    )
    root = ET.SubElement(model, "root")
    ET.SubElement(root, "mxCell", {"id": "0"})
    ET.SubElement(root, "mxCell", {"id": "1", "parent": "0"})

    add_text(root, "title", 58, 28, 880, 36, "CircuTutor Framework", 25, bold=True)
    add_text(
        root,
        "subtitle",
        60,
        64,
        1030,
        32,
        "A task-agnostic pipeline that turns circuit learning problems and learner predictions into physics-grounded feedback and adaptive practice.",
        12,
        color=COL["muted"],
    )
    add_line(root, "top_rule", 58, 106, 1642, 106)
    add_chip(root, "chip_task", 1120, 36, "task-agnostic", COL["blue"], 132)
    add_chip(root, "chip_physics", 1264, 36, "physics-grounded", COL["green"], 150)
    add_chip(root, "chip_diagnostic", 1426, 36, "diagnostic", COL["purple"], 116)
    add_chip(root, "chip_adaptive", 1554, 36, "adaptive", COL["yellow"], 104)

    add_container(root, "outer_scope", 60, 132, 1580, 620, "Core data flow")

    cards = [
        ("task_spec", 102, 238, 230, 140, "Structured\nCircuit Task", "problem statement\ncircuit specification\nlearning target", COL["blue"]),
        ("learner", 392, 238, 230, 140, "Learner\nInteraction", "exploration state\nprediction / answer\ninteraction trace", COL["yellow"]),
        ("simulation", 682, 238, 230, 140, "Physics-Grounded\nSimulation", "circuit state\nPySpice solver\nphysical ground truth", COL["green"]),
        ("feedback", 972, 238, 230, 140, "Diagnostic\nFeedback", "comparison evidence\ncausal explanation\nmisconception signal", COL["orange"]),
        ("practice", 1262, 238, 230, 140, "Adaptive\nPractice", "practice strategy\nfollow-up exercise\nnew task package", COL["purple"]),
    ]
    for cid, x, y, w, h, title, body, fill in cards:
        add_rect(root, cid, x, y, w, h, f"{title}\n\n{body}", fill, 14, bold=True)

    # Main data flow.
    add_edge(root, "edge_task_to_learner", "render task", "task_spec", "learner", (332, 308), (392, 308), color=COL["stroke"])
    add_edge(root, "edge_learner_to_sim", "parameterized state", "learner", "simulation", (622, 308), (682, 308), color=COL["stroke"])
    add_edge(root, "edge_sim_to_feedback", "physical evidence", "simulation", "feedback", (912, 308), (972, 308), color=COL["accent"])
    add_edge(root, "edge_feedback_to_practice", "diagnosed need", "feedback", "practice", (1202, 308), (1262, 308), color=COL["accent"])

    # Cross-check prediction path.
    add_edge(
        root,
        "edge_prediction_to_feedback",
        "learner response",
        "learner",
        "feedback",
        (507, 378),
        (1087, 378),
        color=COL["stroke"],
        dashed=True,
        points=[(507, 456), (1087, 456)],
    )

    # Supporting abstractions instead of per-question details.
    add_container(root, "data_contracts", 126, 508, 1368, 152, "Data contracts")
    add_rect(root, "contract_task", 174, 562, 210, 54, "task package", COL["white"], 11, bold=True, stroke=COL["stroke_light"])
    add_rect(root, "contract_state", 438, 562, 210, 54, "learner state", COL["white"], 11, bold=True, stroke=COL["stroke_light"])
    add_rect(root, "contract_evidence", 702, 562, 210, 54, "physical evidence", COL["white"], 11, bold=True, stroke=COL["stroke_light"])
    add_rect(root, "contract_feedback", 966, 562, 210, 54, "feedback record", COL["white"], 11, bold=True, stroke=COL["stroke_light"])
    add_rect(root, "contract_practice", 1230, 562, 210, 54, "practice task", COL["white"], 11, bold=True, stroke=COL["stroke_light"])

    # Keep contract arrows subtle and broad.
    add_edge(root, "edge_contract_1", "", "contract_task", "contract_state", (384, 589), (438, 589), color=COL["stroke_light"])
    add_edge(root, "edge_contract_2", "", "contract_state", "contract_evidence", (648, 589), (702, 589), color=COL["stroke_light"])
    add_edge(root, "edge_contract_3", "", "contract_evidence", "contract_feedback", (912, 589), (966, 589), color=COL["stroke_light"])
    add_edge(root, "edge_contract_4", "", "contract_feedback", "contract_practice", (1176, 589), (1230, 589), color=COL["stroke_light"])

    # Adaptive loop, drawn outside the core flow.
    add_edge(
        root,
        "edge_adaptive_loop",
        "reuse as next structured task",
        "practice",
        "task_spec",
        (1377, 378),
        (217, 238),
        color=COL["blue"],
        dashed=True,
        points=[(1588, 378), (1588, 742), (70, 742), (70, 238)],
    )

    # Optional authoring is deliberately compressed.
    add_rect(root, "optional_authoring", 218, 688, 1188, 46, "Optional authoring path: learning material or instructor design -> structured task package", COL["gray"], 12, bold=True, stroke=COL["stroke_light"])
    add_edge(root, "edge_authoring_to_task", "", "optional_authoring", "task_spec", (218, 711), (217, 378), color=COL["stroke_light"], dashed=True, points=[(164, 711), (164, 378)])

    add_text(
        root,
        "bottom_note",
        120,
        794,
        1460,
        28,
        "The figure intentionally abstracts away question-specific elements. Different circuit topologies, components, learning targets, and answer formats use the same data-flow pipeline.",
        10,
        color=COL["muted"],
        align="center",
    )

    return mxfile


def write_style_contract() -> None:
    STYLE_MD.write_text(
        """# CircuTutor Coarse-Grained Framework Figure

## Style Extraction: `提示词.jpg`

### 1. Palette
| role | hex | used on |
|------|-----|---------|
| background | #FBFAF7 | warm paper canvas |
| neutral cards | #FFFFFF / #F7F9FC | contracts and optional authoring |
| pale blue | #EAF3FF | structured task |
| pale yellow | #FFF7DE | learner state |
| pale green | #EAF8F0 | physics simulation |
| pale orange | #FFF4E6 | diagnostic feedback |
| pale purple | #F4ECFF | adaptive practice |
| dark ink/stroke | #243447 / #52616F | text and outlines |
| accent orange | #D49A45 | evidence and diagnostic arrows |

### 2. Typography
- Heading font: Helvetica, 25 pt, bold.
- Section label font: Helvetica, 14 pt, bold.
- Module card font: Helvetica, 11-13 pt.
- Arrow label font: Helvetica, 10 pt.

### 3. Shape Language
- Large dashed container for core data flow.
- Five large pastel cards for the method pipeline.
- One compact data-contract strip to show information objects without per-question details.

### 4. Semantic Justification
| element | visual form | meaning | justified |
|---|---|---|---|
| five main cards | pipeline modules | paper-level system components | YES |
| data-contract strip | five compact white cards | abstract data objects moving through the system | YES |
| dashed loop | feedback arrow | adaptive practice returns to the task pipeline | YES |
| optional authoring band | compressed side path | task construction source without claiming runtime parsing | YES |
""",
        encoding="utf-8",
    )


def write_brief_and_log() -> None:
    BRIEF.write_text(
        """# CircuTutor Framework Diagram Brief

## Goal
Create a coarse-grained, task-agnostic framework figure for CircuTutor. The figure should communicate the system data flow without committing to any specific circuit topology, component type, question format, or learning target.

## Design Decision
The previous versions were too fine-grained because they exposed task-specific entities such as concrete components, per-component physical variables, or one example outcome. This version intentionally abstracts those details into five method-level modules and five data contracts.

## Data Flow
1. A `Structured Circuit Task` is rendered in the learner interface.
2. The learner produces an exploration state and a prediction/answer.
3. The current circuit state is sent to `Physics-Grounded Simulation` to obtain physical ground truth.
4. Simulation evidence and learner response are combined in `Diagnostic Feedback`.
5. The diagnosed learning need drives `Adaptive Practice`.
6. The generated practice task re-enters the same structured task pipeline.

## Scope
This diagram is valid for different DC circuit tasks, including different topologies, components, target concepts, and answer formats. It avoids bulbs, fixed numeric values, and q29-specific details.
""",
        encoding="utf-8",
    )
    log = """# CircuTutor Framework Diagram Defect Log

## Latest Redesign
- Replaced fine-grained circuit/example content with a coarse-grained data-flow diagram.
- Removed question-specific elements, component-level variables, specific circuit topology, fixed numeric outcomes, and concrete feedback examples.
- Preserved top-conference visual style through warm background, pastel semantic cards, dashed containers, and labeled orthogonal arrows.

## Validation Pending
Static validation should be run after generation using `validate_drawio.py` and `validate_visual_quality.py`.

## Visual Verification Limitation
Browser automation and draw.io export are not available in this environment. Final visual polish should be confirmed by opening the preview HTML or `.drawio` file in diagrams.net.
"""
    LOG.write_text(log, encoding="utf-8")
    DLOG.write_text(log, encoding="utf-8")


def build() -> None:
    mxfile = build_tree()
    ET.indent(mxfile, space="  ")
    for out in OUTS:
        out.parent.mkdir(parents=True, exist_ok=True)
        ET.ElementTree(mxfile).write(out, encoding="unicode", xml_declaration=False)
        print(out)
    write_style_contract()
    write_brief_and_log()
    print(STYLE_MD)


if __name__ == "__main__":
    build()
