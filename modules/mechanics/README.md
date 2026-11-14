# Mechanics

`workspace.ts` 导出包含笔记、目标、独立实验入口的完整工作台；`lab.ts` 导出实验组件与求解器。原宿主 features/science-studio/MechanicsWorkspace.tsx 仅作兼容转发。

工作台依赖本目录、modules/shared/useBrowserDraft.ts、原有 React/Next/Matter.js/lucide-react，AI 额外需要 openai/zod 与服务器端认证/限流。独立服务不是力学基础实验的要求，AI 仍只手动调用。

完整交付约定见 [模块交付说明](../../docs/MODULE_HANDOFF.md)。现有强类型实验恢复与记录接口保持兼容，不要求化学复制其领域类型。
