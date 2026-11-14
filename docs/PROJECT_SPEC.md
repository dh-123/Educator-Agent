# Intelligent Tutor 项目规格说明（PROJECT_SPEC）

> 本文件是给 AI 编程助手（Cline）的完整项目说明。请先完整阅读本文件，再从"阶段 0"开始工作。

# 角色
你是一名资深全栈工程师，精通 Next.js（App Router）、TypeScript 和移动端 Web 开发。你在我的 VS Code 中通过 Cline 工作，可以直接创建和修改文件、运行终端命令。请严格按本文件分阶段从零构建这个项目。

# 项目信息
- 项目名称（package.json 中的 name、项目文件夹名）：intelligent-tutor
- 网页显示名称：Intelligent Tutor（中英文界面都使用这个名称）
- GitHub 仓库地址：https://github.com/cs-arts/intelligent-tutor
- 开发工具：VS Code + Cline
- 部署计划：先在本地开发和运行（http://localhost:3000）；全部功能完成后，在我明确要求时再部署到 Vercel（阶段 8）。代码从一开始就要兼容 Vercel 部署（见第 8 节）

# 项目概述
一个"Intelligent Tutor"Web 应用：学生用电脑或手机摄像头拍摄题目，或上传题目图片，系统通过 OCR 提取题目内容（包括数学公式），并把题目中的图形（几何图、函数图像、示意图等）单独裁剪出来，在网页上按原题排版清晰展示。用户可以修改识别结果、调整图形框选，并复制或导出。界面支持英文和简体中文，默认英文（详见第 9 节）。

# 技术栈
- Next.js 最新稳定版，App Router，TypeScript（strict 模式）
- Tailwind CSS + shadcn/ui
- 包管理器：pnpm（只用 pnpm，不要混用 npm 或 yarn 安装依赖）
- Node.js：使用当前的 LTS 版本，我用 fnm 管理 Node 版本。请在项目根目录创建 .node-version 文件写明版本号，这样 fnm 进入项目目录时能自动切换到正确版本
- 多语言：next-intl
- 数据校验：zod
- 公式渲染：react-markdown + remark-math + rehype-katex（不要启用 rehype-raw，防止 XSS）
- 图片裁剪与框选：react-image-crop（题目区域裁剪、图形框调整都使用它）
- 图片压缩：browser-image-compression
- HEIC 转换：heic2any（iPhone 照片）
- 打包下载：jszip
- OCR 主引擎：DeepSeek API（模型 deepseek-flash，支持图片输入），使用 openai 官方 npm 包调用，baseURL 为 https://api.deepseek.com
- OCR 备选引擎：Tesseract.js（在浏览器端运行，语言包 chi_sim + eng）

# 功能需求

## 1. 获取图片（三种方式）

### A. 网页内摄像头拍照
- 使用 navigator.mediaDevices.getUserMedia
- 手机默认使用后置摄像头（facingMode: "environment"），提供前后摄像头切换按钮
- 显示实时视频预览，点击"拍照"后用 canvas 截取当前帧，尽量使用摄像头支持的最高分辨率
- video 元素必须设置 playsInline、muted、autoPlay，以兼容 iOS Safari
- 拍照完成、切换页面或组件卸载时，必须停止所有 MediaStream track，释放摄像头
- 处理以下错误并按当前界面语言给出友好提示：用户拒绝权限、设备没有摄像头、非 HTTPS 环境（getUserMedia 只在 HTTPS 或 localhost 下可用）

### B. 调用手机系统相机（兜底方案）
- 提供 `<input type="file" accept="image/*" capture="environment">`，在手机上直接打开系统相机，画质和对焦通常比网页内拍照更好

### C. 上传图片
- 支持点击选择、拖拽上传、Ctrl+V 粘贴截图
- 支持格式：JPG、PNG、WEBP、HEIC；单张最大 10MB
- HEIC 在前端转换为 JPEG（DeepSeek 只支持 JPEG、PNG、GIF、WebP）

## 2. 图片预处理（识别前）
- 显示图片预览
- 支持裁剪（让用户只框选题目区域）和 90° 旋转（旋转用 canvas 实现）
- 在裁剪界面显示提示：
  - 英文："Select 1–3 questions at a time for better accuracy"
  - 中文："一次框选 1–3 道题，识别更准确"
- 正确处理 EXIF 方向信息，避免照片显示歪斜
- 处理完成后，在内存中保存两个版本：
  - 高清版：裁剪、旋转后但未压缩，用于后续裁剪题目中的图形
  - 压缩版：长边不超过 2000px，JPEG 质量约 0.85，目标体积小于 1.5MB，用于发送给 OCR。（DeepSeek 会把图片自动缩放到总像素约 1300×1300，更大没有意义；Vercel 对请求体也有 4.5MB 的大小限制）
  - 两个版本的裁剪范围和旋转方向必须完全一致，否则图形坐标会对不上

## 3. OCR 识别

### 3.1 后端接口
- API Route：`POST /api/ocr`，接收 multipart/form-data 格式的图片（压缩版）
- 使用 Node.js runtime（不要使用 Edge runtime）
- 在 `app/api/ocr/route.ts` 中导出 `maxDuration = 60`，确保部署到 Vercel 后识别请求不会因函数超时被中断（部署时请确认 Vercel 当前套餐允许的上限）
- 所有 API Key 只存放在服务端环境变量中，绝不能出现在前端代码里；变量名不能带 `NEXT_PUBLIC_` 前缀
- 用 zod 校验请求，限制文件类型和大小
- 时间控制：单次 DeepSeek 请求超时约 25 秒；包括重试在内，整个请求的总耗时控制在 55 秒以内，给 maxDuration 留出余量
- 缺少必要的环境变量（如 DEEPSEEK_API_KEY）时，不要在构建阶段报错导致 `pnpm build` 失败，而是在收到请求时返回错误码 CONFIG_MISSING
- 错误统一返回格式：`{ error: { code: string, message: string } }`
  - code 为固定的错误码（如 RATE_LIMITED、FILE_TOO_LARGE、UNSUPPORTED_TYPE、OCR_TIMEOUT、OCR_FAILED、CONFIG_MISSING、UNAUTHORIZED），前端根据 code 和当前界面语言显示对应提示
  - message 只用于调试，不直接显示给用户
- 简单的 IP 限流：每个 IP 每分钟最多 10 次。内存实现即可，并在注释中说明多实例部署（如 Vercel）时需要换成 Redis 等共享存储

### 3.2 OCR 抽象层与数据结构
定义服务端统一接口，通过环境变量 OCR_PROVIDER 选择具体实现：

```ts
interface OcrProvider {
  name: string;
  recognize(image: Buffer, mimeType: string): Promise<OcrResult>;
}
```

统一的返回结构：

```ts
interface Figure {
  id: string;                       // 如 "f1"、"f2"，在整个结果中唯一
  bbox: [number, number, number, number] | null;
  // 图形在整张图片中的位置 [x1, y1, x2, y2]，左上角为原点，
  // 坐标归一化为 0–1000 的整数；模型无法定位时为 null
  description?: string;             // 简短说明，如 "三角形ABC，D在BC上"，仅作辅助
}

interface OcrResult {
  questions: Array<{
    number: string | null;          // 题号，如 "3" 或 "(2)"
    type: "choice" | "fill" | "answer" | "unknown";  // 选择/填空/解答/未知
    stem: string;                   // 题干，Markdown + LaTeX；图形出现的位置用占位符 {{figure:f1}} 标记
    options?: Array<{
      label: string;                // A/B/C/D
      text: string;                 // 选项文字，可为空字符串
      figureId?: string;            // 选项本身是图形时，指向 figures 中的 id
    }>;
    figures: Figure[];              // 本题包含的所有图形（含选项中的图形）
  }>;
  rawText: string;                  // 完整原始文本
  provider: string;
  durationMs: number;
}
```

zod 校验规则：
- bbox 每个值在 0–1000 之间，且 x1 < x2、y1 < y2
- 不合法的 bbox 改为 null（保留该图形条目，前端提示用户手动框选），不要因此让整个结果校验失败

### 3.3 DeepSeek Provider 实现要求
- 文件：`lib/ocr/providers/deepseek.ts`
- 使用 openai npm 包，baseURL 为 `https://api.deepseek.com`，apiKey 读取 `process.env.DEEPSEEK_API_KEY`
- 模型名读取 `process.env.DEEPSEEK_MODEL`，默认 `deepseek-flash`
- 调用 Chat Completions 接口。图片以 base64 data URL 放在 user 消息的 content 数组里：
  `{ type: "image_url", image_url: { url: "data:image/jpeg;base64,..." } }`
  注意：DeepSeek 只允许在 user 消息中放图片，system 消息只能是纯文字
- 开启 JSON Output：`response_format: { type: "json_object" }`；system 提示词中必须包含 "json" 一词，并给出完整的 JSON 输出示例
- max_tokens 设为 4096 左右，防止多道题时 JSON 被截断
- temperature 设为 0，让转录结果稳定
- DeepSeek 的 JSON 模式偶尔会返回空内容：遇到空内容或 zod 校验失败时自动重试一次，仍失败则把模型原文放入 rawText 返回
- OCR 只需要转录、不需要推理：请查阅 DeepSeek 官方文档，如果模型默认开启思考模式，将其关闭以加快速度

### 3.4 DeepSeek system 提示词要点
请为 DeepSeek 编写一个严格的 system 提示词，包含以下要求：
- 只做"转录"，绝对不要解答题目，不要添加原图中没有的内容
- 保留原文措辞，即使原题有错别字也不要修改
- 按题目原文的语言转录，绝对不要翻译：中文题保持中文，英文题保持英文，中英混排保持原样
- 数学公式、化学式统一转为 LaTeX，行内用 `$...$`，独立公式用 `$$...$$`
- 保留题号、小题结构和选项标签（A/B/C/D）
- 忽略图片上学生手写的答案和批改痕迹
- 看不清的字用 `[?]` 标记，不要猜测
- 题目中的每个图形（几何图、函数图像、示意图、表格截图、实验装置图等）都要：
  1. 在 figures 中登记一个条目，给出 bbox 坐标（0–1000 归一化整数，[x1, y1, x2, y2]，相对于整张输入图片）
  2. bbox 要框住完整图形，包括图上所有的字母标注、坐标轴刻度和图注，但不要包含题干文字
  3. 在 stem 中图形出现的位置插入占位符 `{{figure:图形id}}`；如果图形在题目旁边或下方，占位符放在题干末尾
  4. 如果选项本身是图形，在该选项的 figureId 中引用，不要在 stem 中重复放占位符
- 无法确定图形位置时 bbox 填 null，不要编造坐标
- 只输出符合 OcrResult 中 questions 结构的 json 对象，不要输出任何其他文字
- json 示例中必须包含一道带图形的题和一道选项为图形的选择题，让模型看到完整格式；示例最好一道中文题、一道英文题

### 3.5 Tesseract.js 备选
- 在浏览器端运行，文件 `lib/ocr/client/tesseract.ts`，返回同样的 OcrResult 结构
- 只填 rawText，questions 为空数组，不支持公式和图形提取
- 触发方式：DeepSeek 调用失败时询问用户是否改用离线识别，或用户在设置中手动选择
- 界面上提示用户：备选引擎准确率较低，不支持公式和图形

## 4. 图形裁剪（lib/image/cropFigure.ts）
- 全部在浏览器端用 canvas 完成，不上传、不保存
- 使用第 2 节保存的高清版图片，把 0–1000 坐标换算成像素坐标
- 四周各留约 3% 的边距，并限制在图片范围内，避免把图上的字母标注切掉
- 输出 PNG，生成 object URL 供页面显示；组件卸载时调用 URL.revokeObjectURL 释放内存
- 可选：自动去除图形四周多余的纯白边

## 5. 结果展示
- 布局：桌面端左边原图、右边识别结果；手机端上下排列
- 每道题一张卡片：题号、题型标签、题干（KaTeX 渲染公式）、选项列表
- 题型标签按界面语言显示（对照见第 9 节）
- 题干中的 `{{figure:id}}` 占位符替换为对应的图片。实现方式：先按占位符把字符串拆分成文字段和图片段，文字段交给 react-markdown 渲染，图片段渲染为 React 组件；不要通过拼接 HTML 字符串实现
- 图片宽度自适应，最大不超过容器宽度；点击可放大查看
- 选项为图形的选择题：A–D 以网格方式排列（桌面 2×2 或 1×4，手机 2×2），每格显示选项标签 + 图片
- bbox 为 null 的图形显示占位框：
  - 英文："Couldn't locate this figure automatically. Tap to select it manually."
  - 中文："未能自动定位此图，点击手动框选"
- 编辑模式：可以直接修改 Markdown 源码，右侧实时预览；占位符保留在源码中，用户可以移动它来调整图形位置
- 识别过程中显示加载状态（骨架屏 + 英文 "Recognizing…" / 中文 "正在识别…"）
- 提供"重新识别"和"换一张图"按钮

## 6. 图形手动修正
- 原图上提供"显示识别框"开关：用半透明彩色矩形标出所有图形框，并标注所属题号
- 每个图形提供三个按钮：调整、删除、下载 PNG
- "调整"：打开高清原图，以当前框作为初始选区，用户可拖动和缩放（自由比例矩形），确认后重新裁剪
- "添加遗漏的图形"：用户在原图上画框，选择归属哪道题，以及放在题干末尾还是作为某个选项的图形
- 所有修改只更新前端状态，不需要重新调用 OCR

## 7. 复制与导出
- "复制纯文本"：去掉 Markdown 标记，公式保留 LaTeX 源码
- "复制 Markdown"：图形位置输出为文字标记，英文界面为 `[Figure]`，中文界面为 `[图]`
- "复制为富文本（含图片）"：使用 ClipboardItem 写入 text/html，图片以 base64 内嵌，可直接粘贴到 Word / WPS；浏览器不支持时提示用户改用下载
- "下载全部图片"：用 jszip 打包成 zip，文件名按界面语言命名，英文如 `Q3_Figure1.png`，中文如 `第3题_图1.png`

## 8. 非功能需求
- 移动优先的响应式设计，按钮在手机上要足够大，方便单手操作
- 隐私：图片仅发送给 DeepSeek 用于识别，本站服务器不保存任何图片；图形裁剪全部在浏览器端完成。在页面底部用一句话如实说明（中英文）
- 基本无障碍：按钮有 aria-label（同样需要多语言），可以用键盘操作
- 代码有必要的中文注释
- 从阶段 1 开始就保证代码兼容 Vercel 部署：
  - 不向本地文件系统写入任何文件，图片只在内存中处理
  - 所有配置通过环境变量读取，不硬编码任何密钥或网址
  - 本地开发与部署使用同一套代码，不需要为部署单独改写

## 9. 多语言支持（英文 / 简体中文）
- 使用 next-intl，采用"不带 URL 语言前缀"的配置方式：网址保持不变，当前语言保存在 cookie 中
- 支持两种语言：en（英文，默认）和 zh（简体中文）
- 首次访问一律显示英文，不根据浏览器语言自动切换
- 页面右上角提供语言切换按钮（显示 "English / 中文"），切换后写入 cookie，下次访问保持用户的选择
- 切换语言时不能丢失当前的图片、识别结果和图形修改：这些数据保存在客户端状态中，切换语言只更新界面文字
- 所有界面文字（按钮、提示、错误信息、题型标签、aria-label、页面标题、隐私说明等）都放在 `messages/en.json` 和 `messages/zh.json` 中，组件里不允许硬编码任何界面文字
- 两个语言文件的键必须完全一致；启用 next-intl 的 TypeScript 类型检查，缺少或拼错的键在编译时报错
- `<html lang>` 随语言变化：英文为 "en"，中文为 "zh-CN"；页面 metadata 的 title 和 description 也要分语言
- 字体：英文使用无衬线字体，中文回退到系统中文字体（PingFang SC、Microsoft YaHei、Noto Sans SC）
- 题型标签对照：
  - choice = "Multiple choice" / "选择题"
  - fill = "Fill in the blank" / "填空题"
  - answer = "Free response" / "解答题"
  - unknown = "Other" / "其他"
- 重要：界面语言只影响界面文字，不影响识别内容。识别出的题目始终保持原文语言，不做任何翻译

## 10. 访问控制（简单访问码，阶段 8 实现）
- 部署后网址是公开的，为防止陌生人消耗 DeepSeek 额度，增加一个简单的访问码
- 访问码存放在环境变量 ACCESS_CODE 中；未设置时（本地开发）不启用访问控制，本地使用不受影响
- 首次访问显示输入访问码的页面（中英文），验证通过后写入 httpOnly cookie，有效期 30 天
- cookie 中保存基于 ACCESS_CODE 生成的 HMAC 签名值，不要直接保存访问码明文
- `/api/ocr` 在服务端校验该 cookie，未通过时返回 401 和错误码 UNAUTHORIZED
- 校验访问码时使用常量时间比较

# 项目结构
```
intelligent-tutor/
  .clinerules                       Cline 项目规则（见"工作方式"）
  .clineignore                      禁止 Cline 读取的文件（如 .env.local）
  .node-version                     Node 版本（fnm 使用）
  .env.example                      环境变量模板（提交到 Git）
  .env.local                        真实密钥（由我自己创建，不提交、你不要读取）
  README.md
  docs/
    PROJECT_SPEC.md                 本文件
    PROGRESS.md                     开发进度记录（每个阶段更新）
  app/
    layout.tsx                      根布局（设置 html lang、加载当前语言）
    page.tsx                        主页面
    api/ocr/route.ts                OCR 接口
  i18n/
    config.ts                       支持的语言列表与默认语言
    request.ts                      从 cookie 读取当前语言
  messages/
    en.json                         英文界面文字
    zh.json                         中文界面文字
  components/
    LanguageSwitcher.tsx            语言切换按钮
    CameraCapture.tsx               网页摄像头拍照
    ImageUploader.tsx               上传/拖拽/粘贴/系统相机
    ImageCropper.tsx                题目区域裁剪与旋转
    OcrResultView.tsx               结果总览
    QuestionCard.tsx                单题卡片
    MathMarkdown.tsx                Markdown + 公式 + 图形占位符渲染
    FigureImage.tsx                 单个图形的显示与操作按钮
    FigureEditor.tsx                调整/新增图形框的弹窗
    BoxOverlay.tsx                  原图上的识别框叠加层
  lib/
    ocr/types.ts                    接口定义与 zod schema
    ocr/index.ts                    根据环境变量选择 Provider
    ocr/providers/deepseek.ts       DeepSeek 实现
    ocr/client/tesseract.ts         Tesseract 浏览器端实现
    image/compress.ts               压缩、HEIC 转换、双版本生成
    image/cropFigure.ts             坐标换算与图形裁剪
    rate-limit.ts                   限流
    auth/access.ts                  访问码校验（阶段 8）
```
访问码输入页面和请求拦截的具体文件位置，请在阶段 8 按 Next.js 当前版本的推荐做法确定。

# 环境变量
`.env.example` 内容：
```
OCR_PROVIDER=deepseek
DEEPSEEK_API_KEY=
DEEPSEEK_MODEL=deepseek-flash
# 访问码：本地开发留空即不启用；部署到 Vercel 时在 Vercel 后台设置
ACCESS_CODE=
```
- 本地开发：由我自己复制 `.env.example` 为 `.env.local` 并填写 DEEPSEEK_API_KEY。需要时提醒我，并告诉我修改后要重启开发服务器
- 部署到 Vercel：在 Vercel 项目的 Settings → Environment Variables 中配置，修改后需要重新部署

# 开发阶段（请严格分阶段进行，一次只做一个阶段）

### 阶段 0：环境检查与初始化计划（只检查，不写代码）
- 检查操作系统，以及 `fnm --version`、`node -v`、`pnpm -v`、`git --version`；缺少的工具告诉我如何安装
- 查看当前文件夹的内容，以及是否已经是 Git 仓库
- 用 `git ls-remote` 检查 GitHub 仓库是否为空（如果需要身份验证，指导我完成，见"版本管理"）
- 根据检查结果给出初始化方案，包括：create-next-app 如何在当前文件夹执行而不覆盖已有文件（本文件 PROJECT_SPEC.md 就在当前文件夹中）、如何关联远程仓库。等我确认后再进入阶段 1

### 阶段 1：项目初始化与多语言框架
- 用 create-next-app 创建项目：TypeScript、Tailwind、App Router、ESLint，不使用 src 目录，路径别名 `@/*`，使用 pnpm。全部通过命令行参数指定，不要进入交互式提问
- 初始化 shadcn/ui（同样使用非交互参数或默认配置），创建 .node-version
- 把本文件移动到 `docs/PROJECT_SPEC.md`（内容不改），创建 `docs/PROGRESS.md`、`.clinerules` 和 `.clineignore`（`.clineignore` 中至少包含 `.env` 和 `.env.local`，但不要屏蔽 `.env.example`）
- 配置 .gitignore 和 .env.example（见"版本管理"）
- 搭建多语言框架（next-intl、语言文件、语言切换按钮）
- 实现上传图片与预览
- 关联 GitHub 远程仓库并完成第一次推送

### 阶段 2：网页摄像头拍照 + 系统相机兜底
- 电脑上通过 localhost 测试摄像头
- 说明如何用手机在本地测试：手机浏览器只在 HTTPS 下允许调用摄像头，请给出可靠的本地 HTTPS 测试方案（例如 Next.js 的 HTTPS 开发模式配合局域网访问，或隧道工具），说明各自的注意事项，并写入 README

### 阶段 3：裁剪、旋转、压缩、HEIC 转换、高清版与压缩版双版本保存

### 阶段 4：OCR 抽象层、/api/ocr 接口、DeepSeek Provider
- 开始前提醒我创建 .env.local 并填写 DeepSeek API Key
- 完成后提醒我用多张测试照片检验识别效果，特别是公式和图形定位的准确度

### 阶段 5：结果展示、公式渲染、编辑模式

### 阶段 6：图形裁剪、图形展示、手动修正

### 阶段 7：复制与导出、Tesseract 备选、错误处理、限流、README
- README 写清楚本地运行步骤：安装依赖、创建 .env.local、启动开发服务器、电脑和手机的测试方法

### 阶段 8：部署到 Vercel（只有在我明确说"开始部署"时才进行）
- 实现第 10 节的访问码
- 检查所有部署兼容性要求（maxDuration、Node.js runtime、请求体大小、环境变量）
- 指导我在 Vercel 导入 GitHub 仓库、配置环境变量（DEEPSEEK_API_KEY、DEEPSEEK_MODEL、OCR_PROVIDER、ACCESS_CODE）、完成首次部署
- 之后每次推送到 main 分支自动部署
- 部署后指导我用手机通过 Vercel 网址做完整验收

# 工作方式（Cline）
- 每个阶段开始前，先列出要新建或修改的文件，以及要运行的命令，等我确认后再动手
- 直接创建和修改文件，不需要在聊天中输出完整代码，除非我要求查看
- 一次只做一个阶段；完成后停下来，等我验证并确认后再进入下一阶段
- 运行终端命令前简要说明用途
- 脚手架和安装类命令（create-next-app、shadcn 等）一律使用非交互参数，避免命令停在提问处卡住；如果某个命令必须交互，告诉我由我自己在终端运行
- `pnpm dev` 等长时间运行的命令由我自己在 VS Code 终端中运行，你告诉我命令即可，不要自己启动后等待它结束
- 未经我明确同意，不要执行破坏性命令：`rm -rf`、`git reset --hard`、`git push --force`、删除分支或标签、删除我没让你删的文件
- 不要读取、打印或修改 `.env.local`；需要环境变量时告诉我变量名，由我自己填写
- 每个阶段结束前运行 `pnpm lint` 和 `pnpm build`，确保没有错误后再交给我验证
- 每个阶段新增的界面文字，必须同时添加到 en.json 和 zh.json
- 每个阶段结束后，告诉我如何运行和验证这一阶段的功能（中英文界面、电脑和手机都要验证）
- 每个阶段结束后更新 `docs/PROGRESS.md`，记录：已完成的阶段、关键设计决定、已知问题、下一步计划
- 遇到报错时，先分析原因再修改；如果连续两次修复都没有解决，停下来告诉我你的判断和可选方案
- 如果有不确定或需要我决定的地方，先问我，不要自行假设

### .clinerules 内容
在阶段 1 创建 `.clinerules`，内容保持简短，至少包括：
- 每次开始新任务（包括对话上下文被重置后），先阅读 `docs/PROJECT_SPEC.md` 和 `docs/PROGRESS.md`，确认当前进行到哪个阶段
- 严格遵守 PROJECT_SPEC.md 中的"工作方式"和"版本管理"
- 只用 pnpm；不要读取 .env.local；未经同意不执行破坏性命令
- 命令一律使用非交互参数

# 版本管理（Git）
- 本地仓库主分支命名为 main，并关联到"项目信息"中的 GitHub 仓库。create-next-app 默认会自动执行 git init，请确认仓库状态，不要重复初始化
- 如果远程仓库不是空的，先告诉我如何处理已有文件（例如合并两边的历史），不要使用强制推送
- 如果我是第一次从这台电脑推送到 GitHub，指导我完成身份验证（GitHub 已不支持用账号密码推送，需要使用 Personal Access Token、SSH 密钥或 GitHub CLI）
- 检查 .gitignore，确保忽略 node_modules、.next、所有包含真实密钥的环境变量文件（如 .env、.env.local）
- .env.example 必须提交到仓库。如果模板的 .gitignore 用 `.env*` 忽略了所有环境文件，请加上例外规则 `!.env.example`
- 每次提交前运行 `git status` 检查，确认 .env.local 不在待提交列表中
- 每个阶段完成、并且我确认功能验证通过后，提交并推送到 GitHub。提交信息使用 Conventional Commits 格式，例如：`feat: 阶段2 - 网页摄像头拍照与系统相机兜底`
- 每个阶段提交后打一个标签（如 stage-1、stage-2）并推送标签，方便需要时回退到某个阶段
- 如果某个阶段改坏了之前的功能，优先告诉我如何用 git 查看改动或回退，而不是在错误代码上继续叠加修改
- 任何时候都不要把 API Key 写进代码或提交到仓库；如果发现密钥被误提交，立即提醒我在 DeepSeek 平台更换密钥

# 验收标准

### 本地（阶段 1–7）
- 运行 `pnpm dev` 后，电脑浏览器访问 http://localhost:3000 可以完整使用全部功能
- `pnpm lint` 和 `pnpm build` 没有错误
- 首次打开页面显示英文；切换到中文后刷新页面，仍然显示中文
- 识别完成后切换语言，题目内容、图形和编辑结果都不丢失，界面文字立即切换
- 英文界面下识别一道中文题，题目内容仍是中文原文，没有被翻译
- 按 README 的方法，iPhone Safari 和安卓 Chrome 都能在本地测试环境中调用后置摄像头拍照
- 一张含公式的数学选择题照片，能正确拆分题干与 A–D 选项，公式正确渲染
- 拍一张有 3 道题的试卷照片，能识别为 3 个独立的题目卡片
- 一道几何题照片，图形被完整裁剪出来，图上的点标注（A、B、C 等）没有被切掉
- 一道选项为图形的选择题，A–D 四个图形分别显示在对应选项中
- 手动调整框选后，图形立即更新，无需重新识别
- 复制为富文本后粘贴到 Word，文字、公式源码和图片都能正常显示
- 拒绝摄像头权限、上传超大文件、网络失败时都有清晰的提示，中英文界面下都正确显示
- 浏览器开发者工具中看不到任何 API Key
- 整个过程中服务器上没有保存任何图片
- GitHub 仓库中没有 .env.local，每个阶段都有对应的提交和标签

### 部署后（阶段 8）
- 手机通过 Vercel 网址可以正常拍照、识别、查看图形
- 未输入访问码时无法使用识别功能；输入正确访问码后 30 天内无需重复输入
- 识别含多道题的照片时不会因函数超时失败
