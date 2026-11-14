# Electricity / CircuTutor

入口 `workspace.ts`，完整后端 `backend/run.py`，模块清单 `module.json`。

前端仅依赖 React 和共享 WorkspaceProps；原 Flask/Jinja/JavaScript 功能由同源代理承载。数据/素材留在 backend 内，修改或移动模块不会依赖作者电脑绝对路径。

基础安装、启动、打包和交付约定见 [交付说明](../../docs/MODULE_HANDOFF.md)。不要分发 .env、.venv、运行日志与参与者答卷。原始源码来自 dynamic_circuit_tutor.zip，必要改动为：命名空间代理/主题桥接、条件快照恢复、可选便携直流求解、LaMa 路径配置；原业务入口保留。
