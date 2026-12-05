import { BattlePage } from "@/battle/BattlePage"

/**
 * 战斗预览（仅开发模式，路由 /battle-lab）。
 * 和正式的 /battle 是同一个页面，只是一进来就开着战斗测试：可以选所有遭遇（含没上架的），不发奖励、不记弱点发现。
 * 正式版打包时 App.tsx 不挂这个路由。
 */
export function BattleLab() {
  return <BattlePage labPreview />
}
