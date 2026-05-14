# 项目规则（基础层 · 硬约束）

> 本文件与 `AGENTS.md` 互补：`AGENTS.md` 定义"身份与流程入口"，本文件定义"代码与输出层面始终生效的规则"。两者均属于文章 *AI Coding 知识库最佳实践* 中的**基础层**，应短、硬、稳——不要在本文件中追加场景化流程或一次性任务说明。

## 一、编码规范

- **缩进**：与 `project.config.json` 保持一致，统一 **2 个空格**；JSON / WXML / WXSS 同样为 2。
- **命名**：
  - 页面与组件目录使用 **kebab-case**（例：`pages/expense-detail/`）；
  - JS 内部的变量、函数、组件方法使用 **camelCase**；
  - 常量使用 **UPPER_SNAKE_CASE**。
- **小程序四件套**：每个页面必须同时包含 `.js` / `.wxml` / `.wxss` / `.json`，并在 `miniprogram/app.json` 的 `pages` 中注册，缺一不可。
- **生命周期**：遵循官方 `Page` / `Component` 生命周期；不要把网络请求写在 `onLoad` 之外的偶发回调里，云函数调用须用 `wx.cloud.callFunction`。
- **样式**：仅使用 `rpx` 作为响应式单位；颜色与字号优先复用 `app.wxss` 中的全局变量。

## 二、云函数规范

- 仅通过 `wx-server-sdk` 访问云资源，不绕过云开发安全配置。
- 入参与返回值统一使用 JSON 对象，**禁止**返回 `undefined`；错误以 `{ ok: false, code, message }` 形式返回。
- 不在云函数源码、注释、`README` 中出现 **AppSecret、API Key、数据库凭证、内网地址**。
- 新增/修改云函数后，依赖变化必须同步提交 `package.json` 与 `package-lock.json`；**不要提交** `node_modules/`。

## 三、输出与提交

- 默认回复语言：**简体中文**。
- 修改代码后必须给出**影响范围**简述（涉及的文件、是否需要重新上传云函数、是否需要在开发者工具中重新编译）。
- Commit 信息使用动宾短语（例：`feat: 新增账单详情页`、`fix: 修正首页金额展示`），单次提交保持单一职责。
- 最小 diff 原则：不在与本任务无关的文件中做格式化、重命名或重排。

## 四、安全底线（不可越过）

- 不在仓库任何位置提交：AppSecret、令牌、私钥、数据库口令、生产环境运维入口。
- 不直接执行 `uploadCloudFunction.sh`——其中 `${installPath}` / `${envId}` / `${projectPath}` 是占位符，必须先替换或改用开发者工具上传。
- 不修改 `project.config.json` 中的 AppID、`miniprogramRoot`、`cloudfunctionRoot` 等结构性字段，除非用户明确要求。
- 涉及破坏性操作（删除文件、重写历史、修改 `app.json` 路由结构、删除云函数）前，必须先向用户确认。

## 五、与流程层 / 任务层的边界

- 本文件**不写**："如何部署"、"如何排障"、"如何发布"等步骤——这类内容归 `.cursor/skills/<scene>/SKILL.md`。
- 本文件**不写**："本次审查这个 PR"、"扫描这次提交"等一次性指令——这类内容归 `.cursor/tasks/*.json` 模板，由调用方动态填充。
- 当一条规则发现自己只在某个场景才有效，立刻把它迁移到对应的 Skill；当一条规则只在一次任务中有效，立刻把它迁移到 Task 派发。
