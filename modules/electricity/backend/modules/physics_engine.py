"""
通用电路求解引擎（Neuro-Symbolic Bridge 的物理真值层）
=====================================================

设计目标：
1. 接受 perception.py 输出的"结构化元件列表"，而非硬编码 if/elif。
2. 支持前端滑杆传来的参数覆盖（overrides），用于实时 /simulate 路由。
3. 一次仿真返回所有节点电压、所有元件电流/功率，方便前端按需取用。
4. 显式建模"开关"（闭合=1mΩ，断开=1GΩ 而非省略，避免 SPICE 浮空节点报错）。
5. 保留旧的 calculate_circuit_power(circuit_id) 接口，老脚本不受影响。

元件描述格式（components: list[dict]）：
    {"type": "V",  "id": "1",  "nodes": ["in", "0"], "value": 12.0}
    {"type": "R",  "id": "A",  "nodes": ["in", "n1"], "value": 10.0}
    {"type": "SW", "id": "S1", "nodes": ["n1", "n2"], "closed": True}

返回格式：
    {
      "node_voltages": {"in": 12.0, "n1": 6.0, ...},
      "elements": {
          "R_A": {"voltage": 6.0, "current": 0.6, "power": 3.6, "resistance": 10.0},
          "V_1": {"voltage": 12.0, "current": 0.6, "power": 7.2},
          ...
      },
      "summary": {"I_main": 0.6}   # 主电源（第一个 V）的电流
    }
"""

import threading

import os
try:
    import PySpice.Logging.Logging as Logging
    from PySpice.Spice.Netlist import Circuit
    from PySpice.Unit import u_V, u_Ohm
    Logging.setup_logging(logging_level='ERROR')
    SPICE_AVAILABLE = True
except ImportError:
    SPICE_AVAILABLE = False

ACTIVE_SOLVER = "not-tested"
def simulate(components, overrides=None, circuit_name="generic"):
    global ACTIVE_SOLVER
    mode = os.getenv("ELECTRICITY_SOLVER", "auto")
    if mode not in ("auto", "spice", "nodal"):
        raise ValueError("ELECTRICITY_SOLVER must be auto, spice or nodal")
    if mode == "spice" and not SPICE_AVAILABLE:
        raise RuntimeError("Install requirements-spice.txt and the ngspice shared library")
    if SPICE_AVAILABLE and mode != "nodal":
        try:
            result = _simulate_spice(components, overrides, circuit_name)
            ACTIVE_SOLVER = "pyspice"
            return result
        except (OSError, ImportError):
            if mode == "spice": raise
    from modules.nodal_solver import simulate as portable_simulate
    result = portable_simulate(components, overrides, circuit_name)
    ACTIVE_SOLVER = "nodal-dc"
    return result

# 开关电阻：闭合 1mΩ（近似导线），断开 1GΩ（近似断路但保持 DC 路径，避免 PySpice 浮空节点错误）
_SWITCH_R_CLOSED = 1e-3
_SWITCH_R_OPEN = 1e9
_SIMULATE_LOCK = threading.Lock()


def _normalize_node(n):
    """PySpice 用整数 0 表示 ground；其余节点统一为字符串。"""
    if str(n) == "0":
        return 0
    return str(n)


def _simulate_spice(components, overrides=None, circuit_name="generic"):
    """
    通用电路仿真。

    Parameters
    ----------
    components : list[dict]
        元件列表，见模块 docstring。
    overrides : dict, optional
        参数覆盖，键为元件 id（如 "1" 对应 V1，"A" 对应 R_A，"S" 对应 SW_S）。
        - 对 V/R：覆盖 value（浮点数）。
        - 对 SW：覆盖 closed（布尔）。
        例：{"1": 9.0, "A": 20.0, "S": True}
    circuit_name : str
        仿真器内部名，无功能影响。
    """
    overrides = overrides or {}
    circuit = Circuit(circuit_name)

    resistors = []   # [(key, n1, n2, R)]，key 已含前缀 'R_' 或 'SW_'
    sources = []     # [(id, n_pos, n_neg, V)]

    for comp in components:
        ctype = comp["type"].upper()
        cid = comp["id"]
        n1, n2 = comp["nodes"]
        n1, n2 = _normalize_node(n1), _normalize_node(n2)

        if ctype == "V":
            value = float(overrides.get(cid, comp["value"]))
            circuit.V(cid, n1, n2, value @ u_V)
            sources.append((cid, n1, n2, value))

        elif ctype == "R":
            value = float(overrides.get(cid, comp["value"]))
            value = max(value, 1e-3)  # PySpice 不接受 0 电阻
            circuit.R(cid, n1, n2, value @ u_Ohm)
            resistors.append((f"R_{cid}", n1, n2, value))

        elif ctype == "SW":
            closed = bool(overrides.get(cid, comp.get("closed", False)))
            r_eq = _SWITCH_R_CLOSED if closed else _SWITCH_R_OPEN
            circuit.R(f"SW{cid}", n1, n2, r_eq @ u_Ohm)
            resistors.append((f"SW_{cid}", n1, n2, r_eq))

        else:
            raise ValueError(f"Unsupported component type: {ctype}")

    # PySpice/ngspice uses shared CFFI state; serialize solving to avoid
    # duplicate initialization errors under concurrent web requests.
    with _SIMULATE_LOCK:
        simulator = circuit.simulator(temperature=25, nominal_temperature=25)
        analysis = simulator.operating_point()

        node_voltages = {"0": 0.0}
        for node_name in analysis.nodes:
            node_voltages[str(node_name)] = float(analysis[str(node_name)][0])

    def _v(node):
        if node == 0 or str(node) == "0":
            return 0.0
        return node_voltages.get(str(node), 0.0)

    elements = {}

    # 电阻：U=V1-V2, I=U/R, P=U*I（带正负号，方向由 nodes 顺序决定）
    for key, n1, n2, R in resistors:
        u = _v(n1) - _v(n2)
        i = u / R
        p = u * i  # 恒非负（耗散功率）
        elements[key] = {
            "voltage": round(u, 6),
            "current": round(i, 6),
            "power": round(p, 6),
            "resistance": R,
        }

    # 电压源电流：用 KCL 在正极节点统计——流出正极节点的所有电阻支路电流之和
    for cid, n_pos, n_neg, V in sources:
        i_out = 0.0
        for r_key, r_n1, r_n2, R in resistors:
            if r_n1 == n_pos:
                i_out += (_v(r_n1) - _v(r_n2)) / R
            elif r_n2 == n_pos:
                i_out += (_v(r_n2) - _v(r_n1)) / R
        elements[f"V_{cid}"] = {
            "voltage": round(V, 6),
            "current": round(i_out, 6),
            "power": round(V * i_out, 6),
        }

    summary = {}
    if sources:
        main_id = sources[0][0]
        summary["I_main"] = elements[f"V_{main_id}"]["current"]

    return {
        "node_voltages": {k: round(v, 6) for k, v in node_voltages.items()},
        "elements": elements,
        "summary": summary,
    }


# ----------------------------------------------------------------------
# 题目库：供 server.py / 前端按 id 调用（后续会迁到 data/questions/*.json）
# ----------------------------------------------------------------------

QUESTION_LIBRARY = {
    # Q29：灯泡 A 在干路；灯泡 B 在下支路；灯泡 C 在上支路（受开关 S 控制）
    # 开关断开 -> A、B 串联（C 断路）
    # 开关闭合 -> B、C 并联，再与 A 串联
    "q29": [
        {"type": "V",  "id": "1", "nodes": ["in", "0"],  "value": 12.0},
        {"type": "R",  "id": "A", "nodes": ["in", "n1"], "value": 10.0},
        {"type": "R",  "id": "B", "nodes": ["n1", "0"],  "value": 10.0},
        {"type": "SW", "id": "S", "nodes": ["n1", "n2"], "closed": False},
        {"type": "R",  "id": "C", "nodes": ["n2", "0"],  "value": 10.0},
    ],
}


# ----------------------------------------------------------------------
# 向后兼容：保留旧接口 calculate_circuit_power
# ----------------------------------------------------------------------

def calculate_circuit_power(circuit_id):
    """旧接口：输入 'circuit_1' / 'circuit_2' / 'circuit_3'，仅供 visual_gen.py 等老脚本使用。"""
    legacy = {
        "circuit_1": [
            {"type": "V", "id": "1", "nodes": ["input", "0"], "value": 1.5},
            {"type": "R", "id": "1", "nodes": ["input", "0"], "value": 10.0},
        ],
        "circuit_2": [
            {"type": "V", "id": "1", "nodes": ["n1", "0"],      "value": 1.5},
            {"type": "R", "id": "in1", "nodes": ["n1", "input"], "value": 0.001},
            {"type": "V", "id": "2", "nodes": ["n2", "0"],      "value": 1.5},
            {"type": "R", "id": "in2", "nodes": ["n2", "input"], "value": 0.001},
            {"type": "R", "id": "1", "nodes": ["input", "0"],   "value": 10.0},
        ],
        "circuit_3": [
            {"type": "V", "id": "1", "nodes": ["mid", "0"],     "value": 1.5},
            {"type": "V", "id": "2", "nodes": ["input", "mid"], "value": 1.5},
            {"type": "R", "id": "1", "nodes": ["input", "0"],   "value": 10.0},
        ],
    }
    if circuit_id not in legacy:
        raise ValueError(f"Unknown legacy circuit_id: {circuit_id}")
    result = simulate(legacy[circuit_id], circuit_name=f"Test_{circuit_id}")
    voltage = result["node_voltages"]["input"]
    power = (voltage ** 2) / 10.0
    return {
        "circuit": circuit_id,
        "voltage_V": round(voltage, 2),
        "power_W": round(power, 4),
    }


# ================= 自验证入口 =================
if __name__ == "__main__":
    print("⚙️ [Neuro-Symbolic Bridge] PySpice 引擎自验证\n")

    # ---- 1. 旧接口回归测试 ----
    print("--- 旧接口回归测试 ---")
    for cid in ["circuit_1", "circuit_2", "circuit_3"]:
        r = calculate_circuit_power(cid)
        print(f"  {cid}: U={r['voltage_V']}V, P={r['power_W']}W")

    # ---- 2. 新接口 Q29 双状态自验证（与 simulation_gen.py JS 硬编码真值对照）----
    print("\n--- Q29 物理真值校验 ---")
    q29 = QUESTION_LIBRARY["q29"]

    r_open = simulate(q29, overrides={"S": False}, circuit_name="Q29_open")
    I_o = r_open["summary"]["I_main"]
    PA_o = r_open["elements"]["R_A"]["power"]
    PB_o = r_open["elements"]["R_B"]["power"]
    print(f"  [开关断开] I={I_o:.3f}A (期望 0.600)  "
          f"P_A={PA_o:.3f}W (期望 3.600)  P_B={PB_o:.3f}W (期望 3.600)")

    r_close = simulate(q29, overrides={"S": True}, circuit_name="Q29_close")
    I_c = r_close["summary"]["I_main"]
    PA_c = r_close["elements"]["R_A"]["power"]
    PB_c = r_close["elements"]["R_B"]["power"]
    PC_c = r_close["elements"]["R_C"]["power"]
    print(f"  [开关闭合] I={I_c:.3f}A (期望 0.800)  "
          f"P_A={PA_c:.3f}W (期望 6.400)  P_B={PB_c:.3f}W (期望 1.600)  "
          f"P_C={PC_c:.3f}W (期望 1.600)")

    # ---- 3. 参数覆盖演示（前端滑杆场景）----
    print("\n--- 模拟前端滑杆：电源 9V + R_A 调到 20Ω + 开关闭合 ---")
    r_custom = simulate(q29, overrides={"1": 9.0, "A": 20.0, "S": True})
    print(f"  I={r_custom['summary']['I_main']:.3f}A  "
          f"P_A={r_custom['elements']['R_A']['power']:.3f}W  "
          f"P_B={r_custom['elements']['R_B']['power']:.3f}W")

    # ---- 4. 数值断言（CI 友好）----
    assert abs(I_o - 0.6) < 1e-3, f"开关断开总电流偏差: {I_o}"
    assert abs(I_c - 0.8) < 1e-3, f"开关闭合总电流偏差: {I_c}"
    assert abs(PA_o - 3.6) < 1e-3
    assert abs(PA_c - 6.4) < 1e-3
    assert abs(PB_c - 1.6) < 1e-3
    print("\n✅ 所有断言通过，物理引擎重构完成。")
