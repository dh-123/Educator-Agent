// 力学求解器的数据结构定义（真相层，UI 无关）
// 对齐总方案：求解器输出 = ScienceEvidence（标准答案 + 因果链 + 受力 + 适用条件）

export type MechanicsSceneType = "incline" | "pulley" | "collision" | "spring";

export interface InclineParams {
  thetaDeg: number; // 斜面倾角（度）
  muStatic?: number; // 静摩擦系数，省略时兼容旧配置
  mu: number; // 动摩擦因数
  mass: number; // 质量（kg）
}

export interface PulleyParams {
  mA: number; // 桌面滑块质量（kg）
  mB: number; // 悬挂物质量（kg）
  mu: number; // 桌面动摩擦因数
}

export interface CollisionParams {
  m1: number; // 入射小车质量（kg）
  m2: number; // 被碰小车质量（kg，初速为 0）
  v0: number; // 入射小车初速度（m/s）
  e: number; // 恢复系数：1=弹性，0=完全非弹性
}

export interface SpringParams {
  k: number; // 劲度系数（N/m）
  mass: number; // 振子质量（kg）
  amplitude: number; // 振幅（m）
}

export interface ForceVector {
  name: string; // "G" | "N" | "f"
  label: string; // 中文名
  magnitude: number; // 大小（N）
  directionDeg: number; // 物理方向角（度，0=右，逆时针为正，y 向上）
}

export interface CausalStep {
  step: number;
  law: string; // 依据的物理规律
  description: string; // 自然语言说明
  formula: string; // 代入数值后的表达式
  result: number; // 该步结果
}

export interface MechanicsEvidence {
  scene: { type: MechanicsSceneType; params: Record<string, number> };
  answer: Record<string, number>; // 如 { a, N, f, Gw, sliding }
  forces: ForceVector[];
  causalChain: CausalStep[];
  conditions: string[];
}
