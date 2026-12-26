import type { PanelId } from "@/desk/lib/panels"
import { getLocale } from "@/i18n/locale"
import { translate, type MessageKey } from "@/i18n/messages"
import { MARKET_ENABLED, PLANTATION_ENABLED } from "@choke/shared/feature-flags"
import {
  FEATURE_IDS,
  lockReason,
  unlockLevelOf as featureLevel,
  type FeatureId,
  type LockReason,
} from "@choke/shared/unlocks"

import { TUTORIAL_STEPS, type PlayerProgress, type TutorialStep } from "./types"

/** 非组件代码（桌面物件、导航角标）用：按当前界面语言取文案 */
const tr = (key: MessageKey, vars?: Record<string, string | number>) =>
  translate(getLocale(), key, vars)

/**
 * 桌面上会出现锁的模块：各物件 + 发牌按钮 + 邀请函。
 * 大多是 content/unlocks.json 里的功能；商店这类只在桌面上有、服务端不设门槛的，做完新手教程才摆出来
 * （任务公告板、商店小摊位）。
 */
export type ModuleId = PanelId | "button" | "invite" | "plantation"

const isFeature = (id: ModuleId): id is ModuleId & FeatureId =>
  (FEATURE_IDS as readonly string[]).includes(id)

/**
 * 解锁条件不在前端写：等级、是否要完成引导、是否要绑定 osu! 都在 content/unlocks.json，
 * 服务端校验用的是同一份。教程流程只负责把等级推到 2 / 3。
 */
export type UnlockProgress = Pick<PlayerProgress, "level" | "tutorialDone" | "tutorialStep" | "linkedAccount">

const contextOf = (progress: UnlockProgress) => ({
  level: progress.level,
  tutorialDone: progress.tutorialDone,
  tutorialStep: progress.tutorialStep,
  linkedAccount: progress.linkedAccount,
})

export function unlockLevelOf(id: ModuleId): number {
  return isFeature(id) ? featureLevel(id) : 1
}

/** 发牌按钮从教程第 2 步（gacha-entry）起就摆在桌上，教程要靠它发第一包；欢迎步骤里还没有 */
const DEAL_BUTTON_STEPS: readonly TutorialStep[] = TUTORIAL_STEPS.slice(
  TUTORIAL_STEPS.indexOf("gacha-entry"),
  TUTORIAL_STEPS.indexOf("done"),
)

function reasonOf(id: ModuleId, progress: UnlockProgress): LockReason | null {
  // 种植园一直开着，不挂等级和教程
  if (id === "plantation") return null
  if (id === "button" && DEAL_BUTTON_STEPS.includes(progress.tutorialStep)) return null
  if (isFeature(id)) return lockReason(id, contextOf(progress))
  return progress.tutorialDone ? null : { kind: "tutorial" }
}

/** 总开关关掉的系统：不管进度到哪都打不开 */
export const isModuleClosed = (id: ModuleId): boolean =>
  (id === "market" && !MARKET_ENABLED) ||
  (id === "plantation" && !PLANTATION_ENABLED)

export function isModuleUnlocked(id: ModuleId, progress: UnlockProgress): boolean {
  return !isModuleClosed(id) && reasonOf(id, progress) === null
}

/** 市场只差绑定 osu!（教程做完、等级够了）：能打开逛，买卖换成去绑定的引导 */
export function isMarketReadOnly(progress: UnlockProgress): boolean {
  return (
    !isModuleClosed("market") &&
    !isModuleUnlocked("market", progress) &&
    isModuleUnlocked("market", { ...progress, linkedAccount: true })
  )
}

/** 能不能打开这个面板：完整解锁，或市场的只读浏览。桌面物件、面板跳转、面板渲染都用这一个判定 */
export function canOpenModule(id: ModuleId, progress: UnlockProgress): boolean {
  return isModuleUnlocked(id, progress) || (id === "market" && isMarketReadOnly(progress))
}

/** 桌上物件封条上的短字：等级不够写 Lv.几，没绑定 osu! 写绑定，没做完教程写教程 */
export function lockBadgeOf(id: ModuleId, progress: UnlockProgress): string {
  if (isModuleClosed(id)) return tr("lock.closedTag")
  const reason = reasonOf(id, progress)
  switch (reason?.kind) {
    case "account":
      return tr("tutorial.lock.badge.account")
    case "tutorial":
      return tr("tutorial.lock.badge.tutorial")
    default:
      return tr("tutorial.lock.badge.level", { level: unlockLevelOf(id) })
  }
}

/** 桌面上是否画出这个物件；市场例外：永远画出，但呈锁定态 */
export function isModuleVisibleOnDesk(id: ModuleId, progress: UnlockProgress): boolean {
  if (id === "market") return true
  return isModuleUnlocked(id, progress)
}

export function lockHintOf(id: ModuleId, progress: UnlockProgress): string {
  if (isModuleClosed(id)) return tr("lock.closedTag")
  const need = unlockLevelOf(id)
  const reason = reasonOf(id, progress)
  switch (reason?.kind) {
    case "account":
      return tr("tutorial.lock.hint.account")
    case "tutorial":
      return progress.level < need
        ? tr("tutorial.lock.hint.tutorialLevel", { level: need })
        : tr("tutorial.lock.hint.tutorial")
    case "level":
      return tr("tutorial.lock.hint.levelGap", { level: need, gap: need - progress.level })
    default:
      return tr("tutorial.lock.hint.level", { level: need })
  }
}

/**
 * 任意功能的锁提示（包括融合、镀闪、分解和 NPC 回收）。
 * 解锁了返回 null；文案和服务端拒绝时给的是同一句。
 */
export function featureLockHint(id: FeatureId, progress: UnlockProgress): string | null {
  const reason = lockReason(id, contextOf(progress))
  if (!reason) return null
  const key = reason.kind === "account" ? "lock.account" : reason.kind === "tutorial" ? "lock.tutorial" : "lock.level"
  return tr(key, { name: featureLabel(id), level: reason.kind === "level" ? reason.level : 0 })
}

/** 功能的显示名（跟界面语言走），给解锁提示这类要列名字的地方用 */
export function featureLabel(id: FeatureId): string {
  return tr(FEATURE_NAME_KEY[id])
}

/** 功能名在词典里的 key；FeatureId 新增时这里会编译报错，提醒补词条 */
const FEATURE_NAME_KEY: Record<FeatureId, MessageKey> = {
  account: "tutorial.feature.account",
  about: "tutorial.feature.about",
  packs: "tutorial.feature.packs",
  album: "tutorial.feature.album",
  deck: "tutorial.feature.deck",
  battle: "tutorial.feature.battle",
  backpack: "tutorial.feature.backpack",
  codex: "tutorial.feature.codex",
  invite: "tutorial.feature.invite",
  button: "tutorial.feature.button",
  quests: "tutorial.feature.quests",
  market: "tutorial.feature.market",
  chat: "tutorial.feature.chat",
  dismantle: "tutorial.feature.dismantle",
  mainline: "tutorial.feature.mainline",
  fuse: "tutorial.feature.fuse",
  "npc-recycle": "tutorial.feature.npcRecycle",
  difficulty: "tutorial.feature.difficulty",
  foil: "tutorial.feature.foil",
  season: "tutorial.feature.season",
}

/** 锁的短标记，给放不下一句话的地方用（导航项的角标）。解锁了返回 null */
export function featureLockTag(id: FeatureId, progress: UnlockProgress): string | null {
  const reason = lockReason(id, contextOf(progress))
  switch (reason?.kind) {
    case "level":
      return `Lv.${reason.level}`
    case "account":
      return tr("tutorial.lock.tag.account")
    case "tutorial":
      return tr("tutorial.lock.tag.tutorial")
    default:
      return null
  }
}
