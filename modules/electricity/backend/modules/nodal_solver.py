"""Portable DC solver for the original V/R/SW contract (modified nodal analysis)."""
import numpy as np


def simulate(components, overrides=None, circuit_name="generic"):
    overrides = overrides or {}
    nodes = sorted({str(n) for c in components for n in c["nodes"]} - {"0"})
    indices = {n: i for i, n in enumerate(nodes)}
    sources, resistors = [], []
    for c in components:
        kind, cid = c["type"].upper(), c["id"]
        n1, n2 = map(str, c["nodes"])
        if kind == "V":
            sources.append((cid, n1, n2, float(overrides.get(cid, c["value"]))))
        elif kind in ("R", "SW"):
            resistance = max(float(overrides.get(cid, c.get("value", 1))), 1e-3) if kind == "R" else (1e-3 if bool(overrides.get(cid, c.get("closed", False))) else 1e9)
            resistors.append((f"{kind}_{cid}", n1, n2, resistance))
        else:
            raise ValueError(f"Unsupported component type: {kind}")
    size = len(nodes) + len(sources)
    matrix, rhs = np.zeros((size, size)), np.zeros(size)
    for _, n1, n2, r in resistors:
        for node, other in ((n1, n2), (n2, n1)):
            if node != "0":
                i = indices[node]
                matrix[i, i] += 1 / r
                if other != "0": matrix[i, indices[other]] -= 1 / r
    for j, (_, n1, n2, voltage) in enumerate(sources):
        row = len(nodes) + j
        for node, sign in ((n1, 1), (n2, -1)):
            if node != "0":
                i = indices[node]
                matrix[i, row] += sign
                matrix[row, i] += sign
        rhs[row] = voltage
    try:
        solution = np.linalg.solve(matrix, rhs)
    except np.linalg.LinAlgError as error:
        raise ValueError("Circuit is floating or has inconsistent ideal voltage sources") from error
    voltages = {"0": 0.0, **{n: float(solution[i]) for n, i in indices.items()}}
    elements = {}
    for key, n1, n2, r in resistors:
        u = voltages[n1] - voltages[n2]
        elements[key] = dict(voltage=round(u, 6), current=round(u/r, 6), power=round(u*u/r, 6), resistance=r)
    # Match the legacy contract: source current is delivered current out of its + terminal.
    for j, (cid, _, _, voltage) in enumerate(sources):
        current = -float(solution[len(nodes) + j])
        elements[f"V_{cid}"] = dict(voltage=round(voltage, 6), current=round(current, 6), power=round(voltage*current, 6))
    return dict(node_voltages={n: round(v, 6) for n, v in voltages.items()}, elements=elements,
                summary={"I_main": elements[f"V_{sources[0][0]}"]["current"]} if sources else {})
