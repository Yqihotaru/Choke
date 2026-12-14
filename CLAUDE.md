# CLAUDE.md

项目说明、目录和联动规则见 `AGENTS.md`，这里只固化验证规范。快速验证的原理、各场景耗时和限制见 `Design/测试说明 v0.1.md` 第 1 节。

## 验证规范

验证分两档：

| 档位 | 命令 | 什么时候用 | 耗时 |
|---|---|---|---|
| 快速验证 | `pnpm check:fast` | 每次改完代码自测 | 几秒到半分钟，看改动波及面 |
| 完整验证 | `pnpm check:full`（全部测试 + 构建） | 用户明确要求，或最终合并 PR 前 | 约 2 分钟 |

**AI 改完代码自测时，默认只允许运行 `pnpm check:fast`。** 只有用户明确要求，或准备最终合并 PR 时，才可以跑完整验证（`pnpm check:full`、`pnpm test`、`pnpm test:pg`、`pnpm build`、`pnpm test:browser`）。

`pnpm check:fast` 做的事：

- 类型检查：按改动位置只跑受影响的子项目（前端 / api），走 tsc 增量缓存
- lint：只查改动的 `.ts/.tsx`，带 eslint 缓存
- 测试：从改动文件沿 import 往回找，只跑会用到它们的测试；内容校验和技能总表检查一律跑

常用参数：`--list`（只列计划不执行）、`--base master`（连同当前分支相对 master 的提交一起算）、`--no-test`、`--no-db`。

几点说明：

- 纯文档、设计稿的改动不需要跑任何验证。
- 如果快速验证提示"波及的数据库测试过多，已跳过"，说明动了公共底层。这时按需跑 `pnpm test:db`，并在回复里说明。
- 动了战斗引擎、技能或 `content/encounters|enemies` 时，快速验证会自动带上 `battle`；基准变化的处理见 `AGENTS.md`。
- 动了数据库迁移或查询，需要 `pnpm test:pg` 时先问用户，不要默认跑。
