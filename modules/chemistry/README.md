# 化学模块：ChemCorrector

此目录是化学模块的主要开发边界。宿主通过 `workspace.ts` 挂接完整学习工作台；`index.ts` 保持当前旧预览注册契约，供主页卡片和历史预览继续使用。服务端代码只从 `server.ts` 导出，并由 `app/api/chemistry/route.ts` 调用。

## 当前结构

- `components/`：学习方案入口、ChemCorrector 观察与对照、动态练习，以及宿主薄适配层。
- `domain/`：反应模板、观察草稿、题目和评分规则、学习状态与请求校验。
- `server/`：文本模型 provider 和学习方案/出题/作答服务；严禁从浏览器组件导入。
- `styles/`：以 `.cc-*`、`.cl-*` 根类为范围的模块样式。
- `client.ts`：同源 `/api/chemistry` 请求和浏览器端数据结构。
- `module.json`：公开入口、API、资源、依赖和环境配置清单。
- `public/chemcorrector/`：观察所需的原始与参考图片。

## 运行与配置

模型调用是可选能力。服务端在需要模型的学习方案、动态练习或开放作答评价时读取根目录 `.env.local` 中的 `TEXTBOOK_*` 变量；变量名和默认值见根目录 `.env.example`。不要使用 `NEXT_PUBLIC_` 前缀，也不要把密钥写入模块文件、提交或交付包。没有模型配置时，已开放课程和精选练习仍可使用；依赖模型的操作应显示配置提示。

开发验证命令见根目录 `package.json` 中的 `test:chemistry`、`test:chemistry:http` 与 `build`。HTTP 检查使用精选练习和不支持的反应场景，不会调用付费模型。

## 教学和技术边界

- 目前只开放经核验的硫酸铜与氢氧化钠常温水溶液案例。意图模型不能扩展反应模板或改写标准化学事实。
- 页面素材是独立原始图与参考图，不是同一实验的逐帧修复结果；不应以它们推断精确时间顺序或反应速率。
- 图片/视频生成模型尚未接入。模型生成题目经过结构和来源校验，但仍需人工检查科学正确性。
- 学习进度主要存于当前浏览器；作答服务端答案缓存是进程内短期缓存，不适用于多实例的长期课堂数据存储。

## 模块边界约定

- 化学业务代码留在本目录；只把确实跨学科复用的基础设施放入 `modules/shared/`。
- API 保持在 `/api/chemistry/...` 命名空间；密钥和外部服务配置仅由服务端读取。
- 改动宿主接入时优先改 `workspace.ts`、`components/ChemistryModuleWorkspace.tsx` 或宿主导航适配，不要让化学领域逻辑进入 `ScienceStudio.tsx`。
- `features/science-studio/config.ts` 的 `INTEGRATED_CHEMISTRY` 是当前主页接入开关。设为 `false` 可还原原通用化学预览；新模块代码仍保留。
