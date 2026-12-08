# PP 种植园数值配置 v0.1

> 状态：已落地。数值、作物、鞭子台词集中在 `content/plantation.json`；模组效果暂留代码，等待确认。

## 一、配置位置

| 内容 | 位置 |
| --- | --- |
| 田块、打工、鞭子、偷菜、被咬、在线、签名、拦截率上限、稀有度表、作物表、鞭子台词 | `content/plantation.json` |
| 校验（格式 + 交叉检查，如开垦价格与槽位对得上、作物至少一种） | `packages/shared/src/plantation-content.ts` |
| 派生常量与计算（导出名不变） | `packages/shared/src/plantation.ts` |
| 服务端文件清单 | `apps/api/src/content.ts`（`plantation.json` 必须存在，否则拒绝启动） |

前后端共用 `@choke/shared/plantation`，改 JSON 后前后端一起生效。改完跑 `pnpm content:check`，它会打印作物数量并校验格式。

改数值不需要改代码，但仍需重新部署（没有后台热更新）。

## 二、模组效果（待确认）

模组效果目前写死在 `packages/shared/src/plantation.ts` 的 `MOD_*` 常量里，没有放进 JSON：

| 模组 | 效果 | 当前数值 |
| --- | --- | --- |
| DT / NC | 加速 | +8% |
| HR | 产量 | +10% |
| HD | 看门狗拦截率 | +12% |

这些数值需要你定夺是否合适。确认后，可以把它们加进 `content/plantation.json`（例如新增 `mods` 段），并让界面文案（如“HD 潜行模组额外 +12%”）也跟着读取。

## 三、尚未配置化的内容

- 界面里的功能文案（按钮、标题、提示语）仍直接写在组件里。
- 作物插画按作物 id 画在 `src/plantation/CropArt.tsx`，新增作物仍需补一套插画。
- 作物 id 在 `CropId` 类型中由 JSON 键推导；新增作物后，`CropArt` 的映射缺项会在类型检查时报错。
