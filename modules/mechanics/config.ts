import type { Lesson, SubjectConfig } from "../contracts";

export const config = {
    name: "力学", product: "PhysLab", eyebrow: "力与运动 · 实验 01", title: "斜面上的力与运动",
    description: "改变斜面的倾角，让抽象的受力关系变得可观察。",
    question: "忽略摩擦时，增大斜面倾角，物体沿斜面的加速度会怎样变化？",
    options: ["增大", "减小", "保持不变", "变为零"], correct: 0,
    hint: "试着把重力分解到沿斜面与垂直斜面的两个方向。哪一个分量带来运动变化？",
    explanation: "在忽略摩擦的示例中，沿斜面的重力分量随倾角增大而增大，因此加速度增大。",
    goal: "建立斜面倾角与沿面受力的联系", tags: ["受力分析", "斜面运动", "参数探索"],
    parameter: "斜面倾角", unit: "°", min: 15, max: 45, initial: 30,
    action: "显示受力分解", active: "显示", inactive: "隐藏", preview: true,
    sceneTitle: "受力分析", legend: "受力方向", sceneHelp: "调整下方参数，观察示意状态", precision: 0, step: 1, switchHelp: "改变观察方式", observationPrompt: "试着把重力分解到沿斜面与垂直斜面的两个方向。哪一个分量带来运动变化？",
} satisfies SubjectConfig;

export const lesson: Lesson = { subject: "mechanics", title: "斜面上的力与运动", subtitle: "用受力分析解释运动变化", level: "概念建构", time: "20 分钟", number: "01" };
