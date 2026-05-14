---
name: add-page
description: 在 miniprogram/pages/ 下新增一个小程序页面，并完成四件套创建与 app.json 注册
---

## 触发条件

- 用户提出"新增页面"、"加一个 xx 页面"、"做一个 xx 的界面"等意图。
- 输入信息至少包含：页面用途、页面在导航栏的标题（可选）、页面路径（可选；缺省时按用途用 kebab-case 推断）。

## 前提条件

- 已在仓库根目录（`miniprogram-keep-accounts/`）下，且工作区干净（`git status` 无未提交的脏改动）。
- `miniprogram/app.json` 可读可写，能解析为合法 JSON。
- 已知现有 `pages` 列表，避免路径冲突（参考 `miniprogram/app.json` 当前 `pages` 字段）。

## 执行步骤

1. **路径与命名**
   - 目录使用 kebab-case，例如新增"账单详情"页面 → `miniprogram/pages/expense-detail/`。
   - 与现有 `pages` 列表去重，发现冲突立即停下询问用户。

2. **创建四件套**（在 `miniprogram/pages/<name>/` 下）
   - `<name>.js`：含最小可运行的 `Page({ data: {}, onLoad() {} })` 骨架。
   - `<name>.wxml`：根容器使用 `<view class="page">…</view>`，预留页面标题与内容区。
   - `<name>.wxss`：仅放该页面私有样式；`rpx` 作为响应式单位；颜色与字号优先复用 `app.wxss` 全局变量。
   - `<name>.json`：包含 `{ "navigationBarTitleText": "<标题>", "usingComponents": {} }`。

3. **注册到 `app.json`**
   - 把 `pages/<name>/<name>` 追加到 `miniprogram/app.json` 的 `pages` 数组末尾。
   - 保持 2 空格缩进，仅最小 diff。

4. **首页入口（可选）**
   - 若用户希望从首页可跳转到该页，则在 `miniprogram/pages/index/` 中追加跳转入口（按钮 + `wx.navigateTo`），并仅修改与跳转直接相关的代码。

5. **自检**
   - 重新读取 `miniprogram/app.json`，确认是合法 JSON 且 `pages` 已包含新路径。
   - 在回复中给出"影响范围"清单（新增的 4 个文件 + 修改的 1\~2 个文件），并提示用户在微信开发者工具中"编译"以验证。

## 完成标准

- 新页面四件套齐全且语法可编译。
- `app.json` 的 `pages` 字段已注册新路径，JSON 合法。
- 页面命名遵循 kebab-case（参见 `.cursor/rules.md` §一）。
- **不**包含与本次任务无关的修改（最小 diff）。

## 反模式（不要做）

- 不使用 camelCase 或下划线命名页面目录（违反 `rules.md`）。
- 不在 `app.json` 之外维护任何"页面注册表"。
- 不顺手重排已有 `pages` 顺序。
- 不在新页面中硬编码 AppSecret、AppID 之外的任何敏感信息。

## 使用工具

- 仅依赖文件读写工具；本流程不调用云函数、不触发部署。
