import { solveIncline } from "./solver";

export const inclineMisconceptions = {
  threshold: "incline.static-friction-threshold",
  force: "incline.force-motion-direction",
} as const;
export type InclineMisconception = typeof inclineMisconceptions[keyof typeof inclineMisconceptions];
export function isInclineMisconception(id: unknown): id is InclineMisconception {
  return id === inclineMisconceptions.threshold || id === inclineMisconceptions.force;
}

export function normalizeInclineMisconception(id: string | undefined): InclineMisconception | undefined {
  if (isInclineMisconception(id)) return id;
  switch (id) {
    case "incline.static-test":
      return inclineMisconceptions.threshold;
    case "incline.zero-force":
    case "incline.net-force":
    case "incline.instant-stop":
    case "incline.instant-reverse":
    case "incline.force-stops-motion":
    case "incline.motion-without-net-force":
      return inclineMisconceptions.force;
  }
}

export function getInclineGuidance(id: InclineMisconception) {
  const threshold = id === inclineMisconceptions.threshold;
  const base = { theta: 30, mu: 0.2, muStatic: 0.35, mass: 2 };
  const groups = threshold
    ? [base, { ...base, muStatic: 0.7 }]
    : [{ ...base, mass: 1 }, { ...base, mass: 3 }];
  const trials = groups.map((parameters, index) => ({
    slot: index === 0 ? "A" : "B",
    parameters,
    evidence: solveIncline({ ...parameters, thetaDeg: parameters.theta }),
  }));
  return {
    title: threshold ? "验证静摩擦的启动条件" : "比较沿面合力与加速度",
    hint: threshold
      ? "先比较沿斜面的重力分量与最大静摩擦力。哪一组的静摩擦足以维持平衡？"
      : "合力方向决定加速度方向。两组只改变质量，沿面合力和质量会怎样一起变化？",
    question: threshold ? "从静止释放后，哪一组会开始下滑？" : "两组从静止释放，哪一组的下滑加速度更大？",
    options: threshold ? ["只有 A", "只有 B", "两组都会", "两组都不会"] : ["A 组", "B 组", "两组相同"],
    answerIndex: threshold
      ? (trials[0].evidence.answer.sliding ? 0 : 1)
      : (Math.abs(trials[0].evidence.answer.a - trials[1].evidence.answer.a) < 1e-8 ? 2 : trials[0].evidence.answer.a > trials[1].evidence.answer.a ? 0 : 1),
    trials,
  };
}
