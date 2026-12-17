import { useEffect, useRef } from "react"

import { showAchievementToast } from "@/components/achievement-toast/store"
import { bindReturnResult } from "@/desk/panels/player/bind-return"
import { getLocale } from "@/i18n/locale"
import { lockReason, type FeatureId } from "@choke/shared/unlocks"

import { useProgressSynced, useTutorialProgress } from "./store"
import type { PlayerProgress } from "./types"
import { featureLabel } from "./unlocks"

/**
 * 解锁提示：对比进度变化前后各功能的锁，新开放的功能弹一条「功能解锁」通知（全局成就通知条的 unlock 样式）。
 * 只在两个时刻报：走完新手引导（毕业 / 跳过）、绑上 osu! 账号。
 * 其余变化（加载、换账号、引导中途提前开放的远征）只更新基线，不报。
 * 扁平界面毕业时，新入口已经列在毕业总结卡上（GraduationSummary），通知条只留一句话、不列名字。
 */

/** 会报的功能，按报的顺序排；第一个就是点通知要去的地方。桌面专属的物件（邀请函、发牌按钮）不报 */
const ANNOUNCED: readonly FeatureId[] = [
  "backpack",
  "codex",
  "quests",
  "dismantle",
  "fuse",
  "foil",
  "npc-recycle",
  "difficulty",
  "season",
  "market",
  "chat",
]

/** 拟物桌面上另外报的物件（扁平没有这个入口） */
const DESK_EXTRA: readonly FeatureId[] = ["invite"]

/** 名字最多列几个，多了写「等 N 项」 */
const NAME_LIMIT = 3

type Snapshot = Pick<
  PlayerProgress,
  "level" | "tutorialDone" | "tutorialStep" | "linkedAccount"
>

function openSet(
  progress: Snapshot,
  features: readonly FeatureId[]
): Set<FeatureId> {
  return new Set(
    features.filter(
      (id) =>
        lockReason(id, {
          level: progress.level,
          tutorialDone: progress.tutorialDone,
          tutorialStep: progress.tutorialStep,
          linkedAccount: progress.linkedAccount,
        }) === null
    )
  )
}

/** 授权回来绑上了：这次页面加载里只报一次（StrictMode、桌面扁平各挂一份都不重复） */
let linkAnnounced = false
function takeLinkAnnouncement(): boolean {
  if (linkAnnounced || bindReturnResult() !== "linked") return false
  linkAnnounced = true
  return true
}

interface Baseline {
  owner: string
  done: boolean
  linked: boolean
  open: Set<FeatureId>
}

function announce(
  features: FeatureId[],
  moment: "graduate" | "link",
  onOpen?: (feature: FeatureId) => void,
  /** 只说一句、不列名字（扁平界面毕业） */
  brief = false
) {
  const zh = getLocale() === "zh"
  if (brief) {
    // 小字沿用「功能解锁」，正文一句话
    showAchievementToast({
      kind: "unlock",
      name: zh
        ? "新手引导完成，新功能都已解锁"
        : "Tutorial complete, new features unlocked",
    })
    return
  }
  const names = features.map(featureLabel)
  const shown = names.slice(0, NAME_LIMIT).join(zh ? "、" : ", ")
  const rest = names.length > NAME_LIMIT
  const first = features[0]!
  showAchievementToast({
    kind: "unlock",
    label:
      moment === "graduate"
        ? zh
          ? "新手引导完成 · 功能解锁"
          : "Tutorial complete · Features unlocked"
        : zh
          ? "已绑定 osu! · 功能解锁"
          : "osu! linked · Features unlocked",
    name: rest
      ? zh
        ? `${shown} 等 ${names.length} 项`
        : `${shown} +${names.length - NAME_LIMIT}`
      : shown,
    onOpen: onOpen ? () => onOpen(first) : undefined,
  })
}

/**
 * 挂在扁平外壳和拟物桌面上。onOpen：点通知时去哪（扁平跳到对应页面）；不传只是收起通知。
 * desk：桌面上把邀请函也算进去。
 */
export function useUnlockToasts(
  userId: string | null,
  {
    onOpen,
    desk = false,
  }: { onOpen?: (feature: FeatureId) => void; desk?: boolean } = {}
) {
  const progress = useTutorialProgress(userId)
  const synced = useProgressSynced(userId)
  const baseline = useRef<Baseline | null>(null)
  const onOpenRef = useRef(onOpen)
  useEffect(() => {
    onOpenRef.current = onOpen
  })

  useEffect(() => {
    // 还没拿到服务端进度（只有本机缓存）时不算数，免得把加载当成解锁
    if (!userId || !synced) {
      baseline.current = null
      return
    }
    const features = desk ? [...ANNOUNCED, ...DESK_EXTRA] : ANNOUNCED
    const open = openSet(progress, features)
    if (baseline.current?.owner !== userId) {
      // 第一份服务端进度只当基线；刚从 osu! 授权回来的，按「绑定前」当基线，让市场、聊天报一次
      const justLinked = progress.linkedAccount && takeLinkAnnouncement()
      baseline.current = justLinked
        ? {
            owner: userId,
            done: progress.tutorialDone,
            linked: false,
            open: openSet({ ...progress, linkedAccount: false }, features),
          }
        : {
            owner: userId,
            done: progress.tutorialDone,
            linked: progress.linkedAccount,
            open,
          }
      if (!justLinked) return
    }
    const base = baseline.current
    const graduated = !base.done && progress.tutorialDone
    const linked = !base.linked && progress.linkedAccount
    if (graduated || linked) {
      const fresh = features.filter((id) => open.has(id) && !base.open.has(id))
      if (fresh.length > 0) {
        // 扁平界面毕业：总结卡已经列了入口，通知条不再带跳转，只说一句
        const brief = graduated && !desk
        announce(
          fresh,
          graduated ? "graduate" : "link",
          onOpenRef.current && !brief
            ? (feature) => onOpenRef.current?.(feature)
            : undefined,
          brief
        )
      }
    }
    baseline.current = {
      owner: userId,
      done: progress.tutorialDone,
      linked: progress.linkedAccount,
      open,
    }
  }, [userId, synced, progress, desk])
}
