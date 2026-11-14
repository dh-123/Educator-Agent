# Intelligent Tutor

项目框架、目录职责及力学/电学/化学的独立开发说明见 [模块化架构文档](docs/ARCHITECTURE.md)。

拍照或上传题目图片，自动提取题目文字、数学公式和图形。界面支持英文和简体中文（默认英文）。

> 完整需求见 [`docs/PROJECT_SPEC.md`](docs/PROJECT_SPEC.md)，开发进度和设计决定见 [`docs/PROGRESS.md`](docs/PROGRESS.md)。

## 功能

- **获取图片**：网页内拍照（手机默认后置摄像头）、调用手机系统相机、上传（点击选择 / 拖拽 / Ctrl+V 粘贴截图）。支持 JPG、PNG、WEBP、HEIC，单张不超过 10 MB。
- **预处理**：裁剪题目区域、90° 旋转、自动按 EXIF 摆正；HEIC 在浏览器里转成 JPEG。生成两个版本：高清版（裁剪图形用）和压缩版（发送识别用）。
- **识别**：DeepSeek 把题目转录成 Markdown + LaTeX，拆分题干和选项，并给出每个图形的位置。只转录、不解答、不翻译。
- **结果**：每道题一张卡片，公式用 KaTeX 渲染，图形从高清版裁剪出来，大小与原图比例一致；点击图形可放大。
- **编辑**：直接修改 Markdown 源码，实时预览；"恢复识别结果"可撤销。
- **图形修正**：显示识别框、调整框选、删除、下载 PNG、添加遗漏的图形。全部在浏览器里完成，不重新识别。
- **复制与导出**：复制纯文本、复制 Markdown、复制为富文本（含图片，可粘贴到 Word / WPS）、下载全部图片（ZIP）。导出的是编辑后的内容。
- **备选引擎**：Tesseract.js，在浏览器里识别，只得到原文（见下文"备选识别引擎"）。
- **界面语言**：英文（默认）和简体中文，右上角切换，选择保存在 cookie 中。切换语言不会丢失图片、识别结果和修改。

## 本地运行

支持 macOS、Windows 和 Linux，编辑器不限（VS Code、WebStorm、Cursor 等都可以）。运行项目只需要终端。

需要：
- **Node.js 24**：版本写在项目根目录的 `.node-version` 里。用 fnm（macOS、Windows、Linux 都有）时会自动切换；也可以直接从 [nodejs.org](https://nodejs.org) 安装 Node 24。
- **pnpm**：安装好 Node 后运行 `corepack enable pnpm`，或者参考 [pnpm.io](https://pnpm.io/installation)。

下面的命令在 macOS 和 Linux 的终端、Windows 的 PowerShell 里都能用。有区别的地方会单独写出 Windows 的做法。

1. 安装依赖：
   ```bash
   pnpm install
   ```
2. 创建 `.env.local`：复制模板，再填写 DeepSeek 的 API Key（在 DeepSeek 开放平台创建）：
   ```bash
   cp .env.example .env.local
   ```
   Windows 的 PowerShell 里 `cp` 也能用；在命令提示符（cmd）里用 `copy .env.example .env.local`。
   打开 `.env.local`，把 `DEEPSEEK_API_KEY=` 后面填上你的 Key。`.env.local` 已被 `.gitignore` 忽略，不会提交到仓库。
3. 启动开发服务器：
   ```bash
   pnpm dev
   ```
4. 用浏览器打开 http://localhost:3000 。

修改 `.env.local` 后要**重启开发服务器**（在终端按 Ctrl+C，再运行 `pnpm dev`），新的值才会生效。

没有填 API Key 时页面也能打开，`pnpm build` 也不会失败；点"开始识别"时会提示"服务器还没有配置识别服务"。这时仍然可以用备选引擎识别。

## 环境变量

| 变量 | 必填 | 说明 |
|---|---|---|
| `DEEPSEEK_API_KEY` | 是 | DeepSeek 的 API Key。只在服务端使用，不会出现在浏览器里 |
| `DEEPSEEK_MODEL` | 否 | 模型名，默认 `deepseek-flash`。模型必须支持图片输入 |
| `OCR_PROVIDER` | 否 | 服务端识别引擎，目前只有 `deepseek`（默认） |
| `ACCESS_CODE` | 部署时建议填 | 访问码，见下文"访问码"。本地开发留空，不启用访问控制 |

所有变量都**不能**带 `NEXT_PUBLIC_` 前缀，否则会被打包进浏览器端的代码。部署到 Vercel 时在 Vercel 项目的 Settings → Environment Variables 中配置，修改后需要重新部署。

## 常用命令

| 命令 | 作用 |
|---|---|
| `pnpm dev` | 启动开发服务器（http） |
| `pnpm dev:https` | 用自签名证书以 HTTPS 启动开发服务器（手机测试摄像头用，见下文方案 A） |
| `pnpm lint` | 代码检查 |
| `pnpm build` | 生产构建（同时做 TypeScript 类型检查，包括两个语言文件的键是否一致） |

## 测试摄像头

### 电脑

运行 `pnpm dev`，打开 http://localhost:3000 ，点"网页拍照"（Use camera），浏览器询问时允许使用摄像头。
`localhost` 被浏览器视为安全环境，不需要 HTTPS。

### 手机

手机浏览器**只在 HTTPS 网址下才允许网页打开摄像头**（只有 `localhost` 例外）。
直接打开 `http://电脑IP:3000` 时页面能正常显示，但"网页拍照"会提示需要 HTTPS；"系统相机"按钮不受影响，用 http 也能用。

下面两种方案任选其一。**推荐日常用方案 B**（最省事，没有证书警告），方案 B 用不了时再用方案 A。

| | 方案 A：局域网 HTTPS | 方案 B：Cloudflare 临时隧道 |
|---|---|---|
| 网络 | 手机和电脑在同一个 Wi-Fi | 手机用任意网络（包括 4G/5G） |
| 证书 | 自签名，手机默认不信任 | 正规证书，没有警告 |
| 需要安装 | 不需要（Next 会自动下载 mkcert） | cloudflared（安装方法见方案 B） |
| 谁能访问 | 只有局域网内的设备 | **任何拿到网址的人**，用完要关掉 |

#### 方案 A：局域网 HTTPS（`pnpm dev:https`）

1. 查电脑的局域网 IP：
   - **macOS**：
     ```bash
     ipconfig getifaddr en0
     ```
     有线网络可能是 `en1`，也可以在"系统设置 → Wi-Fi → 详细信息"里查看。
   - **Windows**：运行 `ipconfig`，找到正在使用的网卡（"无线局域网适配器 WLAN"或"以太网适配器"）下面的"IPv4 地址"。
   - **Linux**：运行 `hostname -I`，第一个地址通常就是。

   假设得到的是 `192.168.1.23`。
2. 用这个 IP 启动 HTTPS 开发服务器：
   ```bash
   pnpm dev:https -H 192.168.1.23
   ```
   - 第一次运行时，Next 会下载 mkcert，生成证书放在项目的 `certificates/` 文件夹（已在 `.gitignore` 里，不会提交），并把 mkcert 的根证书装进电脑的信任列表（macOS 是钥匙串），**可能会要求输入电脑密码**；Windows 会弹出"安全警告"，询问是否安装这张证书，选"是"。
   - 加了 `-H <IP>` 后，证书里才会包含这个 IP；服务器也只监听这个地址，电脑上要用 `https://192.168.1.23:3000` 打开，`localhost` 打不开。
   - 电脑 IP 变了（换了 Wi-Fi 等）时，用新 IP 重新运行即可，Next 会自动重新生成证书。
3. 手机连同一个 Wi-Fi，打开 `https://192.168.1.23:3000` 。
4. 手机会提示"连接不是私密连接"，因为手机不信任这个证书。有两种处理方式：
   - **临时跳过**：点"显示详细信息 / 高级 → 继续访问"。大多数情况下摄像头可以使用，但个别浏览器在跳过证书警告后仍会禁用摄像头，这时请用下面的方法或改用方案 B。
   - **让手机信任根证书**（一次设置，之后不再有警告）：
     1. 找到根证书：第 2 步的终端输出里有一行 `CA Root certificate created in ...`，那个文件夹里的 `rootCA.pem` 就是根证书（macOS 上通常是 `~/Library/Application Support/mkcert/`，Windows 上是 `%LOCALAPPDATA%\mkcert`，Linux 上是 `~/.local/share/mkcert`）。
     2. **只把 `rootCA.pem` 发到手机上，绝对不要发送 `rootCA-key.pem`**。拿到私钥的人可以伪造任意网站的证书。
     3. iPhone：用隔空投送发到手机 → "设置"里点"已下载描述文件"并安装 → "设置 → 通用 → 关于本机 → 证书信任设置"里打开这张证书的"完全信任"。
     4. 安卓：设置 → 安全 → 加密与凭据 → 安装证书 → CA 证书，选择 `rootCA.pem`（不同品牌菜单名称略有不同）。
     5. 测试结束后，可以在手机上删除这张证书。
5. 如果手机打不开网页：检查是否连的是同一个 Wi-Fi；有些路由器（特别是公司、酒店、访客网络）开启了"AP 隔离 / 客户端隔离"，设备之间互相访问不了，这时只能用方案 B。macOS 第一次运行时如果弹出"是否允许 node 接受传入的网络连接"，要选"允许"；Windows 弹出"Windows 安全中心警报 / 防火墙"询问 Node.js 时，要勾选"专用网络"并点"允许访问"。

#### 方案 B：Cloudflare 临时隧道

1. 安装 cloudflared（只需一次）：
   - **macOS**：
     ```bash
     brew install cloudflared
     ```
   - **Windows**（PowerShell）：
     ```powershell
     winget install --id Cloudflare.cloudflared
     ```
     装好后要重新打开终端，`cloudflared` 命令才能用。
   - **Linux**：从 Cloudflare 官方文档下载对应发行版的安装包（搜索"cloudflared downloads"）。
2. 开两个终端，一个运行开发服务器，另一个开隧道：
   ```bash
   pnpm dev
   ```
   ```bash
   cloudflared tunnel --url http://localhost:3000
   ```
3. 隧道终端里会打印一个 `https://xxxx.trycloudflare.com` 网址，用手机打开即可（手机用 4G/5G 也行）。
4. 注意：
   - 隧道开着时，**任何拿到这个网址的人都能访问你电脑上的开发服务器**。不要把网址发给别人，测试完在隧道终端按 Ctrl+C 关掉。
   - 每次运行 `cloudflared` 网址都会变。
   - 经过隧道转发，热更新和页面加载会比局域网慢一些。
   - `next.config.ts` 里已经允许 `*.trycloudflare.com` 访问开发服务器（`allowedDevOrigins`），并只在开发环境放行它调用 Server Action（语言切换用到）。如果改用其他隧道工具，要把它的域名也加进去，然后重启 `pnpm dev`。

### 网页拍照和系统相机的区别

- **网页拍照**：在页面内打开摄像头，拍完直接预览。画质受浏览器限制，通常不如系统相机，对焦也可能不准。
- **系统相机**：打开手机自带的相机应用，画质和对焦更好，推荐拍试卷时使用。电脑上点这个按钮相当于普通的选择文件。

## 测试识别和导出

`test-data/` 里有 5 张本地 HTML 题纸（公式选择题、多题混合、几何与函数图形、选项为图形、英文题），用浏览器直接打开，截图后粘贴（Ctrl+V）到应用里识别。参考答案和测试表见 [`test-data/README.md`](test-data/README.md)。

建议的检查顺序（中文、英文界面各一遍，电脑和手机各一遍）：

1. 上传或粘贴题图 → 裁剪 → "开始识别"，看题目拆分、公式和图形是否正确。
2. 打开"显示识别框"，试试"调整""删除""下载 PNG""添加遗漏的图形"。
3. 在结果上方点四个导出按钮：
   - **复制纯文本 / 复制 Markdown**：粘贴到记事本，图形位置是 `[Figure]`（英文界面）或 `[图]`（中文界面），公式是 `$...$` 源码。
   - **复制为富文本（含图片）**：粘贴到 Word 或 WPS，文字、公式源码和图片都应该显示。
   - **下载全部图片**：得到一个 ZIP，文件名如 `Q3_Figure1.png` / `第3题_图1.png`。
4. 把"识别引擎"切换成 Tesseract 再识别一次，或者断网后用 DeepSeek 识别，在错误提示下点"改用备选识别"。

## 复制与导出

- 导出的都是**编辑后**的内容（包括图形的调整、删除和添加）。解析失败或备选引擎的结果没有拆分题目，导出的是识别原文。
- **复制纯文本**：去掉 Markdown 标记（加粗、标题等），公式保留 LaTeX 源码。
- **复制 Markdown**：保留 Markdown 源码，图形位置写成 `[Figure]` / `[图]`，跟随界面语言。
- **复制为富文本（含图片）**：图片以 base64 内嵌在 HTML 里，可以直接粘贴到 Word / WPS。公式是 LaTeX 源码（Word 不能显示网页上渲染出的公式）。图片宽度按图形在原图中占的比例换算到 Word 的页面宽度（约 16 cm）。
  - 需要 HTTPS 或 localhost，以及支持 `ClipboardItem` 的浏览器（Chrome、Edge、Safari、新版 Firefox）。用 `http://电脑IP:3000` 在手机上打开时不支持，会提示改用"复制纯文本"和"下载全部图片"。
- **下载全部图片**：在浏览器里用 jszip 打包。题号相同的文件会自动加序号，不会互相覆盖。

## 备选识别引擎（Tesseract）

- 在"识别引擎"里选择"Tesseract（本机，准确率较低）"，或者 DeepSeek 识别失败时，在错误提示下点"改用备选识别"。
- 在浏览器里运行，**图片不会离开你的设备**。只得到原文：不拆分题目，不支持公式和图形，准确率也比 DeepSeek 低。结果只读显示，可以复制。
- 第一次使用时，浏览器会从 jsdelivr CDN 下载 Tesseract 的程序文件和语言包（简体中文 + 英文，共几 MB），之后由浏览器缓存。下载的只是程序和语言数据，不包含你的图片。中国大陆访问 jsdelivr 有时较慢。
- 识别完成后立即关闭识别进程，释放内存；换图或重新裁剪时会取消正在进行的识别。
- "识别引擎"的选择只保存在当前页面，刷新后恢复成 DeepSeek。

## 隐私

- 图片只发送给 DeepSeek 用于识别；本站服务器不保存任何图片，也不写入任何文件。
- 图形裁剪、编辑、导出和备选引擎识别都在浏览器里完成。
- API Key 只存在服务端环境变量里，浏览器开发者工具里看不到。

## 访问码

部署后网址是公开的。设置了 `ACCESS_CODE` 后，只有知道访问码的人才能使用，陌生人不会消耗你的 DeepSeek 额度。

- **怎么用：** 第一次打开网站会先看到"请输入访问码"页面（`/access`）。输入正确后，同一个浏览器 30 天内不用再输入；换浏览器、换手机或清除 cookie 后要重新输入。
- **原理：** 验证通过后，服务器在浏览器里存一个 httpOnly cookie，里面是到期时间和用 `ACCESS_CODE` 算出的签名（HMAC-SHA256），不含访问码本身。之后每次识别，服务器都先检查这个签名；不对或已过期就直接返回 401（`UNAUTHORIZED`），不会调用 DeepSeek。
- **防猜测：** 比较访问码和签名都用常量时间比较；每个 IP 每分钟最多尝试 5 次。
- **收回访问权限：** 在 Vercel 后台改掉 `ACCESS_CODE` 并重新部署，所有旧 cookie 立即失效，大家都要输入新的访问码。
- **局限：** 这是所有人共用的一个密码，不是账号系统。拿到访问码的人可以转告别人，也没办法给每个人单独限额。访问码请设得长一些、不好猜。
- **本地开发：** `.env.local` 里 `ACCESS_CODE` 留空就不启用。想在本地试一下访问码页面，可以填一个值，然后重启 `pnpm dev`。

## 部署到 Vercel

1. 用 GitHub 账户注册 [Vercel](https://vercel.com/signup)，选免费的 Hobby 套餐（仅限个人、非商业用途）。
2. Vercel 首页点 **Add New… → Project**，找到 `intelligent-tutor`，点 **Import**。列表里没有的话，点 "Adjust GitHub App Permissions"，允许 Vercel 访问这个仓库。
3. Framework 会自动识别为 Next.js，构建设置保持默认（Vercel 根据 `pnpm-lock.yaml` 自动使用 pnpm）。
4. 展开 **Environment Variables**，填写 `OCR_PROVIDER`、`DEEPSEEK_API_KEY`、`DEEPSEEK_MODEL`、`ACCESS_CODE`（值见上文"环境变量"）。
5. 点 **Deploy**，完成后会得到一个 `xxx.vercel.app` 网址。
6. 以后每次推送到 GitHub 的 `main` 分支，Vercel 都会自动重新部署。修改环境变量后，要在 **Deployments** 里对最新的部署点 **Redeploy** 才会生效。

部署相关的设置已经在代码里：`/api/ocr` 使用 Node.js runtime、`maxDuration = 60`（Hobby 套餐允许的上限以 Vercel 官网为准）；发送给识别的图片不超过 4 MB，低于 Vercel 4.5 MB 的请求体上限。

## 限流

`/api/ocr` 每个 IP 每分钟最多 10 次，超过时提示稍后再试。计数保存在服务器内存里：本地开发时所有设备共用一个计数；部署到 Vercel 等多实例环境后每个实例分别计数，需要换成 Redis 等共享存储才能严格限制。

## 已知限制

- 自动裁剪的图形是矩形：紧贴图形的文字可能被包含进来，或者标注被切掉，这时用"调整"手动修正。
- 识别框和图形位置由模型给出，偶尔不准或为空；为空时显示"未能自动定位此图，点击手动框选"。
- 英文题里的金额（如 `$5 and $10`）可能被当成公式。
- 4800 万像素的照片在内存较小的旧 iPhone 上可能无法打开；超过 10 MB 的图片会被拒绝。
- iOS Safari 下载的 PNG 和 ZIP 保存在"文件"App 的"下载"文件夹，不会直接进相册。
- 备选引擎的语言包第一次需要联网下载。

更多细节见 [`docs/PROGRESS.md`](docs/PROGRESS.md) 的"已知问题"。
