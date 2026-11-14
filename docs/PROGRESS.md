# 开发进度（PROGRESS）

> 每个阶段结束后更新。新对话开始时请先阅读本文件和 `docs/PROJECT_SPEC.md`。

## 当前状态

- 阶段 0：✅ 完成（环境检查）
- 阶段 1：✅ 完成（提交 `9a3690c`，标签 `stage-1`）
- 阶段 2：✅ 完成（提交 `076fb25`，标签 `stage-2`）
- 阶段 3：✅ 完成（提交 `21334bd`，标签 `stage-3`，标签已按用户同意从 `076fb25` 修正过来）
- 阶段 4：✅ 完成（提交 `f18ae60`，标签 `stage-4`）
- 阶段 5：✅ 完成（提交 `21e1faa`，标签 `stage-5`，用户已按测试清单验证通过）
- 阶段 6：✅ 完成（提交 `04ef967`，标签 `stage-6`，用户已验证通过：图形比例、自动裁剪不再带入旁边文字（含二次函数题）、手动修正功能）
- 阶段 7：✅ 完成（提交 `32e3e21`，标签 `stage-7`，提交由用户在终端执行；用户已验证通过：lint / build、纯文本 / Markdown 导出（题号重复已修正，决定 34）、富文本粘贴、ZIP、Tesseract、语言切换、手机端）
- 阶段 8：进行中（已推送到 GitHub 私有仓库；访问码代码已写好，等待用户本地 lint / build / 测试，然后在 Vercel 导入并部署）

## 环境

- macOS 26.6.2（Apple Silicon），fnm 1.39.0，Node v24.21.0（LTS Krypton），pnpm 12.8.1，git 2.55.0
- Next.js 16.3.8（create-next-app 生成），React 19.2.8，Tailwind CSS 4

## 关键设计决定

1. **Git 与 GitHub**：阶段 1–7 只用本地 Git（用户当时的决定），只在本地提交和打标签。阶段 8 用户决定关联 GitHub，通过 Vercel 导入仓库部署（不用 Vercel CLI）。
   - 远程 `origin` = `https://github.com/cs-arts/intelligent-tutor`，**私有仓库**（用户确认）。
   - 推送前确认 `.env.local` / `.env` 从未进入 Git 历史（`git log --all -- .env.local .env` 无输出）。
   - GitHub 建仓库时自动生成了一个 "Initial commit"（README + Node 模板 .gitignore），与本地历史无关，推送被拒。用 `git merge -s ours --allow-unrelated-histories origin/main` 合并（合并提交 `9052a26`，文件全部保留本地版本），没有强制推送。stage-1 到 stage-7 标签已推送。
   - 以后每个阶段：提交 → 打标签 → `git push` 和 `git push --tags`；推送到 `main` 后 Vercel 自动部署。`.clinerules` 同步修改。
2. **create-next-app 在临时子文件夹 `scaffold-tmp` 中生成后移到根目录**，避免覆盖已有文件。
   文件夹名不能以 `.` 开头（create-next-app 会把它当作 npm 包名）。
3. **多语言**：next-intl，网址不带语言前缀，语言保存在 cookie `NEXT_LOCALE` 中，默认英文，不按浏览器语言自动切换。
   - `i18n/config.ts`：语言列表、默认语言、cookie 名、`<html lang>` 映射（zh → `zh-CN`）
   - `i18n/request.ts`：每个请求从 cookie 读取语言
   - `i18n/actions.ts`：切换语言的 server action（只写 cookie），客户端随后 `router.refresh()`，客户端状态不丢失
   - `i18n/global.ts`：next-intl 类型声明，以 `messages/en.json` 为准，键写错时编译报错
   - `i18n/messages-check.ts`：编译期检查 en.json 与 zh.json 的键完全一致
4. **上传校验**：`lib/image/validate.ts` 用 zod 校验格式（JPG/PNG/WEBP/HEIC）和大小（≤10MB）。
   部分浏览器读取 HEIC 时 MIME 类型为空，因此按扩展名兜底。返回错误码，界面按语言显示提示。
5. **预览用 object URL**，替换图片或组件卸载时释放；预览使用原生 `<img>`（blob 地址不适用 next/image 优化）。
6. **AI 助手规则**：`.clinerules` 为唯一规则来源，`CLAUDE.md` 通过 `@.clinerules` 引用它（同时保留 create-next-app 生成的 `@AGENTS.md`）。
7. `.gitignore` 忽略 `.env*`，但用 `!.env.example` 保留模板；同时忽略 `.claude/settings.local.json`。
8. `pnpm-workspace.yaml` 的 `allowBuilds` 把 `sharp`、`unrs-resolver`、`@parcel/watcher`、`@swc/core` 的安装脚本都设为不运行：它们都自带预编译的二进制包，安装脚本只在缺少预编译包时才需要。
   pnpm 12 遇到没有在这里写明的安装脚本时，`pnpm add` 会报 `ERR_PNPM_IGNORED_BUILDS`，以后新增类似的依赖时要在这里补上。
9. **shadcn/ui**：使用 4.x 的 `base-nova` 风格（底层是 `@base-ui/react`，不是 Radix），neutral 配色。
   - class 合并用 shadcn 官方的新包 `cn`（`import { cn } from "cn"`），替代 `clsx` 和 `tailwind-merge`，所以项目里没有 `lib/utils.ts`。
   - `shadcn init` 在安装依赖时因为上面的 `ERR_PNPM_IGNORED_BUILDS` 中断，`app/globals.css` 的主题变量是手动补写的（标准 neutral 主题，并引入了 `tw-animate-css` 和 `shadcn/tailwind.css`）。
   - 中文字体回退写在 `globals.css` 的 `--font-sans`：Geist → PingFang SC → Hiragino Sans GB → Microsoft YaHei → Noto Sans SC → 系统字体。
   - 暗色主题变量挂在 `.dark` 类上，目前没有切换入口，页面固定为浅色。
10. **网页摄像头（阶段 2，`components/CameraCapture.tsx`）**：
    - `getUserMedia` 的 `facingMode` 和分辨率都用 `ideal`（后置优先，4096×2160），设备达不到时浏览器自动降级，不会报错。
    - 拍照用 canvas 按 `videoWidth × videoHeight` 截取，JPEG 质量 0.92，生成 `File` 后交给 `ImageUploader` 的 `acceptFile`，和上传的图片走同一套校验与预览。
    - 预览镜像规则：轨道的 `facingMode` 不是 `environment` 时镜像（前置摄像头、电脑摄像头）。保存的照片永远不镜像。
    - 释放摄像头：拍完、取消、卸载、`visibilitychange` 变为 hidden 时停止所有轨道；回到页面后自动重新打开。异步打开期间用 `cancelled` 标记丢弃过期的流，避免 React 严格模式重复执行 effect 或快速切换时摄像头没关。
    - 错误分 5 类：`NOT_ALLOWED`、`NOT_FOUND`、`INSECURE`、`IN_USE`、`UNKNOWN`，界面文字在 `Camera.errors`。出错时提供"重试"（`INSECURE` 除外）和"改用系统相机"。
    - "切换摄像头"按钮只在 `enumerateDevices` 找到 2 个以上摄像头时显示。
    - 上传区的按钮：选择图片 / 网页拍照 / 系统相机（原来的"拍照"改名，`Uploader.takePhoto` 键改为 `systemCamera`）。
11. **手机本地测试（阶段 2）**：README 写了两种方案，推荐日常用 B。
    - 方案 A：`pnpm dev:https -H <电脑IP>`（`next dev --experimental-https`）。Next 用 mkcert 生成的证书只包含 `localhost`、`127.0.0.1`、`::1` 和 `-H` 传入的主机名，所以要带 `-H <IP>`；手机要么跳过证书警告，要么安装 mkcert 的 `rootCA.pem`。证书在 `certificates/`，已加入 `.gitignore` 和 `.clineignore`。
    - 方案 B：`cloudflared tunnel --url http://localhost:3000`。
    - `next.config.ts`：`allowedDevOrigins` 放行 `192.168.*.*`、`10.*.*.*`、`172.*.*.*`、`*.local`、`*.trycloudflare.com`（Next 的通配符 `*` 只匹配一段）。`experimental.serverActions.allowedOrigins` 只在开发环境放行 `*.trycloudflare.com`，因为这个校验在生产环境也生效，不应放开。
    - Next 16 的 `next dev` 默认监听 `0.0.0.0`，不需要额外加 `-H 0.0.0.0` 就能从局域网访问。
12. **组件结构（阶段 3）**：新增 `components/Workspace.tsx`（规格的文件列表里没有，用户已同意），管理整个流程的状态：`pick → loading → crop → done`。
    - `app/page.tsx` 只渲染 `<Workspace />`。所有图片状态都在这个客户端组件里，切换语言（`router.refresh()`）不会丢失。
    - `ImageUploader` 只负责拿到并校验文件，然后通过 `onFile` 交给 `Workspace`，不再自己预览。删掉了 `Uploader` 里不再使用的键：`previewAlt`、`fileInfo`、`replace`、`replaceLabel`、`heicPreviewUnavailable`。
    - 异步任务用 `jobRef` 编号：用户换图后，旧任务的结果直接丢弃。
    - 阶段 4 的识别、阶段 6 的图形修改都接在 `Workspace` 的 `done` 步骤上。
13. **图片处理（阶段 3，`lib/image/compress.ts`）**：
    - **解码与 EXIF：** 用 `<img>` + `decode()` 解码。现代浏览器的 `<img>` 和 `drawImage` 都会自动按 EXIF 方向摆正，`naturalWidth/Height` 也是摆正后的尺寸。没有用 `createImageBitmap`，因为各浏览器对它的 `imageOrientation` 支持不一致。
    - **HEIC：** 先让浏览器自己解码（Safari 可以），失败后再用 heic2any（用户选择方案 A）。heic2any 用动态 `import()` 加载，因为它体积大，而且加载时就会访问 `window`。转换失败时提示用户把 iPhone 的拍照格式改为"兼容性最佳"，或改用截图。
    - **坐标约定：** 先按 EXIF 摆正，再顺时针旋转 0/90/180/270°。裁剪框是相对于旋转后图片的百分比。用户旋转时，选框用 `rotateRect` 跟着一起转，框住的内容不变。
    - **一次绘制完成旋转、裁剪和缩放：** `drawRotatedCrop` 在一次 `drawImage` 里用 canvas 坐标变换完成。canvas 只按输出尺寸创建，从不创建整张原图大小的 canvas。
    - **高清版：** JPEG，质量 0.95（用户选择方案 A，没有用 PNG）。不缩放；只有裁剪区域超过 1600 万像素（iOS Safari 单个 canvas 上限约 1677 万）或单边超过 16384px 时才等比缩小，这时 `hdDownscaled` 为 true，界面上会提示。
    - **压缩版：** 从高清版的 canvas 等比缩小到长边 ≤ 2000px，JPEG 质量 0.85。仍超过 1.5MB 时，再交给 browser-image-compression 继续压缩。这个库会降低质量或分辨率，但宽高比不变。两个版本的裁剪范围和方向完全一致，0–1000 归一化坐标在两张图上都能对上。
    - browser-image-compression 设置了 `useWebWorker: false`：它的 worker 默认要从 jsdelivr CDN 下载脚本，会多一次外部请求，也和"图片只在浏览器处理"的隐私说明不一致。
    - 错误码：`HEIC_CONVERT_FAILED`、`DECODE_FAILED`、`PROCESS_FAILED`，界面文字在 `Processing.errors`。
14. **裁剪界面（阶段 3，`components/ImageCropper.tsx`）**：react-image-crop 11，自由比例选框，默认选中整张图，开启 `keepSelection`。
    - 旋转时只重新生成一张缩小的预览图（长边 ≤ 1600px），点"确认"时才按原图分辨率生成两个版本。
    - 选框把手的 aria-label 改用 `Cropper.aria.*` 里的中英文。
    - react-image-crop 的 CSS 在这个组件里直接 import（App Router 允许在任意组件中引入第三方全局 CSS）。
    - "重新裁剪"会恢复上一次的旋转角度和选框。
15. **OCR 类型与校验（阶段 4，`lib/ocr/types.ts`）**：前后端共用，只依赖 zod。
    - 结构性错误（缺 `questions`、`stem` 不是字符串）让校验失败并触发重试；小问题就地修正：不合法的 bbox 改为 `null`（小数先四舍五入），未知题型改为 `unknown`，可选字段为 `null` 视为没有，数字题号转成字符串。
    - 成功时 `rawText` 由题号、题干和选项拼成纯文本；两次都无法解析时，`questions` 为空数组，`rawText` 是模型原文。
    - 错误码在规格列出的基础上新增：`BAD_REQUEST`（请求格式不对）、`OCR_BUSY`（DeepSeek 429/503）、`OCR_BALANCE`（DeepSeek 402 余额不足）、`CONFIG_INVALID`（DeepSeek 401/403/404，Key 或模型名不对）。浏览器端另有 `NETWORK`。
16. **DeepSeek Provider（阶段 4，`lib/ocr/providers/deepseek.ts`，提示词在 `lib/ocr/prompt.ts`）**：
    - openai 7.x，`baseURL` 为 `https://api.deepseek.com`，关闭 openai 包自带的重试（`maxRetries: 0`），由我们自己的循环控制。
    - 时间：单次最多 25 秒，总共 55 秒；第二次请求的超时取"25 秒"和"剩余时间"中较小的一个，剩余不到 10 秒就不再重试。
    - 重试条件：空内容、json 无法解析或 zod 校验失败、超时、连接错误、429/5xx。401/402/403/404/400 不重试。
    - 模型偶尔用 \`\`\`json 代码块包住输出，解析前先去掉。
    - 提示词用英文写（规则更稳定），示例包含一道带图形的中文解答题和一道选项为图形的英文选择题，并强调不解答、不翻译、忽略手写。
    - **关闭思考模式的参数尚未核实**：放在 `DISABLE_THINKING_PARAMS` 常量里，目前为空对象（不发送额外参数）。
17. **`/api/ocr`（阶段 4，`app/api/ocr/route.ts`）**：`runtime = "nodejs"`、`maxDuration = 60`。
    - 处理顺序：限流 → 检查配置（缺 Key 直接返回 `CONFIG_MISSING`，不读请求体）→ Content-Length 预检 → zod 校验图片（JPEG/PNG/WEBP，≤ 4MB）→ 识别。
    - 图片上限 4MB：压缩版目标 < 1.5MB，留出余量，同时低于 Vercel 4.5MB 的请求体上限。
    - 错误统一返回 `{ error: { code, message } }` 和 `Cache-Control: no-store`；被限流时带 `Retry-After`。
18. **限流（`lib/rate-limit.ts`）**：规格放在阶段 7，因为接口规格 3.1 要求，提前在阶段 4 实现（用户已同意）。
    - 固定窗口，每个 IP 每分钟 10 次，内存 `Map`，超过 5000 条记录时清理过期记录。
    - IP 取 `x-forwarded-for` 的第一个地址，其次 `x-real-ip`，本地开发统一为 `local`。
    - 多实例部署（Vercel）时每个实例各自计数，需要换成 Redis 等共享存储（注释里已说明）。
19. **前端识别（阶段 4）**：`lib/ocr/client/request.ts` 负责发送请求、解析错误码，带 75 秒兜底超时；没有用 `AbortSignal.any`，兼容较旧的 iOS Safari。
    - `Workspace` 的 `done` 步骤新增"开始识别 / 重新识别"按钮，识别状态为 `idle → loading → success | error`。换图、重新裁剪、卸载时取消正在进行的请求，旧请求的结果直接丢弃。
    - 临时结果视图 `OcrStatusView`（写在 `Workspace.tsx` 里）：骨架屏、题数和图形数、用时、可展开的原始 JSON。阶段 5 用正式的 `OcrResultView` 替换。
    - 错误的 `message` 只打印在浏览器控制台，界面按错误码显示 `Ocr.errors` 中的中英文提示。
20. **公式渲染（阶段 5，`components/MathMarkdown.tsx`）**：react-markdown 10 + remark-math 6 + rehype-katex 7 + katex 0.16（这四个早已在 `package.json` 中），另加 `remark-breaks`（用户同意，规格技术栈之外），让题干里的单个换行保留为换行。
    - **katex 必须与 rehype-katex 用的版本一致（目前都是 0.16.x），不要升到 0.17 及以上。** 项目原先直接依赖 katex 0.19，而 rehype-katex 7 自带的是 katex 0.16.47：生成的 HTML 用旧类名（`.base`、`.strut`、`.vbox`），0.19 的 CSS 已改名为 `.katex-base`、`.katex-strut` 等，样式对不上，分数线会穿过分母。改为直接依赖 `katex@^0.16.47` 后，pnpm 只装一份，CSS 与渲染结果一致。以后 rehype-katex 升级到依赖新版 katex 时，两者一起升。
    - 先用 `lib/ocr/placeholders.ts` 的 `splitStem` 按 `{{figure:id}}` 拆成文字段和图形段：文字段交给 react-markdown，图形段交给 `renderFigure` 渲染为 React 组件。不拼接 HTML，不启用 rehype-raw。占位符匹配允许多余空格（`{{ figure : f1 }}`）。
    - KaTeX：rehype-katex 固定 `throwOnError: false`，写错的公式用红字显示源码；`strict: false`，公式里的中文不在控制台报警告。独立公式太宽时横向滚动。KaTeX CSS 在这个组件里引入。
    - 不渲染 Markdown 图片（`disallowedElements: ["img"]`），避免编辑时输入的 `![](外部网址)` 让浏览器请求外部图片；链接在新标签页打开，带 `noopener noreferrer`。
    - 项目没有 typography 插件，常用 Markdown 元素逐个配了 Tailwind 样式；题目里的标题按加粗段落显示。
21. **题目卡片（阶段 5，`components/QuestionCard.tsx`）**：题号、题型标签（`Result.types`）、题干、选项。
    - 题干和选项里都没有出现占位符的图形，补显示在题干末尾，不会丢失。
    - 只要有一个选项是图形，选项用网格排列：卡片窄时 2×2，卡片宽度 ≥ 36rem 时 1×4（用 Tailwind 4 的容器查询 `@container` / `@xl:`，按卡片宽度而不是屏幕宽度判断）。
    - 编辑模式：题干、各选项文字都是 Markdown 源码的 textarea；卡片宽度 ≥ 32rem 时预览在右侧，否则在下方。编辑框在手机上字号 16px，避免 iOS 聚焦时自动放大。"恢复识别结果"把这道题换回识别返回的原对象。
22. **图形占位框（阶段 5，`components/FigureImage.tsx`，用户选择方案 A）**：阶段 5 只显示"图 f1" + 模型的简短说明。阶段 6 已换成真实裁剪图（见决定 26），`Result.figurePending` 键已删除。bbox 为 `null` 时显示规格规定的"未能自动定位此图，点击手动框选"；id 在 figures 中找不到时显示"找不到图形"。
23. **结果状态与布局（阶段 5，`components/OcrResultView.tsx` + `Workspace.tsx`）**：
    - `OcrState` 移到 `OcrResultView.tsx`。success 时同时保存原始 `result` 和可编辑的 `questions`：没改过的题目与 `result.questions` 是同一个对象，`hasEdits` 按引用比较判断是否改过。`runId` 作为卡片 key，重新识别后编辑状态全部重置。
    - 改过题目后点"重新识别"，先用 `window.confirm` 弹出确认（文字在 `Result.confirmRerun`）。阶段 6 起，"重新裁剪"和"换一张图"在有修改时也确认（`Result.confirmDiscard`，用户确认的方案）。
    - `app/page.tsx` 主体从 `max-w-3xl` 加宽到 `max-w-7xl`。选图、读取、裁剪和"还没识别"时仍是居中的 `max-w-3xl` 单栏；开始识别后变成两栏：桌面端（≥ lg）左 2/5 原图和按钮（sticky），右 3/5 识别结果；手机端上下排列。
    - 解析失败（`questions` 为空）时显示 `rawText`（模型原文）。"查看原始 JSON"折叠区阶段 6 起只在 `pnpm dev`（`NODE_ENV === "development"`）下显示（用户确认的方案）。删除了 `Ocr.temporaryNote`。
24. **测试题纸（阶段 5，`test-data/`）**：5 张本地 HTML 题纸（公式选择题、多题混合、几何与函数图形、选项为图形、英文题），KaTeX 0.16.47 复制在 `test-data/vendor/katex/`（不依赖 `node_modules`，`file://` 或任意静态服务器都能打开；该目录在 `eslint.config.mjs` 中被忽略），加载失败时页面顶部显示红色提示条；截图后粘贴到应用里做真实识别。`test-data/README.md` 有参考答案和编辑模式测试表。后续阶段继续使用（阶段 6 主要用 03、04 检查图形裁剪）。

25. **图形裁剪（阶段 6，`lib/image/cropFigure.ts`）**：浏览器端 canvas，从高清版按 1:1 裁剪（不缩放），输出 PNG。用户确认的方案：
    - 模型给出的框：四周各加整张图片宽 / 高的 3%（不是按图形自身大小），但这只是"最多能扩到哪里"的上限。用户测试后改过两次：最初整块 3% 都保留、只去纯白边，会把旁边的题目文字裁进来；第二版"跨过 ≤ 长边 1% 的空白就继续扩展"，字与字的间隔比这小，只要吸进一个字就会把整行文字吸进来（二次函数图像那题）。现在的做法（连通块 + 文字行识别）：
      1. 在模型的框四周各扩 8% 的分析范围内（只用来判断，裁剪不超过 3%）估计背景亮度（80 百分位），比背景暗 max(40, 背景 × 25%) 以上的像素算墨迹，再分成 8 连通块（像素数少于 max(4, (长边 × 0.1%)²) 的当噪点）。手机照片的灰白纸张也适用。
      2. 图形主体：最长边 ≥ 图片长边 4%、外接矩形至少 30% 在模型框内的块（坐标轴、曲线、几何线条）。
      3. 其余小块按"同一行（竖直重叠 ≥ 30%）、水平间隔 ≤ 较高者高度 × 0.8"连成串，串的宽度 > 高度 × 2.5 就是一行文字。
      4. 中心在模型框内的小块保留，除非它所在的文字行有超过 20% 的宽度在框外（模型的框切到了旁边的文字）。
      5. 离图形 ≤ 长边 1.5%（至少 8px）、且不属于文字行的小块是标注（A、B、O、x、y），反复加入。
      6. 留长边 0.5%（至少 4px）的空白，限制在 3% 边距内。框内完全没有墨迹时退回模型原来的框。
      参数都在 `cropFigure.ts` 顶部的常量里。
    - 手动框选的框（`Figure.manual === true`）：不加边距、不去白边，用户框多大就裁多大。`manual` 字段只在前端使用，zod 会去掉模型输出中的未知字段，模型无法设置它。
26. **裁剪缓存（阶段 6，`components/FigureCropProvider.tsx`）**：Workspace 的 done 步骤外面包一层 `FigureCropProvider`，以压缩版地址作 key，换图时重新挂载。
    - 高清版只解码一次；缓存键是"是否手动 + 框坐标"，同一个框只裁剪一次（查看模式和编辑预览共用）。
    - 组件通过 `useCroppedFigure`（`useSyncExternalStore`）读取状态，effect 里按使用计数 acquire / release；计数为 0 后 30 秒才 `revokeObjectURL`，切换"编辑 / 完成"或 React 严格模式重复执行 effect 时不必重新裁剪。卸载时释放所有 object URL（包括高清版的）。
    - `FigureImage`：显示大小与原图比例一致（用户测试后要求，原先按像素宽度显示，图形普遍过大）——图形占原图宽度的比例 = 图形占题目卡片宽度的比例（`pageWidthRatio × 100cqw`，题目卡片和编辑预览区都是 `@container`，选项格子里的图也按整张卡片算）；至少 5rem，不超过所在容器宽度，高度最多 28rem（按宽高比换算成宽度上限，不变形）。点击用弹窗放大；"调整、删除、下载 PNG"三个按钮，选项网格里的窄格子只显示图标（文字在 aria-label 和 title）。下载用 `<a download>` 直接下载缓存里的 PNG，文件名 `Figures.fileName`：`Q3_Figure1.png` / `第3题_图1.png`，图号是图形在本题 figures 中的顺序，题号去掉文件名不允许的字符和末尾的点，没有题号时用序号。
27. **图形手动修正（阶段 6）**：
    - `lib/ocr/figures.ts`：`setFigureBbox`、`deleteFigure`、`addFigure`、`nextFigureId`。都返回新的 Question 对象，所以图形修改也算"已修改"，"恢复识别结果"会连图形一起恢复，重新识别、重新裁剪、换图前会确认（用户确认的方案）。
    - 删除不确认（可以用"恢复识别结果"找回），同时删掉题干和选项里的占位符以及选项的 `figureId`（`placeholders.ts` 新增 `removePlaceholders`）。
    - 新图形 id 避开整个结果里所有已用的 id（`f` + 最大编号 + 1）。模型给出重复 id 的情况不需要单独处理：每道题只在自己的 figures 里查找。
    - `components/FigureEditor.tsx`：调整 / 添加共用一个弹窗（在 Workspace 中，只有一个实例），在高清原图上用 react-image-crop 画自由比例矩形，handle 的 aria-label 复用 `Cropper.aria.*`。调整时初始选区是现在实际裁剪的范围（自动收紧后）；bbox 为 null 时从空白开始画。添加时用原生 `<select>` 选择所属题目和放置位置（题干末尾 / 选项 X 的图形；选项原来指向的图形不会丢，会显示在题干末尾）。弹窗内容在关闭动画结束后（`onOpenChangeComplete`）才清空。
    - `components/BoxOverlay.tsx`：原图外面套一个与图片同样大小的 relative 容器，按百分比叠加半透明彩色框（每道题一种颜色，6 色循环），左上角标"第3题 · f1"。框是 bbox 本身（不含裁剪边距），按编辑后的状态显示；对读屏隐藏。"显示识别框"按钮用 `aria-pressed`，只在有带坐标的图形时显示；"添加遗漏的图形"在识别成功且有题目时显示。
28. **弹窗组件（阶段 6，`components/ui/dialog.tsx`）**：`pnpm dlx shadcn add dialog` 在会话中被拦下，按 shadcn base-nova 的写法手写（底层 `@base-ui/react/dialog` 1.8）。和官方版本的区别：右上角关闭按钮的读屏文字由 `closeLabel` 传入（界面文字不能硬编码），不传就不显示；去掉了 footer 的内置关闭按钮。以后如果用 shadcn 重新生成，需要把这两点改回来。

29. **复制与导出（阶段 7，`lib/export/`、`components/ExportBar.tsx`）**：`ExportBar` 是规格文件列表之外新增的组件（用户已同意），放在识别结果的统计行下方。
    - 导出的都是编辑后的 `questions`；没有题目时（解析失败、备选引擎）导出 `rawText`。
    - 纯文本 / 富文本用 `unified` + `remark-parse` + `remark-math` 解析 Markdown（用户选择方案 A，`unified`、`remark-parse` 改为直接依赖），与页面显示的公式识别规则一致，公式里的 `*`、`_` 不会被误删。语法树用 `lib/export/text.ts` 里的结构化小类型 `MdNode`，没有安装 `@types/mdast`。
    - 纯文本：去掉 Markdown 标记，公式保留 `$...$` / `$$...$$`，列表写成 `•` / `1.`，表格单元格用制表符分隔。Markdown：源码原样，题号加粗，选项写成列表。两者的图形位置都写成 `Export.figureMark`（`[Figure]` / `[图]`）；没有放置位置的图形补在题干末尾（`figures.ts` 新增 `unplacedFigures`，`QuestionCard` 也改用它）。
    - 富文本（`lib/export/html.ts`）：自己把语法树转成只含基本标签的 HTML，所有文字转义，题目里的 HTML 标签按文字输出，链接只保留 http(s)。公式是 LaTeX 源码（用户确认）。图片 base64 内嵌，宽度 = 图形占原图宽度的比例 × 605px（Word 正文宽约 16 cm），至少 80px、高度最多 448px，与网页显示规则一致（用户确认）；选项是图形时用无边框表格每行 2 格，每格最宽 290px。开头带 `<meta charset="utf-8">`。
    - 剪贴板（`lib/export/clipboard.ts`）：富文本用 `ClipboardItem`，HTML 以 Promise 传入并在点击事件里同步调用 `clipboard.write`（Safari 的要求），同时附带 text/plain。不支持（非安全环境或旧浏览器）时提示改用下载。纯文本在非安全环境（`http://电脑IP`）下退回 `execCommand("copy")`。
    - 图形 PNG 来自 `FigureCropProvider` 的缓存：ready 状态新增 `blob`，新增 `load()` / `useFigureLoader()`，等待裁剪完成后返回结果（导出期间占用一次计数）；逐个裁剪，避免手机内存不够。
    - 下载全部图片（`lib/export/zip.ts`）：jszip 动态 import，`STORE` 不压缩（PNG 已压缩），文件名与单张下载共用 `figureFileNameParams`（`figures.ts`），重名自动加 `_2`；ZIP 名 `Export.zipName`。只有存在带坐标的图形时才显示这个按钮。
    - 结果用 `role="status"` 显示"已复制 / 已开始下载"或错误，4 秒后消失。
30. **Tesseract 备选（阶段 7，`lib/ocr/client/tesseract.ts`）**：`createWorker(["chi_sim", "eng"], 1)`，动态 import；程序文件和语言包用 tesseract.js 默认 CDN（用户选择方案 A）。识别压缩版，结果只有 `rawText`（`provider: "tesseract"`），去掉汉字之间多出的空格。识别完或出错立即 `terminate()`；换图、重新裁剪、卸载时通过同一个 AbortController 取消。进度分"下载引擎和语言包 / 识别"两段，只在百分比变化时更新界面。错误码 `LOAD_FAILED`、`FAILED`（`Fallback.errors`）。
    - 类型只用 `typeof import("tesseract.js")["default"]` 推出，运行时用 `default` 导出（CommonJS 包被打包工具动态 import 时一定有 `default`）。
31. **识别引擎的选择（阶段 7，`Workspace.tsx`、`OcrResultView.tsx`）**：左栏"识别引擎"原生 `<select>`（DeepSeek（在线）/ Tesseract（本机，准确率较低）），只保存在页面状态，刷新后恢复 DeepSeek，切换语言不受影响（用户确认）。`OcrState` 的 loading 和 error 带上 `engine`。DeepSeek 的任何错误下都显示"改用备选识别"（用户确认），只用备选引擎识别这一次，不改动选择框。备选结果只读显示原文 + 提示"准确率较低，不支持公式和图形" + 导出按钮（用户确认）。
32. **错误页面（阶段 7，`app/error.tsx`、`app/global-error.tsx`）**：Next 16.3 的 error 组件收到的是 `retry`（会重新获取数据），不是旧的 `reset`。`error.tsx` 在根布局里面，直接用 next-intl；`global-error.tsx` 替换根布局，自己输出 `<html>` / `<body>`、引入 `globals.css`，从 cookie 读语言（`useSyncExternalStore`，服务端快照为英文），直接导入两个语言文件给 `NextIntlClientProvider`。两者都有"重试"和"重新加载页面"，界面文字在 `ErrorPage`。
33. **其他错误处理（阶段 7 检查）**：拒绝摄像头（`Camera.errors`）、文件太大（`Uploader.errors`、`Ocr.errors.FILE_TOO_LARGE`）、网络失败（`Ocr.errors.NETWORK`、`Fallback.errors.LOAD_FAILED`）都有中英文提示；限流在阶段 4 已实现（决定 18），没有改动。
34. **题号重复（阶段 7 测试发现）**：模型把题号同时写进 `number` 和 `stem`（"7" + "7.如图，…"），导出成 "7 7.如图" / "**7** 7.如图"，页面上题号标题下的题干也重复。修正分两处：提示词写明 stem 不含题号；`lib/ocr/types.ts` 的 `stripLeadingNumber` 在 zod 校验时去掉题干开头的题号（只有后面跟着 `.` `．` `、` `:` `：` 或空白才去掉，不误删 "7.5" "7x"）。页面、三种导出和 rawText 都因此一致。用户重新识别后确认纯文本和 Markdown 题号只出现一次（"7 如图，…" / "**7** 如图，…"）。
35. **跨平台、不依赖编辑器（阶段 7，用户询问分享给别人时是否必须用 VS Code / macOS）**：项目是普通的 Next.js 项目，只需要 Node.js 24 和 pnpm，可以在 macOS、Windows、Linux 上用任何编辑器运行；没有 `.vscode` 文件夹，`CLAUDE.md`、`AGENTS.md`、`.clinerules`、`.clineignore` 只是给 AI 工具看的说明，不影响运行。README 的"本地运行"写明了这一点，并在 macOS 专用的命令旁补了 Windows（和 Linux）的写法：复制 `.env.local`、查局域网 IP、mkcert 根证书位置、首次运行时的防火墙提示、安装 cloudflared。别人克隆项目后要自己创建 `.env.local`、填自己的 DeepSeek Key（`.env*` 已被 `.gitignore` 忽略，只有 `.env.example` 会提交）。
36. **访问码（阶段 8，规格第 10 节）**：访问码页面放在 `/access`（用户确认）。
    - `lib/auth/config.ts`：路径、cookie 名 `IT_ACCESS`、有效期 30 天，不含加密代码，客户端组件也能导入。`lib/auth/access.ts`：校验逻辑，用 Node 自带的 `node:crypto`，只在服务端使用，没有新增依赖。
    - 凭证格式 `到期时间.签名`：签名 = HMAC-SHA256（密钥 `ACCESS_CODE`，内容 `intelligent-tutor/access-token/v1:到期时间`），base64url。到期时间写进签名，服务端也检查，cookie 被复制出来也只能用到期满为止；改掉 `ACCESS_CODE` 后所有旧凭证失效。
    - 比较访问码：两边先用固定密钥算 HMAC 变成 32 字节，再 `timingSafeEqual`，时间与输入的长度、内容都无关；输入的前后空白忽略。签名比较同样用 `timingSafeEqual`。
    - `proxy.ts`（Next 16 把 middleware 改名为 proxy，默认 Node.js runtime）：没有设置 `ACCESS_CODE` 时什么都不拦；`/access` 放行；凭证无效时 `/api/*` 返回 401 `UNAUTHORIZED`（统一错误格式），其他页面跳转到 `/access`。matcher 跳过 `_next/static`、`_next/image`、`favicon.ico` 和常见的静态文件扩展名。
    - `/api/ocr` 自己再校验一次（放在限流之前），按 Next 文档的建议不只依赖 proxy。
    - `app/access/page.tsx` + `components/AccessForm.tsx`（`useActionState`）+ `app/access/actions.ts`（server action）：校验通过后写 httpOnly cookie（`sameSite: lax`、`path: /`、30 天，生产环境带 `secure`），然后 `redirect("/")`。没有启用访问控制或已经验证过时，打开 `/access` 直接回首页。错误码 `EMPTY` / `INVALID` / `RATE_LIMITED`（`Access.errors`）。输入框没有用 `required`，避免浏览器按系统语言弹出提示。
    - 防暴力猜测：server action 每个 IP 每分钟最多尝试 5 次（与识别的限流一样是内存实现，见决定 18）。
    - 识别时收到 `UNAUTHORIZED`：错误提示下方显示"输入访问码"按钮（`next/link` 到 `/access`），仍然提供备选引擎（它在浏览器里运行，不经过本站接口）。
37. **DeepSeek 思考模式不做处理（阶段 8，用户决定）**：文档在会话中无法访问，参数名无法核实，用户决定放弃这项修改。`lib/ocr/providers/deepseek.ts` 的 `DISABLE_THINKING_PARAMS` 保持为空对象，DeepSeek 按它自己的默认方式运行；本地测试的识别用时可以接受。

## 待核实（阶段 4）

DeepSeek 官方文档（api-docs.deepseek.com）在这次会话中无法访问（WebFetch、WebSearch、curl 都没有授权）。
- 已由实测确认：用户按测试清单验证通过，识别能正常返回结果，说明 `.env.local` 中配置的 `DEEPSEEK_MODEL` 可用，并且接受图片输入。
- 仍未核实：是否默认开启思考模式，以及关闭它的请求参数（`DISABLE_THINKING_PARAMS` 目前为空，不发送任何额外参数）。阶段 8 用户决定不再处理（决定 37）；以后如果识别用时明显偏长，再查文档补上。

## 已知问题

- Claude Code 会话中，`pnpm` 命令和部分 `git` 命令（如 `git tag -f`）有时会被拦下，这时需要用户在终端手动运行。
- heic2any 多年没有更新，少数新款 iPhone 的 HEIC 照片在 Safari 以外的浏览器里可能转换失败。这时会显示提示，告诉用户改用"兼容性最佳"格式或截图。Safari 用的是浏览器自己的解码器，不受影响。
- 4800 万像素的照片在内存较小的旧 iPhone 上，浏览器解码原图本身就可能失败（`DECODE_FAILED`）或页面被系统重新加载。这属于浏览器的限制；iPhone 默认拍摄的 1200 / 2400 万像素照片没有这个问题。
- 原图超过 10MB 会被上传校验拒绝。部分 4800 万像素的 HEIC 或 JPEG 会超过这个限制，这是规格规定的上限。
- "切换摄像头"是在 `facingMode` 的 `environment` / `user` 之间切换。电脑接了两个以上不区分朝向的摄像头时，切换可能仍停留在同一个摄像头。手机不受影响，暂不处理。
- 网页拍照的画质受浏览器限制（不能用相机应用的 HDR、自动对焦优化等），界面上提示画质不好时改用系统相机。

- 限流是内存实现，部署到 Vercel 后各实例分别计数（见设计决定 18）。
- 本地开发时所有请求的 IP 都是 `local`，手机和电脑共用同一个限流计数。
- 模型给出重复的图形 id 不影响显示（见决定 27）。但如果同一道题里有两个图形 id 相同，调整或删除会同时作用于这两个，目前不处理。

- remark-math 默认把单个 `$` 当作行内公式的分隔符，英文题里的金额（如 "$5 and $10"）可能被误当成公式。提示词要求公式用 `$...$`，暂不处理；如果实测经常出现，再考虑让模型把金额写成 `\$`。
- 题干按占位符拆段后分别渲染，占位符前后的文字各自成段。所以图形永远单独占一行，不能嵌在一句话中间，这符合题目排版的习惯。
- 编辑框的 `field-sizing-content`（随内容自动增高）在不支持的浏览器里退化为固定行数，可以手动拖动调整高度。
- 阶段 5、6 的 lint / build 在 Claude Code 会话中被拦下，由用户在终端运行。
- 自动收紧图形范围（决定 25）的局限：结果是矩形，落在图形主体外接矩形里面的文字无法去掉；模型的框完整框住的一行文字会保留；很短的文字（如题号"3."）离图形很近时会被当成标注；紧贴文字行的标注会被当成文字而切掉；文字笔画和图形线条相连时（照片模糊、阴影）会被当成图形的一部分。这些情况用"调整"手动修正。
- 下载 PNG 在 iOS Safari 上会先弹出"下载"确认，文件保存在"文件"App 的"下载"文件夹，不会直接进相册。
- 识别框叠加在压缩版预览上，手动框选在高清版上进行；两者范围和方向完全一致（决定 13），所以坐标通用。

- 复制为富文本需要安全环境（HTTPS / localhost）和支持 `ClipboardItem` 的浏览器；用 `http://电脑IP` 在手机上测试时只能复制纯文本 / Markdown。
- 富文本里的公式是 LaTeX 源码，Word 里不会显示成公式（规格的验收标准就是"公式源码"）。
- 备选引擎第一次使用要从 jsdelivr 下载几 MB（中国大陆有时较慢），离线时无法首次使用；准确率较低，竖排、手写和公式基本识别不了。
- 阶段 7 的依赖安装、lint、build、提交在 Claude Code 会话中被拦下，由用户在终端运行（TS2339 类型错误已修正，用户确认 lint / build 通过）。

- 访问码是所有人共用的一个密码：拿到的人可以转告别人，不能按人限额或统计。尝试次数限制是内存实现，多实例部署时每个实例分别计数。
- 访问凭证过期（30 天）后再识别，点"输入访问码"会离开当前页面，图片和识别结果会丢失（按钮的 aria-label 已说明）。

## 下一步

1. 阶段 8：用户本地运行 `pnpm lint && pnpm build`，在 `.env.local` 临时填 `ACCESS_CODE` 测试访问码；通过后在 Vercel 导入仓库、配置环境变量、首次部署，再用手机通过 Vercel 网址做完整验收。
2. 验收通过后提交、打 `stage-8` 标签并推送。
