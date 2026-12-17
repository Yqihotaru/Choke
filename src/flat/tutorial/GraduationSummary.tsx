import type { IconType } from "react-icons"
import {
  LuCombine,
  LuFlag,
  LuGauge,
  LuHammer,
  LuRecycle,
  LuSparkles,
} from "react-icons/lu"

import { useT, type MessageKey } from "@/i18n/messages"
import { featureLabel } from "@/tutorial/unlocks"
import {
  lockReason,
  type FeatureId,
  type UnlockContext,
} from "@choke/shared/unlocks"

import { NAV_ICONS } from "../nav-icons"
import { FLAT_ROUTES, type FlatRouteId } from "../router"
import type { FlatLine } from "./flat-script"

/**
 * 毕业总结卡的正文：一句话 + 这次新解锁的入口（图标加名字，点了直接去）+「继续第 1 章」。
 * 只列毕业那一刻才开放的功能；要绑 osu! 的（市场、聊天）没绑就不列，台词第二句提醒去绑。
 * 点任意入口或主按钮都算完成引导，由 GuideCard 打勾停一会儿再走（onLeave）。
 */

interface Entry {
  key: string
  feature: FeatureId
  route: FlatRouteId
  icon: IconType
  /** 不写就用功能名（content/unlocks.json） */
  labelKey?: MessageKey
}

/** 列出顺序：页面入口在前，卡册里的养成功能、远征档位在后 */
const ENTRIES: readonly Entry[] = [
  { key: "backpack", feature: "backpack", route: "backpack", icon: NAV_ICONS.backpack! },
  { key: "codex", feature: "codex", route: "codex", icon: NAV_ICONS.codex! },
  { key: "quests", feature: "quests", route: "quests", icon: NAV_ICONS.quests!, labelKey: "nav.quests" },
  // 成就页和任务同一个解锁条件
  {
    key: "achievements",
    feature: "quests",
    route: "achievements",
    icon: NAV_ICONS.achievements!,
    labelKey: "nav.achievements",
  },
  { key: "dismantle", feature: "dismantle", route: "album", icon: LuHammer },
  { key: "fuse", feature: "fuse", route: "album", icon: LuCombine },
  { key: "foil", feature: "foil", route: "album", icon: LuSparkles },
  { key: "npc-recycle", feature: "npc-recycle", route: "album", icon: LuRecycle },
  { key: "difficulty", feature: "difficulty", route: "expedition", icon: LuGauge },
  { key: "season", feature: "season", route: "expedition", icon: LuFlag },
  { key: "market", feature: "market", route: "market", icon: NAV_ICONS.market! },
  { key: "chat", feature: "chat", route: "chat", icon: NAV_ICONS.chat! },
]

/** 现在还锁着、毕业后就开放的入口 */
function graduationEntries(progress: UnlockContext): Entry[] {
  const after: UnlockContext = { ...progress, tutorialDone: true, tutorialStep: "done" }
  return ENTRIES.filter(
    (entry) =>
      lockReason(entry.feature, progress) !== null &&
      lockReason(entry.feature, after) === null
  )
}

export function GraduationSummary({
  lines,
  progress,
  leaving,
  onLeave,
}: {
  lines: readonly FlatLine[]
  progress: UnlockContext
  /** 已经点了，正在打勾 */
  leaving: boolean
  onLeave: (to: string) => void
}) {
  const t = useT()
  const entries = graduationEntries(progress)
  const [head, bindNote] = lines

  return (
    <>
      {head && (
        <p className="ftg-line" aria-live="polite">
          {head.text}
        </p>
      )}
      {entries.length > 0 && (
        <ul className="ftg-unlocks" aria-label="新解锁的入口">
          {entries.map((entry) => {
            const Icon = entry.icon
            return (
              <li key={entry.key}>
                <button
                  type="button"
                  className="ftg-unlock"
                  data-sfx="tab"
                  disabled={leaving}
                  onClick={() => onLeave(FLAT_ROUTES[entry.route])}
                >
                  <Icon aria-hidden />
                  <span>
                    {entry.labelKey
                      ? t(entry.labelKey)
                      : featureLabel(entry.feature)}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {bindNote && !progress.linkedAccount && (
        <p className="ftg-line">{bindNote.text}</p>
      )}
      <footer className="ftg-actions">
        <button
          type="button"
          className="arc-btn arc-btn--primary ftg-summary-go"
          data-sfx="tab"
          disabled={leaving}
          onClick={() => onLeave(FLAT_ROUTES.expedition)}
        >
          继续第 1 章
        </button>
      </footer>
    </>
  )
}
