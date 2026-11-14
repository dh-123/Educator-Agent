# 力学、电学、化学模块交付与合并

项目根目录、主要子目录职责以及化学模块协作约定见 [PROJECT_STRUCTURE.md](./PROJECT_STRUCTURE.md)。

## 本项目使用

- `pnpm dev:modules` 同时检查/启动电学服务和 Next 开发服务；已有服务不会被重复启动或被此脚本关闭。
- Windows 首次安装：`powershell -ExecutionPolicy Bypass -File scripts/setup-modules.ps1`，仅在项目内创建 Python 虚拟环境，不改全局 Python。
- 运行：`powershell -ExecutionPolicy Bypass -File scripts/start-modules.ps1`。只启动电学加 `-ElectricityOnly`。
- 主页的力学、电学和 ChemCorrector 化学工作台均已接入；`features/science-studio/config.ts` 中的集成开关可单独回滚每个学科。
- 独立交付入口 `/science-modules` 可在不改对方主页的情况下分别进入三个模块。
- 当前项目的 `/prototype` 和 `/science-modules` 均使用左侧导航栏工作台。打包脚本会将包内 `/science-modules` 页面替换为 integration/StandaloneModulesPage.tsx，因此接收方仍获得不依赖主页的独立入口。
- 检查：`pnpm test:chemistry`、`pnpm test:mechanics`；电学与交付检查见 `scripts/check-modules.ps1` 和 `scripts/check-module-handoff.mjs`。化学 HTTP 冒烟测试需先在 3013 端口启动本地 Next 服务，再执行 `pnpm test:chemistry:http`；它只使用精选题，不调用模型。
- 打包：`pnpm package:modules`，产物 `exports/science-modules.zip`。

## 同事拿到包后

1. 先备份或提交其项目，预览 ZIP 的 `integration/FILES.json`。压缩包是相似项目的源码覆盖包，不包含完整 Next 项目；不要直接覆盖其自行改过的同名模块文件。
2. 解压到同事项目根目录。此版本包含 `modules/chemistry`，若接收方已有化学代码，先以 `integration/FILES.json` 对照并合并变更；保留其 `package.json`、锁文件、`.env.local`、导航及认证策略。
3. 执行 `node scripts/install-module-dependencies.mjs`，仅补缺少的依赖声明，已有版本保留；已有 package.json 自动备份。相似宿主需 Next 16、React 19、TypeScript 与 `@/*` 根路径别名；若版本不同需先验证兼容。
4. 执行 `scripts/setup-modules.ps1` 安装 Node 与 Python 基础依赖，再运行 `scripts/start-modules.ps1`。
5. 打开 `http://localhost:3000/science-modules`。这个入口不用覆盖对方的 ScienceStudio，可分别验证三个模块，再决定是否接入对方导航。
6. 宿主可分别从 `modules/mechanics/workspace`、`modules/electricity/workspace`、`modules/chemistry/workspace` 接入工作台。对应解析/学习 API 已随包携带。宿主已有认证 helper 不覆盖，必须保留 `verifyAccessToken`、`ACCESS_COOKIE` 等接口；可在 integration/host-dependencies 中对照适配。

## 模块约定

- 目录名固定 `mechanics/electricity/chemistry`，不要使用拼写 `eletricity`。
- `modules/workspace-contracts.ts` 定义记录回调和版本化快照。化学通过 `workspace.ts` 暴露入口并使用通用记录回调；学习会话仍由化学模块单独保存。三个学科的实验快照协议尚未完全统一，模块间不应依赖彼此业务类型。
- `modules/shared` 只放跨学科基础设施。学科间不直接导入业务代码。模块组合放 `modules/integration`，宿主注册和导航只作薄适配。
- 各模块有 module.json，注明入口、后端、共享依赖、路由与可选能力。
- 后端 API 各自占用 `/api/<subject>/...`。电学浏览器请求始终同源，后端端口仅由宿主 ELECTRICITY_BACKEND_URL 配置，不向用户浏览器暴露 localhost 服务地址。
- CSS 限定模块容器；电学采用 iframe 隔离原页面，通过样式适配统一外层风格，保留全部原流程，暂不全面重写成 React。
- 电学保存的是题目 ID、参数与开关条件；恢复后重新计算，不恢复已提交答案、诊断/生成任务和研究会话进度。原研究数据功能继续由电学服务独立保存。
- 主页原电学观察笔记与学习目标仍可从新工具栏进入，笔记沿用 `science.notes.electricity`，不会丢失原有本机草稿。回滚可把宿主 features/science-studio/config.ts 的 INTEGRATED_ELECTRICITY 设为 false，原预览代码未删除。
- 原 circuit.js 的并发仿真更新补上最后一次参数提交，避免快速调参/恢复时界面数值滞后；Windows 脚本 MIME 与日志编码也统一处理。它们属于接入兼容修复，不改变题目流程和求解公式。
- 原框架的 mechanics 草稿 key 与 ScienceStudio 记录保持不变；独立交付页使用自己的本机记录，避免污染对方主页数据。
- ChemCorrector 业务组件和 API 位于 `modules/chemistry/`、`app/api/chemistry/`；原化学通用示意场景仍由 `modules/chemistry/index.ts` 注册，主页通过 `INTEGRATED_CHEMISTRY` 单独挂载完整工作台。关闭该开关可恢复原预览。

## 运行能力与依赖边界

- 基础电路仍支持原来的 V/R/SW 直流网络。`ELECTRICITY_SOLVER=auto` 优先原 PySpice，未安装/缺失原生库时使用新增改进节点分析求解器；`nodal` 显式选择便携求解，`spice` 强制要求 PySpice/ngspice。不会伪造仿真结果；不支持的元件/浮空或矛盾电路报错。
- 原 Flask routes、Jinja 页面、答题/规则诊断、程序化反事实动画、本地练习、学习实验、问卷、专家评价及原工具脚本均保留。
- 原图引用的 my paper/2.png、25.png、26.png 保留；其余论文、Notebook 缓存不随运行包，历史参与者答卷/日志不随包。IMPORT_MANIFEST.json 记录原始导入与排除文件。
- AI 是可选能力，代码保留，但运行仍需显式配置凭证或模型。基础安装不下载 PyTorch、扩散权重和 LaMa。扩散/LaMa 路径未作完整 GPU 验证，不宣称未配置时也可用。
- 电学 `.env` 与宿主 `.env.local` 分开，模板见模块目录；不会自动复制力学 DeepSeek 密钥，不自动打开 AI 开关。`llm_variant` 是原页面独立手动生成策略，可能产生调用，使用前配置确认。
- 化学文本模型使用 `TEXTBOOK_*` 服务端变量（模板见 `modules/chemistry/.env.example`）；该密钥与力学 DeepSeek 配置分开。化学模型未配置时，开放课题与精选练习仍可用。
- 可选安装 `setup-modules.ps1 -Spice` / `-ImageAI`；ngspice 原生库、模型权重和 LaMa 仓库需另配，LaMa 使用 ELECTRICITY_LAMA_PATH，不再运行时下载到写死的 /tmp。
- 服务健康端点 `/api/electricity/backend/health` 会实际测试一个 12 V/10 Ω 电路，报告当前求解器，绝不是固定返回成功。
- Dockerfile 可独立构建电学基础服务；默认只绑定本机端口启动，容器需映射 5102。生产环境使用 waitress，数据目录应挂载持久卷并沿用宿主访问控制，不应把后端直接暴露公网。
- 有 Docker 的同事可执行 `docker compose -f integration/compose.electricity.yml up --build -d` 代替本机 Python 服务；再正常启动 Next。此容器方案仅提供本地基础电学能力，仍保留 AI 扩展代码，不默认下载模型或启用付费服务。
- `requirements-lock.txt` 来自本次独立 Python 3.11 环境的实际安装，setup 默认优先使用该清单；可选原生/GPU 依赖未混入基础锁文件。
- `node scripts/check-module-handoff.mjs` 会把当前 ZIP 解压到 exports 下的干净测试目录，补齐宿主适配后验证所有 TypeScript 入口及独立后端，保留目录供核对，不删除宿主文件。

## 交付验收

- 先执行电学离线检查（四题、双状态、所有选项、规则后续练习、图片、研究/专家页面、解析路径），不请求 AI，写入临时目录。
- 再执行 TypeScript、力学测试与 Next 构建。
- 浏览器核对 iframe 题目库、调参/开关、答题、保存恢复、研究入口、ChemCorrector 学习流程、力学动画，以及代理图片/脚本无根路径冲突。
- 若宿主没有 Python，应先安装 Python 3.11；解压本身不能代替运行环境。大型模型/GPU 与个人密钥不打包。
