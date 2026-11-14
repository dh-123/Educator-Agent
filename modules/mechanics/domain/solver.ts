import type { CausalStep, CollisionParams, ForceVector, InclineParams, MechanicsEvidence, PulleyParams, SpringParams } from "./types";

// 重力加速度（m/s²）
export const G = 9.8;

// 斜面滑块求解器：输入 θ/μ/m，输出标准答案 + 受力 + 因果链 + 适用条件。
// 确定性、可手算复核；a = g(sinθ − μcosθ)。
export function solveIncline(params: InclineParams): MechanicsEvidence {
  const { thetaDeg, mu, mass } = params;
  const th = (thetaDeg * Math.PI) / 180;
  const sinT = Math.sin(th);
  const cosT = Math.cos(th);

  // 静摩擦略大于动摩擦，用于判断是否滑动
  const muStatic = params.muStatic ?? mu + 0.05;
  const sliding = sinT > muStatic * cosT;

  const Gw = mass * G;
  const N = Gw * cosT;
  const f = sliding ? mu * N : Gw * sinT; // 滑动=动摩擦；静止=平衡沿面分量
  const a = sliding ? G * (sinT - mu * cosT) : 0;

  const forces: ForceVector[] = [
    { name: "G", label: "重力", magnitude: Gw, directionDeg: -90 },
    { name: "N", label: "支持力", magnitude: N, directionDeg: 90 - thetaDeg },
    { name: "f", label: "摩擦力", magnitude: f, directionDeg: 180 - thetaDeg },
  ];

  const causalChain: CausalStep[] = [
    {
      step: 1,
      law: "力的分解",
      description: "重力沿斜面的分量",
      formula: `G∥ = mg·sinθ = ${Gw.toFixed(2)} × ${sinT.toFixed(3)} = ${(Gw * sinT).toFixed(2)} N`,
      result: Gw * sinT,
    },
    {
      step: 2,
      law: "法向平衡",
      description: "垂直斜面方向受力平衡",
      formula: `N = mg·cosθ = ${Gw.toFixed(2)} × ${cosT.toFixed(3)} = ${N.toFixed(2)} N`,
      result: N,
    },
    {
      step: 3,
      law: "摩擦判断",
      description: sliding
        ? `μs·cosθ = ${(muStatic * cosT).toFixed(3)} < sinθ = ${sinT.toFixed(3)} → 滑块滑动`
        : `μs·cosθ = ${(muStatic * cosT).toFixed(3)} ≥ sinθ = ${sinT.toFixed(3)} → 静止（自锁）`,
      formula: sliding ? `f = μk·N = ${f.toFixed(2)} N` : `f = G∥ = ${f.toFixed(2)} N`,
      result: f,
    },
  ];
  if (sliding) {
    causalChain.push({
      step: 4,
      law: "牛顿第二定律",
      description: "沿斜面合力产生加速度",
      formula: `a = g(sinθ − μcosθ) = ${a.toFixed(2)} m/s²`,
      result: a,
    });
  }

  return {
    scene: { type: "incline", params: { thetaDeg, mu, mass } },
    answer: { a, N, f, Gw, sliding: sliding ? 1 : 0 },
    forces,
    causalChain,
    conditions: [sliding ? "滑块滑动" : "滑块静止（自锁）"],
  };
}

// 滑轮连接体求解器：桌面滑块 A（mA）经轻绳绕过定滑轮连接悬挂物 B（mB），桌面摩擦 μ。
// 运动时 a = (mB − μ·mA)·g / (mA + mB)，绳张力 T = mB·(g − a)。
export function solvePulley(params: PulleyParams): MechanicsEvidence {
  const { mA, mB, mu } = params;
  const muStatic = mu + 0.05;
  const GA = mA * G;
  const GB = mB * G;

  // 悬挂物重力能否克服 A 的最大静摩擦
  const moving = GB > muStatic * GA;

  const N = GA; // 桌面对 A 的支持力
  let a = 0;
  let T = 0;
  let f = 0;
  if (moving) {
    a = ((mB - mu * mA) * G) / (mA + mB);
    T = mB * (G - a);
    f = mu * GA;
  } else {
    a = 0;
    T = GB; // 静止：绳张力等于悬挂物重力
    f = GB; // A 上静摩擦平衡张力
  }

  const forces: ForceVector[] = [
    { name: "T", label: "绳张力", magnitude: T, directionDeg: 0 },
    { name: "f", label: "摩擦力", magnitude: f, directionDeg: 180 },
    { name: "N", label: "A 支持力", magnitude: N, directionDeg: 90 },
    { name: "G_A", label: "A 重力", magnitude: GA, directionDeg: -90 },
    { name: "G_B", label: "B 重力", magnitude: GB, directionDeg: -90 },
  ];

  const causalChain: CausalStep[] = [
    {
      step: 1,
      law: "运动判定",
      description: `悬挂重力 mB·g = ${GB.toFixed(2)} N ${moving ? ">" : "≤"} 最大静摩擦 μs·mA·g = ${(muStatic * GA).toFixed(2)} N`,
      formula: moving ? "系统加速运动" : "静止（摩擦足以平衡）",
      result: moving ? 1 : 0,
    },
  ];
  if (moving) {
    causalChain.push({
      step: 2,
      law: "整体法",
      description: "把 A、B 看作整体，合外力为 mB·g − μ·mA·g",
      formula: `a = (mB − μ·mA)·g / (mA + mB) = ${a.toFixed(2)} m/s²`,
      result: a,
    });
    causalChain.push({
      step: 3,
      law: "隔离法（B）",
      description: "对悬挂物 B 用牛顿第二定律求绳张力",
      formula: `T = mB·(g − a) = ${T.toFixed(2)} N`,
      result: T,
    });
  }

  return {
    scene: { type: "pulley", params: { mA, mB, mu } },
    answer: { a, T, f, N, GA, GB, moving: moving ? 1 : 0 },
    forces,
    causalChain,
    conditions: [moving ? "系统加速运动" : "静止（摩擦足以平衡）"],
  };
}

// 小车碰撞求解器：m1 以 v0 撞静止的 m2，恢复系数 e（1=弹性，0=完全非弹性）。
// 动量守恒 + 恢复系数定义：v1'=(m1−e·m2)/(m1+m2)·v0，v2'=(m1(1+e))/(m1+m2)·v0。
export function solveCollision(params: CollisionParams): MechanicsEvidence {
  const { m1, m2, v0, e } = params;
  const v1 = ((m1 - e * m2) / (m1 + m2)) * v0;
  const v2 = ((m1 * (1 + e)) / (m1 + m2)) * v0;
  const pBefore = m1 * v0;
  const pAfter = m1 * v1 + m2 * v2;
  const keBefore = 0.5 * m1 * v0 * v0;
  const keAfter = 0.5 * m1 * v1 * v1 + 0.5 * m2 * v2 * v2;
  const keLoss = keBefore - keAfter;

  const forces: ForceVector[] = [
    { name: "v0", label: "碰前入射速度", magnitude: v0, directionDeg: 0 },
    { name: "v1", label: "碰后 m1 速度", magnitude: v1, directionDeg: v1 >= 0 ? 0 : 180 },
    { name: "v2", label: "碰后 m2 速度", magnitude: v2, directionDeg: 0 },
  ];

  const causalChain: CausalStep[] = [
    {
      step: 1,
      law: "动量守恒",
      description: "光滑水平面，系统合外力为零",
      formula: `m1·v0 = m1·v1' + m2·v2' = ${pBefore.toFixed(2)} kg·m/s`,
      result: pBefore,
    },
    {
      step: 2,
      law: "恢复系数",
      description: "e = (v2' − v1') / v0，联立动量守恒求解",
      formula: `v1' = ${v1.toFixed(2)} m/s，v2' = ${v2.toFixed(2)} m/s`,
      result: v2,
    },
    {
      step: 3,
      law: "动能变化",
      description: e === 1 ? "弹性碰撞动能守恒" : e === 0 ? "完全非弹性碰撞动能损失最大" : "部分非弹性",
      formula: `Ek: ${keBefore.toFixed(2)} J → ${keAfter.toFixed(2)} J，损失 ${keLoss.toFixed(2)} J`,
      result: keLoss,
    },
  ];

  return {
    scene: { type: "collision", params: { m1, m2, v0, e } },
    answer: { v1, v2, pBefore, pAfter, keBefore, keAfter, keLoss, e },
    forces,
    causalChain,
    conditions: [e === 1 ? "弹性碰撞（动能守恒）" : e === 0 ? "完全非弹性碰撞（碰后同速）" : "非弹性碰撞"],
  };
}

// 弹簧振子求解器：水平弹簧 k、质量 m、振幅 A 的简谐运动。
// ω=√(k/m)，T=2π/ω，v_max=ωA，总机械能 E=½kA²（Ek+Ep 恒定）。
export function solveSpring(params: SpringParams): MechanicsEvidence {
  const { k, mass, amplitude } = params;
  const omega = Math.sqrt(k / mass);
  const period = (2 * Math.PI) / omega;
  const vMax = omega * amplitude;
  const E = 0.5 * k * amplitude * amplitude;

  const forces: ForceVector[] = [
    { name: "F", label: "回复力", magnitude: k * amplitude, directionDeg: 180 },
  ];

  const causalChain: CausalStep[] = [
    { step: 1, law: "简谐运动", description: "角频率由 k 与 m 决定", formula: `ω = √(k/m) = ${omega.toFixed(2)} rad/s`, result: omega },
    { step: 2, law: "周期", description: "完成一次全振动的时间", formula: `T = 2π/ω = ${period.toFixed(3)} s`, result: period },
    { step: 3, law: "最大速度", description: "经过平衡位置时速度最大", formula: `v_max = ωA = ${vMax.toFixed(2)} m/s`, result: vMax },
    { step: 4, law: "机械能守恒", description: "动能与弹性势能相互转化，总量不变", formula: `E = ½kA² = ${E.toFixed(3)} J`, result: E },
  ];

  return {
    scene: { type: "spring", params: { k, mass, amplitude } },
    answer: { omega, period, vMax, E, k, mass, amplitude },
    forces,
    causalChain,
    conditions: ["简谐运动 · 机械能守恒"],
  };
}
