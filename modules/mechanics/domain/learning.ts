import type { MechanicsEvidence } from "./types";
import { inclineMisconceptions } from "./incline-guidance";
export type Remedy = { label: string; preset?: Record<string, number> };
export type PredictOption = { label: string; correct?: boolean; misconception?: string; misconceptionId?: string; remedy?: Remedy };
export type Prediction = { question: string; options: PredictOption[] };
const predictions: Record<string, Prediction> = {
  incline: {
      question: "滑块正沿斜面下滑。若此刻把摩擦降到 μ=0（绝对光滑），物块接下来会？",
      options: [
        { label: "立即停下来", misconception: "力是维持运动的原因", remedy: { label: "看 μ=0 时反而加速下滑", preset: { mu: 0, muStatic: 0 } } },
        { label: "减速后停下", misconception: "运动需要力来维持", remedy: { label: "看 μ=0 时速度越来越大", preset: { mu: 0, muStatic: 0 } } },
        { label: "加速度变大，继续加速下滑", correct: true },
        { label: "改为匀速下滑", misconception: "无摩擦就等于匀速", remedy: { label: "看 μ=0 时 a=g·sinθ 仍在加速", preset: { mu: 0, muStatic: 0 } } },
      ],
    },
  pulley: {
      question: "系统加速运动时，绳张力 T 与悬挂物重力 mB·g 相比？",
      options: [
        { label: "T = mB·g", misconception: "绳张力总等于悬挂物重力", remedy: { label: "释放后对比 T 与 mB·g 读数", preset: { mB: 2 } } },
        { label: "T < mB·g", correct: true },
        { label: "T > mB·g", misconception: "张力会比重力还大", remedy: { label: "看 B 向下加速，合力向下故 T<mB·g", preset: { mB: 2 } } },
        { label: "无法比较", misconception: "不清楚加速时张力与重力关系", remedy: { label: "隔离 B 用牛二看 T=mB(g−a)", preset: { mB: 2 } } },
      ],
    },
  collision: {
      question: "完全非弹性碰撞（碰后粘在一起）中，系统的动能？",
      options: [
        { label: "守恒，和碰前一样", misconception: "混淆动量守恒与动能守恒", remedy: { label: "切到完全非弹性看动能损失", preset: { e: 0 } } },
        { label: "不守恒，部分转成内能", correct: true },
        { label: "全部变为 0", misconception: "以为粘住就没有动能", remedy: { label: "看碰后整体仍在运动、动能>0", preset: { e: 0 } } },
        { label: "比碰前更大", misconception: "以为碰撞会凭空产生能量", remedy: { label: "看动能损失≥0，不会增加", preset: { e: 0 } } },
      ],
    },
  spring: {
      question: "振子经过平衡位置（x=0）的瞬间，动能与弹性势能？",
      options: [
        { label: "动能最大、势能为 0", correct: true },
        { label: "动能为 0、势能最大", misconception: "混淆平衡位置与最大位移处", remedy: { label: "释放看 x=0 时 Ek 最大、Ep=0", preset: {} } },
        { label: "两者都为 0", misconception: "以为平衡位置没有能量", remedy: { label: "看总能量 E 恒定不为 0", preset: {} } },
        { label: "两者都最大", misconception: "以为能量可以同时最大", remedy: { label: "看 Ek 与 Ep 此消彼长", preset: {} } },
      ],
    },
};
export function getPrediction(model: string, evidence: MechanicsEvidence): Prediction | undefined {
  const original = predictions[model];
  if (!original) return;
  if (model === "incline") return {
    question: "按当前倾角和摩擦条件，从静止释放滑块后，它会怎样运动？",
    options: evidence.answer.sliding ? [
      { label: "保持静止", misconceptionId: inclineMisconceptions.threshold, misconception: "当前沿斜面重力已超过最大静摩擦，不能保持静止。" },
      { label: "沿斜面向上运动", misconceptionId: inclineMisconceptions.force, misconception: "当前合力沿斜面向下。" },
      { label: "沿斜面加速下滑", correct: true },
      { label: "沿斜面匀速下滑", misconceptionId: inclineMisconceptions.force, misconception: "当前沿面合力不为零，速度会变化。" },
    ] : [
      { label: "保持静止", correct: true },
      { label: "沿斜面向上运动", misconceptionId: inclineMisconceptions.force, misconception: "静摩擦足以平衡沿面重力，不会自行向上运动。" },
      { label: "沿斜面加速下滑", misconceptionId: inclineMisconceptions.threshold, misconception: "从静止释放时需先判断最大静摩擦能否平衡沿面重力。" },
      { label: "沿斜面匀速下滑", misconceptionId: inclineMisconceptions.force, misconception: "没有初速度且沿面合力为零时保持静止。" },
    ],
  };
  if (model === "pulley") return {
    question: "按当前质量和摩擦条件从静止释放，绳张力与悬挂物重力相比如何？",
    options: original.options.map((option, i) => ({ ...option, correct: i === (evidence.answer.moving ? 1 : 0), remedy: { label: "尝试无摩擦滑轮实验", preset: { mu: 0, mB: 2 } },
      misconception: evidence.answer.moving ? option.misconception : "当前系统保持静止，悬挂物受力平衡，张力等于重力。" })),
  };
  if (model === "collision") return {
    question: evidence.answer.e === 1 ? "当前为弹性碰撞，碰撞前后系统总动能如何变化？" : "当前为完全非弹性碰撞，碰撞前后系统总动能如何变化？",
    options: original.options.map((option, i) => ({ ...option, correct: i === (evidence.answer.e === 1 ? 0 : 1),
      misconception: evidence.answer.e === 1 ? "当前选择的是理想弹性碰撞，系统动量和总动能均守恒。" : option.misconception })),
  };
  return original;
}
