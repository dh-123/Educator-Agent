# 模块清单与自动接入

每个学科目录都通过 `module.json` 声明工作台入口、API 命名空间、资源清单和依赖。模块注册与资源复制由 `scripts/generate-module-registry.mjs` 读取这些清单完成。

## 开发流程

1. 在 `modules/<模块名>/` 中维护模块实现、`module.json` 和 `assets.json`。
2. 在模块目录运行 `pnpm generate:modules`。脚本会校验模块 ID、工作台入口、API 描述、资源文件和根依赖，然后生成模块注册表、学科类型、聚合清单，并复制静态资源到 `public/module-assets/<模块名>/`。
3. `pnpm dev`、`pnpm build` 和 `pnpm package:modules` 会自动先运行生成脚本。
4. 修改 API 时，在清单中声明方法与路径，并在 `app/api/modules/[module]/[[...path]]/route.ts` 增加对应的处理器分派。现有学科 API 路径继续保留，作为旧客户端兼容入口。

## 资源和依赖

`assets.json` 中的文件路径相对于模块目录。资源在开发或构建前复制到 `/module-assets/<模块名>/`，因此静态资源的源码可以与模块一起交付。

`module.json` 中 `dependencies.npm` 声明模块运行所需的 npm 包。现阶段依赖仍由根目录 `package.json` 和 pnpm lockfile 安装；生成脚本会校验必需依赖是否已在根清单声明。电学 Python 依赖继续由模块自己的 requirements 文件管理。

## 稳定接口

模块工作台继续遵循 `modules/workspace-contracts.ts` 中的 `WorkspaceProps`、`ModuleSnapshot` 和学习事件类型。新增模块应在自己的 `index.ts` 默认导出预览注册对象，并在 `workspace.ts` 暴露工作台入口。快照内部状态由模块拥有；宿主只按模块保存和恢复。

Next.js 路由仍需在构建时确定，因此新模块加入后必须运行生成脚本，并在共享 API 分发入口登记模块处理器。模块清单不能在运行时自动创建 Next.js 文件路由。
