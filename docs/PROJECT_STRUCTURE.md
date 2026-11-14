# 项目目录结构与模块对齐说明

本文说明当前仓库的职责边界、模块约定和三组开发者协作时应保留的宿主接口。三个学科模块成熟度与技术栈不同，但有独立目录、入口和服务边界。

## 当前项目目录

```text
intelligent-tutor-main/
├─ app/                         Next.js 路由、页面和服务端 API
│  ├─ api/
│  │  ├─ electricity/backend/   电学 Flask 服务的同源代理
│  │  ├─ mechanics/derive/      力学 AI 解析 API
│  │  ├─ chemistry/             化学学习方案、练习和作答 API
│  │  └─ ocr/                   原有 OCR API
│  ├─ prototype/                当前主页实验工作台入口（左侧导航）
│  ├─ science-modules/          当前也使用主页工作台；交付包中改为独立模块页
│  ├─ mechanics/                旧的独立力学页面路由，保留以兼容
│  └─ chemistry/, electricity/  原有学科入口/页面
├─ components/                  宿主通用 UI 组件
├─ features/science-studio/     主页实验工作台、导航、样式与集成开关
├─ modules/                     可独立开发和交付的学科模块（主要开发边界）
│  ├─ contracts.ts              学科与课程基础类型
│  ├─ workspace-contracts.ts    工作台、记录和快照通用协议
│  ├─ registry.ts               宿主使用的模块注册表
│  ├─ shared/                   跨学科共享基础设施
│  ├─ integration/              多模块组合页及模块集成适配
│  ├─ mechanics/                力学模块
│  ├─ electricity/              电学模块及其原有 Flask 后端
│  └─ chemistry/                ChemCorrector 工作台、领域逻辑和模型服务
├─ lib/                          宿主认证、OCR、导出、图像等通用服务
├─ integration/                  交付适配页、宿主依赖示例和本地服务配置
├─ public/                       Next.js 公共静态资源
├─ i18n/, messages/              国际化配置和文案
├─ scripts/                      安装、启动、模块检查与交付打包脚本
├─ tests/                        自动化测试
├─ docs/                         架构、开发和交接说明
├─ exports/                      生成的交付包和检查产物
├─ package.json                  Node 脚本和依赖声明
└─ pnpm-lock.yaml                pnpm 依赖锁文件
```

## 学科模块内部结构

各模块可按自身技术选型调整内部子目录，但应保留模块根目录、清晰的公开入口和宿主交接边界：

```text
modules/<subject>/
├─ module.json             模块元数据：入口、能力、路由、依赖与后端
├─ README.md               本模块说明、配置方法和运行方式
├─ config.ts               模块默认配置
├─ index.ts                对宿主/其它模块公开的导出
├─ workspace.ts            符合宿主工作台协议的挂接入口
├─ components/             模块 UI 组件
├─ domain/                 领域模型、规则和业务逻辑（适用时）
├─ simulation/             仿真、动画或计算引擎（适用时）
├─ server/                 服务端专用逻辑（适用时）
└─ ...                     模块自有资源、测试或后端
```

### 当前各模块的主要实现

- **力学**：`modules/mechanics/components/` 放实验 UI；`domain/` 放实验状态、求解、观察和推导；`simulation/` 放动画与对比仿真；`server/` 放服务端解析；`integration/MechanicsWorkspace.tsx` 和 `workspace.ts` 是工作台接入点。
- **电学**：`modules/electricity/components/ElectricityWorkspace.tsx` 是宿主 UI 包装入口；`backend/` 保留原 Flask/Jinja 项目及其独立数据和资源；`server/proxy.ts`、`app/api/electricity/backend/` 负责同源转发。原页面通过 iframe 运行，便于完整保留既有交互。
- **化学**：`modules/chemistry/workspace.ts` 是完整学习工作台入口；`domain/` 放反应模板、观察、题目和学习逻辑；`server/` 放服务端模型与评分业务；`app/api/chemistry/route.ts` 是独立 API，静态图片位于 `public/chemcorrector/`。`index.ts` 与 `config.ts` 保留原预览注册契约。

## 宿主与模块之间的边界

1. **学科业务代码留在自己的目录。** 化学可使用自己的框架、依赖或服务；避免从 `modules/chemistry` 直接导入 `modules/mechanics` 或 `modules/electricity` 的业务实现。
2. **跨模块公共能力放 `modules/shared/`，模块组合放 `modules/integration/`。** 只有确实通用的类型或基础设施才进入 shared；不要把某个学科的业务规则抽成“公共”代码。
3. **工作台入口遵循 `modules/workspace-contracts.ts`。** 各模块从自己的 `workspace.ts` 暴露宿主入口；宿主通过薄适配传入记录回调。快照/恢复能力尚未在三个模块中完全统一，新增协议能力应保持可选或有迁移方案。
4. **API 路径按学科隔离。** 新 API 使用 `/api/chemistry/...`，不要占用或改写已有 `/api/mechanics/...`、`/api/electricity/...` 路由。
5. **样式限制在模块容器内。** 优先使用 CSS Modules 或带模块根类的选择器，避免全局 `button`、`body` 等规则影响主页和其它学科。
6. **模块元数据与宿主导航分开。** 在 `module.json` 写清运行依赖、入口和可选服务；导航/注册只做薄适配，不把化学内部页面实现塞进 `ScienceStudio.tsx`。
7. **保留宿主配置。** 合并时不要覆盖接收方的 `package.json`、锁文件、`.env.local`、认证和导航。新增依赖应说明用途与版本，并单独协商；密钥放环境配置，不进入源码或压缩包。

## 开发与合并流程

1. 在 `modules/<subject>/` 内实现各学科功能，并维护 `README.md`、`module.json` 和公开导出。
2. 先通过模块级入口验证学科自身运行，再由宿主工作台或 `modules/integration/` 进行组合。
3. 需要新增宿主 API 时，新增 `app/api/chemistry/...` 路由，并将密钥、外部服务地址等留在服务端环境变量。
4. 向主分支合并时，逐项检查依赖、Next.js/React 版本、CSS 全局影响、根路径别名、环境变量名称和本地服务端口。
5. 有意修改共享协议、路由、主页导航或集成开关时，在 PR 中注明影响范围和回滚方式；不要为接入化学而重写力学/电学已有实现。

## 本地运行与交付入口

- Node 项目使用仓库指定的 `pnpm` 和锁文件。基础命令可查根目录 `package.json` 与 `README.md`。
- 力学/电学联合启动和交付步骤见 [MODULE_HANDOFF.md](./MODULE_HANDOFF.md) 及 `scripts/` 下的启动脚本。电学另需 Python 服务；根据需要配置 `modules/electricity/backend/.env.example`，不要把真实凭证提交到仓库。
- 当前开发仓库的 `/prototype` 与 `/science-modules` 都使用左侧导航工作台。交付包构建时会把包内 `/science-modules` 页面替换为独立模块组合页；两种入口用途不同。
- 当前化学工作台已接入左侧导航的化学板块；化学服务与宿主 Next 服务共用进程，无需单独启动后端。

## 化学模块提交前自查

- [ ] 学科代码和资源均位于对应 `modules/<subject>/`，或明确说明必须修改的宿主文件。
- [ ] 具有清晰的公开入口、模块说明和 `module.json`。
- [ ] 新增依赖、环境变量、服务端口及可选能力均有文档。
- [ ] API 命名空间使用 `/api/chemistry/...`，样式已限定作用范围。
- [ ] 不依赖其它学科的业务内部实现，不覆盖宿主认证/导航/配置。
- [ ] 给出安装、启动、验证和回滚说明。
