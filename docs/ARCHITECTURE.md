# 项目框架与分模块开发

项目使用 Next.js App Router、React、TypeScript、Tailwind CSS 和 next-intl。采用单应用内的学科模块结构，共用依赖和构建流程；目前不是三个独立部署的软件包。

## 目录职责

```text
app/                          路由、布局、服务端入口
  prototype/page.tsx          公共科学工作台，默认电学
  mechanics/page.tsx          完整力学实验台
  electricity/page.tsx        电学工作台
  chemistry/page.tsx          化学工作台
  api/ocr/route.ts            共用 OCR 接口
features/science-studio/      跨学科的公共交互与界面
  ScienceStudio.tsx           导航、预测/观察/解释、会话记录、教师演示
  ExperimentScene.tsx         根据注册表渲染学科场景
  studio.css                 公共工作台样式
modules/
  contracts.ts               学科配置、课程、场景 Props 的公共契约
  registry.ts                三个模块的组合注册入口
  mechanics/
    index.ts                 力学预览模块公开入口
    config.ts                力学课程、提示、参数配置
    lab.ts                   完整力学实验台、求解器与领域类型公开入口
    components/              预览场景、MechanicsLab、SandboxLab、求解结果场景
    domain/                  solver.ts、types.ts
  electricity/
    index.ts                 电学模块公开入口
    config.ts                电学课程、提示、参数配置
    components/              电路场景
  chemistry/
    index.ts                 化学模块公开入口
    config.ts                化学课程、提示、参数配置
    components/              化学反应场景
components/                  共用 UI、题图输入、OCR 结果与导出组件
lib/                         共用 OCR、图片处理、导出、鉴权和限流
i18n/ + messages/            国际化配置与文案
```

## 依赖方向

路由负责选择页面；公共工作台通过 `modules/registry.ts` 组合各学科；每个学科实现 `SubjectModule` 契约。学科模块可以引用 `contracts.ts` 和通用组件、工具，不能反向引用路由、工作台或其他学科实现。ESLint 对这些反向依赖和跨学科导入提供检查。

普通模块的 `index.ts` 导出 `config`、`lesson`、`Scene` 组成的模块对象。力学完整实验台另由 `lab.ts` 导出，避免预览注册表导入完整沙盒与 Matter.js。外部代码应优先使用公开入口，领域内代码使用相对路径。

## 分别开发三个模块

| 学科 | 主要开发目录 | 调试入口 | 当前能力 |
|---|---|---|---|
| 力学 | `modules/mechanics/` | `/mechanics`；`/prototype` 中的力学预览 | 求解器、二维场景、自由搭建沙盒与教学交互 |
| 电学 | `modules/electricity/` | `/electricity` | 并联电路交互示意和预设教学反馈 |
| 化学 | `modules/chemistry/` | `/chemistry` | 沉淀反应示意和预设教学反馈 |

修改课程内容、参数范围和界面提示，在对应的 `config.ts` 中完成；修改可视化，在对应的 `components/ExperimentScene.tsx` 中完成。场景接收统一的 `running`、`connected`、`value`、`compact`、`onToggle`，由各模块解释其学科含义。

完整力学实验台的斜面与小车碰撞已使用 `simulation/engine.ts` 的 Matter.js 固定步长仿真；其余实验保持原实现。物理假设、控制方式和测试容差见 [力学仿真说明](MECHANICS_SIMULATION.md)。

主页力学板块已通过 `features/science-studio/MechanicsWorkspace.tsx` 直接接入完整实验台，保持独立模块和主页外观。原预览及独立页面保留，详见 [整合与一步还原说明](MECHANICS_INTEGRATION.md)。

增加求解器时，在所属模块创建 `domain/`，保持计算函数不依赖 React 或浏览器；增加复杂交互时，在所属模块创建组件或 `hooks/`。需要专属页面时，在模块中实现实验台并从独立入口导出，`app/<学科>/page.tsx` 只负责装配。

只有三个学科都需要的交互才放入 `features/science-studio/` 或共用组件。新增服务器接口放在 `app/api/<学科>/`，调用对应模块的服务端实现；密钥继续保存在服务端环境变量中，不能从客户端模块入口导出。

## 当前边界

本次调整是代码组织和模块边界重构，没有增加电学、化学的真实数值求解器。公共教师面板、学习路径和题目示例仍以电学演示数据为主；学习记录与草稿仍在页面内存中，刷新后重置。三个学科入口共用公共工作台，页内切换不会改变地址；力学完整实验台维持原入口。

## 验证与运行

在含 `package.json` 的内层项目目录运行：

```powershell
pnpm.cmd dev
pnpm.cmd exec tsc --noEmit
pnpm.cmd lint
pnpm.cmd build
```

本次没有升级依赖或修改密钥配置，原有 OCR 与访问码接口保持原路径。
