export type MechanicsPracticeQuestion = {
  id: string;
  knowledgeId: string;
  prompt: string;
  options: string[];
  answerIndex: number;
  explanation: string;
  misconceptionIds: Array<string | undefined>;
  misconceptionLabels: Array<string | undefined>;
};

const questions: MechanicsPracticeQuestion[] = [
  {
    id: "incline-resultant-direction-01", knowledgeId: "incline.prediction",
    prompt: "滑块已沿斜面向下运动，且沿斜面方向的合力向下。它接下来如何运动？",
    options: ["沿斜面减速下滑", "沿斜面加速下滑", "立刻静止", "改为沿斜面上滑"], answerIndex: 1,
    explanation: "加速度方向由合力方向决定。合力沿斜面向下，因此加速度向下，滑块下滑速度增大。",
    misconceptionIds: ["incline.motion-needs-force", undefined, "incline.force-stops-motion", "incline.force-motion-direction"],
    misconceptionLabels: ["把力当成维持运动的原因", undefined, "把受力变化误认为物体会立即停止", "混淆合力方向与速度方向"],
  },
  {
    id: "pulley-tension-01", knowledgeId: "pulley.prediction",
    prompt: "悬挂物正在向下加速。忽略滑轮和绳子的质量，绳张力 T 与悬挂物重力 m·g 的关系是？",
    options: ["T = m·g", "T < m·g", "T > m·g", "无法判断"], answerIndex: 1,
    explanation: "悬挂物向下加速，合力向下，因此 m·g - T = m·a > 0，得到 T < m·g。",
    misconceptionIds: ["pulley.tension-equals-weight", undefined, "pulley.tension-exceeds-weight", "pulley.ignore-acceleration"],
    misconceptionLabels: ["认为绳张力始终等于重力", undefined, "认为加速时张力大于重力", "没有用加速度方向判断合力"],
  },
  {
    id: "collision-energy-01", knowledgeId: "collision.prediction",
    prompt: "两辆小车发生完全非弹性碰撞并粘在一起。忽略外力，碰撞前后哪些量守恒？",
    options: ["总动量守恒，系统动能不守恒", "总动量和系统动能都守恒", "总动量不守恒，系统动能守恒", "总动量和系统动能都不守恒"], answerIndex: 0,
    explanation: "碰撞过程外力冲量可忽略时总动量守恒；完全非弹性碰撞中部分动能转化为内能等，系统动能不守恒。",
    misconceptionIds: [undefined, "collision.momentum-energy-confusion", "collision.energy-only", "collision.no-conservation"],
    misconceptionLabels: [undefined, "混淆动量守恒与动能守恒", "误认为动能守恒而动量不守恒", "忽略碰撞系统的动量守恒条件"],
  },
  {
    id: "spring-energy-01", knowledgeId: "spring.prediction",
    prompt: "理想弹簧振子经过平衡位置时，动能和弹性势能分别如何？",
    options: ["动能最大，弹性势能最小", "动能最小，弹性势能最大", "两者都最大", "两者都为零"], answerIndex: 0,
    explanation: "平衡位置处速度最大，所以动能最大；相对平衡位置的形变量为零，弹性势能最小。",
    misconceptionIds: [undefined, "spring.equilibrium-energy-reversed", "spring.energy-both-max", "spring.energy-both-zero"],
    misconceptionLabels: [undefined, "混淆平衡位置与最大位移处的能量", "认为动能和弹性势能能同时最大", "认为平衡位置处系统没有能量"],
  },
];

export function getPracticeForKnowledge(knowledgeId: string): MechanicsPracticeQuestion | undefined {
  return questions.find((question) => question.knowledgeId === knowledgeId);
}
