# AGENTS.md — AI 协作说明（微信小程序 · 云开发）

面向在本仓库中自动改代码、跑命令的 AI 助手：**先把本文当作入口**，再按需阅读 `README.md` 与微信官方文档。业界常见的 `AGENTS.md` 通常包含：**可复制命令、目录约定、测试/质量门槛、风格与安全禁区**；本文按同样优先级组织。

---

## 命令（优先）

> 本仓库**根目录无** `package.json`；小程序源码在 `miniprogram/`，云函数在 `cloudfunctions/`。

### 小程序端（本地预览 / 编译）

- **工具**：微信开发者工具（稳定版即可）。
- **导入目录**：使用仓库**根目录**（内含 `project.config.json`，其中 `miniprogramRoot` 为 `miniprogram/`）。
- **私有配置**：`project.private.config.json` 会覆盖部分 `project.config.json` 字段（如 `compileHotReLoad`、`libVersion`）；改动编译相关选项时优先核对二者。

### 云函数（依赖安装）

云函数 `quickstartFunctions` 使用 Node 依赖 `wx-server-sdk`：

```bash
cd cloudfunctions/quickstartFunctions && npm install
```

### 云函数（上传 / 部署）

- **推荐**：在微信开发者工具中打开本项目 → 云开发面板 → 上传并部署云函数（按工具指引操作）。
- **脚本**：根目录 `uploadCloudFunction.sh` 内容为占位模板（含 `${installPath}`、`${envId}`、`${projectPath}`），使用前需在 CI 或本地替换为真实路径与环境 ID，**勿假定可直接执行即用**。

### 测试 / Lint / 构建

- 当前云函数 `package.json` 中 **`npm test` 仅为占位**（会失败）；小程序端亦**未配置**统一 CLI 测试脚本。
- **变更后的自检**：以开发者工具「编译无报错」为准；若修改云函数，需在工具内完成上传并在真机/模拟器验证调用链。
- **开发阶段约定**：不要求运行/阅读 lints（不要把 lints 作为质量门槛）；以开发者工具编译结果与真机/模拟器验证为准。

---

## 项目概览

- **类型**：微信小程序，基于 **微信云开发 quickstart** 骨架演进（数据库 / 存储 / 云函数）。
- **小程序源码根**：`miniprogram/`（见 `project.config.json` 的 `miniprogramRoot`）。
- **云函数根**：`cloudfunctions/`（见 `cloudfunctionRoot`）。
- **入口配置**：`miniprogram/app.json`（页面路由、`window`、按需注入等）。
- **环境列表**：`miniprogram/envList.js`（当前导出为空数组 `envList`，接入云环境后在此维护 **环境 ID**，勿提交密钥）。

---

## 目录结构（约定）

| 路径 | 说明 |
|------|------|
| `miniprogram/pages/` | 页面（`.js` / `.wxml` / `.wxss` / `.json`） |
| `miniprogram/components/` | 自定义组件 |
| `miniprogram/images/` | 静态图片资源 |
| `cloudfunctions/<name>/` | 单个云函数目录；内有独立 `package.json` |
| `project.config.json` | 工程配置（AppID、根目录、编译选项等） |
| `project.private.config.json` | 本机/私有覆盖配置 |

**页面新增**：在 `miniprogram/pages/` 按四件套创建文件，并在 `miniprogram/app.json` 的 `pages` 数组中注册路径。

---

## 编码与风格（与仓库对齐）

- **缩进**：`project.config.json` 中 `editorSetting.tabSize` 为 **2**；新建 JSON/WXML 等保持 **2 空格**。
- **小程序**：遵循官方生命周期与 `wx` API 用法；组件与页面配置放在对应 `.json`。
- **云函数**：使用 `wx-server-sdk`；避免在云函数中硬编码敏感信息，优先走云开发安全配置与环境变量（按官方文档）。
- **改动范围**：优先最小 diff；不要顺带大范围格式化或与任务无关的重命名。

---

## 协作与安全禁区

**禁止：**

- 将 **AppSecret、密钥、令牌、数据库读写口令** 写入仓库任意文件（含示例与注释）。
- 把真实的 **云环境 ID** 以外的机密一并写入 `envList.js` 或客户端常量（环境 ID 可视团队策略处理，但仍避免不必要的扩散）。
- 依赖猜测执行 `uploadCloudFunction.sh` 而不替换占位符，以免误操作他人环境。

**提交前建议人工核对：**

- `project.private.config.json` 是否含本机路径或个人偏好项不宜入库（若团队有约定）。
- 云函数 `node_modules` 是否被误提交（一般仅提交 `package.json` / `package-lock.json`，具体以团队 `.gitignore` 为准）。

---

## 参考链接

- [微信云开发 · 起步](https://developers.weixin.qq.com/miniprogram/dev/wxcloud/basis/getting-started.html)
- [小程序工程配置 project.config.json](https://developers.weixin.qq.com/miniprogram/dev/devtools/projectconfig.html)

---

## （可选）多助手分工

若并行使用多个 AI / 自动化任务，建议约定：**同一时刻仅一个任务修改 `project.config.json` / `app.json` / 云函数目录**，避免冲突；文档类改动默认写入 `README.md`，规则细化可放在 `.cursor/rules/`（与根级 `AGENTS.md` 互补）。
