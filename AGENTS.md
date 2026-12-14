# AGENTS.md

Choke! 是 osu! 战队养成 + 轻 JRPG 远征的非盈利同人网页游戏。中文项目：文档、注释、提交说明、界面文案用中文。

## 目录

- `src/` 前端（React + Vite）。`desk/` 拟物桌面，`flat/` 扁平界面，`battle/` 战斗，`expedition/` 远征，`card/` 卡面，`lab/` 卡面/音效实验页（被 `App.tsx` 懒加载，是在用的页面）
- `apps/api/` 后端（Fastify + Drizzle + PostgreSQL）。`scripts/` 放所有测试和工具脚本
- `packages/shared/` 前后端共用的纯逻辑：战斗引擎、技能表、养成、经济、远征。改规则改这里，不要在前端或后端各写一份
- `content/` 静态游戏内容 JSON（敌人、遭遇、地图、事件、奖励、解锁）
- `Design/` 设计文档（中文文件名）。动手前先看相关的那份，`设计原则与方向 v0.1.md` 优先级最高；`Design/archive/` 是历史文档

## 环境与命令

Node 22.12+、pnpm 9+、PostgreSQL 16。必须用 pnpm。

```bash
pnpm dev:api        # API，http://localhost:6768
pnpm dev            # 前端，http://localhost:6767
./scripts/postgres.ps1 start|status|stop   # 本地便携 PostgreSQL，端口 6769
```

`.env` 从 `.env.example` 复制，已被 gitignore，不要提交，也不要读出来贴进对话。变量只给 `apps/api` 用，不要加 `VITE_` 前缀。

## 改完怎么验证

**改完代码自测，默认只跑 `pnpm check:fast`**（只检查 git 改动涉及的类型、lint 和受影响的测试，几秒到半分钟）。完整验证（`pnpm check:full`、`pnpm test`、`pnpm test:pg`、`pnpm build`）只在用户明确要求，或最终合并 PR 前才跑。详见 `CLAUDE.md`。

```bash
pnpm check:fast     # 日常：只查改动涉及的部分
pnpm check:full     # 合并前：全部测试 + 构建
pnpm test:fast      # 静态检查 + 纯逻辑测试，几秒
pnpm test           # 全部测试（并行）
pnpm typecheck      # 前端 + shared + api
pnpm lint
pnpm content:check  # 改了 content/*.json 就跑
```

- 测试自动发现：新增 `apps/api/scripts/test-xxx.ts` 就会被 `pnpm test` 跑到，不用登记。含 `setupTestDb(` 的算数据库测试
- 只跑某几项：`pnpm test --only skills,mail`
- 动了数据库迁移或查询，再跑 `pnpm test:pg`（真 PostgreSQL，要 `.env` 里有 `DATABASE_URL`）
- 细节见 `Design/测试说明 v0.1.md`

## 改动联动（最容易漏的）

1. **两套战斗界面必须一起看。** `src/battle/view/`（classic，默认）和 `src/battle/view-modern/`（modern）各有一份 `BattleStage.tsx` 和 `choke-battle.css`，由 `src/battle/stages.ts` 切换。两边完全一致的小件（`bossBgStyle`、`elementColor`、`elementLabel`、`IntentIcon`、`SupportKindIcon`）放在 `src/battle/stageShared.tsx`，改它会同时影响两套界面；`WeaknessRibbon` 两边文案不同，各留一份。改战斗界面的行为或布局时，两边都要检查是否需要同步，并在回复里说明改了哪边、为什么另一边不用改
2. **改了技能数据（`packages/shared/src/skills.ts` 或 `packages/shared/src/skill-data/`）** → 跑 `pnpm docs:skills` 重新生成 `Design/职业与技能总表 v0.1.md` 的 `<!-- skills:begin -->` 到 `<!-- skills:end -->` 之间。这一段是生成的，不要手改。`pnpm docs:check` 会检查是否过期
3. **改了战斗引擎、技能或 `content/encounters|enemies`** → `pnpm test:battle` 会和 `apps/api/scripts/fixtures/battle-golden.json` 对比。如果变化是有意的：
   `pnpm --filter @choke/api exec tsx scripts/test-battle.ts --update`，把更新后的基准和改动一起提交，并在提交说明里写为什么变了。如果变化不是有意的，那是 bug，不要重录基准来让测试变绿
4. **新增或改写战斗内容**按 `Design/战斗内容编写指南 v0.1.md` 走

## 大文件：别整份读

下面这些文件很长，先用 grep 或按行范围定位，再读需要的部分：

- `apps/api/scripts/fixtures/battle-golden.json`（约 1.8 万行，生成物，不要整份读，也不要手改）
- `src/desk/DeskPage.tsx`、`src/battle/*/BattleStage.tsx`（各 1400–1900 行）
- `src/battle/*/choke-battle.css`（2000+ 行）

已经拆开的，按下面的位置找：

- 技能：`packages/shared/src/skills.ts` 只放类型之外的逻辑，对外接口不变（仍导出 `SKILLS` 和各类型）。技能数据在 `packages/shared/src/skill-data/`，按原来的分段注释拆成 16 个文件，`index.ts` 里的拼接顺序决定抽技能时的顺序，不要调换
- 战斗引擎：`packages/shared/src/battle/engine.ts` 只负责 `createBattle` 等入口并重新导出公开接口；实现按职责分在 `battle/engine-parts/`（`core` 随机与取值、`legal` 出招合法性、`stats` 属性与减伤、`upkeep` 回合维护、`status` 状态、`damage` 伤害与治疗、`player` 玩家行动、`turn` 回合流程与敌方行动）。外部仍从 `@choke/shared/battle/engine` 引入
- 养成接口：`apps/api/src/routes/progression.ts` 只注册路由，具体在 `routes/progression-parts/`（`growth` 升级和经验池、`fuse` 吞噬和命座、`dismantle-recycle` 分解和回收、`reroll-skill` 洗技能、`shared` 公共函数）

## 产品约束（改界面或加功能前先对一下）

- 每个系统要么给玩家更多选择，要么就不该存在。不用时间换奖励，不用卡点换留存，局外养成不拉开数值
- 已永久取消，不要为它们做界面或接口：体力、阀门、进阶材料、材料副本、挂机包、日常周常月常任务、经验乐谱和喂养。清单见 `Design/前端不用做的界面（已取消的功能）v0.1.md`
- 稀有度共 7 档，前端一律写全称
- 浅色和深色两套主题都要完整，远征和战斗也要跟随；拟物桌面要能切换成普通（扁平）模式；手机宽度要能玩
- 不要照搬 shadcn：项目有自建的 `bk-` 样式体系，`components.json` 是遗留
- 品牌名写作 `Choke!`（保留感叹号）。标识资产在 `Design/brand/`

## 其他

- 不提交：`.env`、`dist/`、`node_modules/`、`data/`、`apps/api/.data/`、`tools/sfx-library/`、本地截图和 `.playwright-mcp/`
- `apps/api/data/choke-cards.json`（全量卡池）不在 git 里；仓库只带 7 张示例卡（`pnpm import:sample`）
