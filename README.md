# Choke!

osu! 战队养成 + 轻 JRPG 远征网页游戏。

## 目录结构

```text
src/               前端（React + Vite：桌面、卡册、卡组、抽卡、市场、任务、战斗、远征）
apps/api/          后端（Fastify + Drizzle + PostgreSQL）
packages/shared/   前后端共享纯逻辑（战斗规则、技能表、养成、经济、远征、任务）
content/           静态游戏内容（关卡、敌人、卡包、任务、解锁规则 JSON）
Design/            设计文档、数值报告、Code Review 与任务书
```

## 环境与启动

- Node.js 22.12+
- pnpm 9+
- PostgreSQL 16（Windows 可用仓库自带便携脚本：`./scripts/postgres.ps1 start|status|stop`，默认端口 `6769`）

### 启动命令

```bash
pnpm install
cp .env.example .env   # Windows: copy .env.example .env
# 先确认 PostgreSQL 已启动、目标库已创建，.env 中的 DATABASE_URL 指向该库
pnpm dev:api           # 启动 API（默认 http://localhost:6768）
pnpm dev               # 另一终端启动前端（端口读 .env 的 WEB_BASE_URL，默认 http://localhost:6767）
```

扁平大厅位于 `/`，拟物桌面位于 `/home`。用 `http://localhost:6768/health` 查看 API 状态。更改端口时同步检查 `PORT`、`API_BASE_URL`、`WEB_BASE_URL` 和 OAuth 回调。

Windows 也可直接双击 `start-choke.bat` 一键启动：PostgreSQL、API、前端在同一个窗口里，日志按 `DB` / `API` / `WEB` 加前缀区分。按 Ctrl+C 或直接关窗口，都会正常关闭全部服务（包括数据库）并自动关掉窗口；`stop-choke.bat` 用来清理异常残留的进程。osu! OAuth 回调地址需配置为 `http://localhost:6768/auth/osu/callback`；本地未配置 OAuth 时可使用「游客账户」或邮箱登录。

## 卡池数据导入

仓库仅附带 7 张示例卡，全量卡池（`apps/api/data/choke-cards.json`）不进 git。导入前建议先停 API：

```bash
pnpm import:sample     # 导入 7 张示例卡
pnpm import:cards      # 导入全量卡池（--replace）
```

## 测试与校验命令

```bash
pnpm check:fast        # 日常改完代码跑这个：只查 git 改动涉及的类型、lint 和受影响的测试（几秒到半分钟）
pnpm check:full        # 提交前、合并前跑：全部测试 + 构建
pnpm typecheck         # 前端 + packages/shared + 后端 TS 类型检查（增量）
pnpm lint              # ESLint 全量检查（带缓存）
pnpm test              # 全部测试（并行）：类型检查、eslint、内容校验、技能总表、纯逻辑测试、数据库测试、战斗基准
pnpm test:fast         # 固定跑一批纯逻辑测试和两项静态检查（几秒，不看 git 改动）
pnpm test:pg           # 数据库测试跑在独立 PostgreSQL 上（优先读 TEST_DATABASE_URL，没设置时回退到 .env 的 DATABASE_URL，大改动后跑）
pnpm test:browser      # 可选浏览器回归：先 pnpm build，另需 Chrome 和 playwright-core，详见 Design/测试说明 v0.1.md
pnpm test:battle       # 战斗基准（改了战斗引擎、技能或 content/encounters|enemies 时跑）
pnpm test --only skills,mail   # 只跑指定项（名字见输出）
pnpm content:check     # 校验 content/*.json 结构与引用完整性
pnpm docs:skills       # 根据 packages/shared/src/skills.ts 重新生成职业与技能总表
pnpm docs:check        # 检查技能总表文档是否与数据同步
```
