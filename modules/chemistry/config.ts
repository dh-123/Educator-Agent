import type { Lesson, SubjectConfig } from "../contracts";

export const config = {
    name: "化学", product: "ChemCorrector", eyebrow: "化学反应 · 实验 01", title: "观察蓝色沉淀的形成",
    description: "从接触到反应，让每一个化学现象都有清晰的观察依据。",
    question: "判断沉淀形成的事件顺序，首先应观察哪一项？",
    options: ["容器的外形", "液滴接触与沉淀出现的先后", "背景的颜色", "画面的播放速度"], correct: 1,
    hint: "找到液滴与溶液接触的时刻，再观察接触前后是否出现新的固体。",
    explanation: "应将液滴接触与沉淀出现的时刻对应起来。在本案例中，蓝色沉淀应在试剂接触、混合后形成。",
    goal: "将可观察现象与反应事件顺序对应", tags: ["沉淀反应", "现象观察", "科学核验"],
    parameter: "反应进度", unit: "%", min: 0, max: 100, initial: 65,
    action: "标注反应区域", active: "显示", inactive: "隐藏", preview: true,
    sceneTitle: "反应观察", legend: "反应区域", sceneHelp: "调整下方参数，观察示意状态", precision: 0, step: 1, switchHelp: "改变观察方式", observationPrompt: "找到液滴与溶液接触的时刻，再观察接触前后是否出现新的固体。",
} satisfies SubjectConfig;

export const lesson: Lesson = { subject: "chemistry", title: "观察蓝色沉淀的形成", subtitle: "在反应中寻找关键的视觉证据", level: "现象观察", time: "15 分钟", number: "01" };
