# 力学学习支持功能

力学模块在实验预测与针对性练习中记录学习事件，并据此展示知识点状态、常见错误和巩固建议。

## 功能目录

```text
modules/mechanics/
├─ components/
│  └─ MechanicsLearningSupport.tsx  学习状态、错题归纳和练习界面
├─ learning/
│  ├─ store.ts                      浏览器本地学习事件存储
│  └─ practice-bank.ts              力学知识点练习题
└─ integration/
   └─ MechanicsWorkspace.tsx       接入工作台协议并组合学习支持界面
```

## 数据流

1. 学生在力学实验中提交预测并查看结果，实验组件发出 `prediction.revealed` 事件。
2. 力学工作台补充当前会话标识，将事件追加到本地存储，并继续转发给宿主工作台。
3. 共享评估器根据事件计算近期知识点状态和干预建议；力学界面按知识点呈现状态及错误归纳。
4. 学生可从对应知识点打开题库练习。提交后生成 `answer.submitted` 事件，复用相同评估流程。

事件遵循 `modules/workspace-contracts.ts` 中的 `LearningEventInput` / `LearningEvent` 协议。事件只保留知识点、结果和可选错误标签，不保存自由文本答案。

## 持久化和边界

- 浏览器 `localStorage` 键：`intelligent-tutor:mechanics-learning-events:v1`。
- 最多保留最近 300 条事件；页面重新打开后可继续汇总。
- 当前数据只在本机浏览器内，不会跨设备同步，也不代表已建立账号级学习档案。
- 实践题库是模块内静态内容。新增题目时，需维护知识点 ID、选项、答案、解析和错误选项对应的误区标签。
- 后续若迁移到服务端，应保留事件协议，通过宿主认证与服务端 API 同步；不要让力学模块直接依赖化学或电学内部实现。

## 扩展建议

新增可评估交互时，使用稳定的 `knowledgeId` 和统一事件类型；不要将实验配置快照或原始答案塞进误区字段。评估阈值及建议逻辑继续集中在 `modules/learning/assess.ts`，力学专属题库和展示留在 `modules/mechanics/`。
