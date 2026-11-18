# Mechanics

`workspace.ts` 导出包含笔记、目标、独立实验入口的完整工作台；`lab.ts` 导出实验组件与求解器。原宿主 features/science-studio/MechanicsWorkspace.tsx 仅作兼容转发。

## 学习状态、错题归纳与针对性练习

- `learning/store.ts` 将力学预测和练习结果以版本化键 `intelligent-tutor:mechanics-learning-events:v1` 保存在当前浏览器，最多保留最近 300 条精简事件，不保存答案全文。
- 预测揭晓后记录模型知识点、正误和可选错误概念；最近 5 次相关记录中至少 2 次错误或部分正确时显示巩固建议，最近两次正确时清除提醒。
- `learning/practice-bank.ts` 根据薄弱知识点提供受力方向、滑轮张力、碰撞守恒和弹簧能量练习。答题结果继续进入同一事件记录，形成后续验证闭环。
- 目前状态按浏览器本地保存，不跨设备或账号同步；练习使用人工编写题目，不调用大模型。新增知识点时应同时补充稳定的 `knowledgeId`、错误概念映射和对应练习题。

工作台依赖本目录、modules/shared/useBrowserDraft.ts、原有 React/Next/Matter.js/lucide-react，AI 额外需要 openai/zod 与服务器端认证/限流。独立服务不是力学基础实验的要求，AI 仍只手动调用。

完整交付约定见 [模块交付说明](../../docs/MODULE_HANDOFF.md)。现有强类型实验恢复与记录接口保持兼容，不要求化学复制其领域类型。
