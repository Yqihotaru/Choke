import {
  useCallback,
  useEffect,
  useRef,
  type CSSProperties,
  type FocusEvent,
  type PointerEvent,
} from "react"
import { LuArrowUpRight, LuChevronRight, LuLock } from "react-icons/lu"

import { MARKET_ENABLED, PLANTATION_ENABLED } from "@choke/shared/feature-flags"
import { unlockLevelOf } from "@choke/shared/unlocks"

import { useFlat } from "@/flat/context"
import { NavEntry, useBadges, type Badge } from "@/flat/Nav"
import { NAV_ICONS } from "@/flat/nav-icons"
import { MORE_ITEMS, type NavItem } from "@/flat/nav-items"
import { WbHead, WbWatermark } from "@/flat/ui/Workbench"
import {
  clearWorkbenchTint,
  setWorkbenchTint,
} from "@/flat/ui/WorkbenchAmbient"
import { WB_THEMES, WB_TINT } from "@/flat/ui/workbenchThemes"
import { useT, type MessageKey } from "@/i18n/messages"
import { featureLockHint, featureLockTag } from "@/tutorial/unlocks"

import "./more.css"

/** 悬停意图：指针在一块磁贴上停稳这么久才染色，扫过去不闪 */
const TINT_IN_MS = 60
/** 离开网格 / 焦点移走后这么久恢复默认品牌粉 + 青 */
const TINT_OUT_MS = 120

interface MoreGroupDef {
  id: "daily" | "trade" | "other"
  titleKey: MessageKey
  ids: readonly string[]
  /** lg：3 列大磁贴；sm：紧凑磁贴 */
  size: "lg" | "sm"
  /** 进场编排里的槽位：每日先落（main），其余从下面浮上来（aux） */
  slot: "main" | "aux"
}

/**
 * 三组主次：每日高频放最上面做大磁贴，交易与收藏、其他做紧凑磁贴。
 * 只在这里分组，不动 nav-items 的 MORE_ITEMS 顺序（底部导航等处在用）
 */
const GROUP_DEFS: readonly MoreGroupDef[] = [
  {
    id: "daily",
    titleKey: "more.group.daily",
    ids: ["supply", "quests", "achievements"],
    size: "lg",
    slot: "main",
  },
  {
    id: "trade",
    titleKey: "more.group.trade",
    ids: ["shop", ...(MARKET_ENABLED ? ["market"] : []), "backpack", "codex"],
    size: "sm",
    slot: "aux",
  },
  {
    id: "other",
    titleKey: "more.group.other",
    ids: ["chat", "plantation", "account", "desk"],
    size: "sm",
    slot: "aux",
  },
]

/** 按分组从 MORE_ITEMS 里取项；以后 MORE_ITEMS 新增了没归类的入口，一律兜底放进最后一组 */
function groupMoreItems(items: readonly NavItem[]) {
  const claimed = new Set(GROUP_DEFS.flatMap((group) => group.ids))
  const strays = items.filter((item) => !claimed.has(item.id))
  return GROUP_DEFS.map((group, index) => ({
    ...group,
    items: [
      ...group.ids.flatMap((id) => items.filter((item) => item.id === id)),
      ...(index === GROUP_DEFS.length - 1 ? strays : []),
    ],
  })).filter((group) => group.items.length > 0)
}

const MORE_GROUPS = groupMoreItems(MORE_ITEMS)

/**
 * 交互式氛围染色：指针停在（或键盘焦点落在）哪块磁贴上，壳层光晕就 520ms 流向那个功能的颜色，
 * 环境本身预告「你要去哪」。锁着的入口不染；离开网格恢复默认。不改 NavEntry（底部导航也在用），
 * 只在网格外层委托监听；卸载时清掉定时器和染色
 */
function useMoreTint() {
  const state = useRef({ id: null as string | null, timer: 0 })

  useEffect(() => {
    const current = state.current
    return () => {
      window.clearTimeout(current.timer)
      clearWorkbenchTint()
    }
  }, [])

  return useCallback((id: string | null, ms: number) => {
    const current = state.current
    // 同一块磁贴里移动会连发 pointerover：目标没变就不重排定时器，否则指针一直在动就永远染不上
    if (current.id === id) return
    current.id = id
    window.clearTimeout(current.timer)
    current.timer = window.setTimeout(() => {
      const glow = id ? WB_TINT[id] : undefined
      if (glow) setWorkbenchTint({ route: "more", ...glow })
      else clearWorkbenchTint()
    }, ms)
  }, [])
}

/** 事件落在哪块磁贴上：返回它的入口 id；锁着的返回 null（不染色）；不在磁贴上返回 undefined */
function entryOf(target: EventTarget | null) {
  const entry = target instanceof Element ? target.closest(".more-entry") : null
  if (!entry) return undefined
  if (entry.hasAttribute("data-locked")) return null
  return (
    entry.querySelector<HTMLElement>("[data-more-id]")?.dataset.moreId ?? null
  )
}

/**
 * 「更多」：窄屏底部标签放不下的入口都在这里；宽屏从地址也能进来。远征工作台版：
 * 每日 / 交易与收藏 / 其他三组，组头是发光斜杠区头，页底右侧巨幅水印 MORE。
 * 页名在顶栏的斜杠面包屑里，这里不再放大标题。每格一个模块：主题色图标座、名字、角标；
 * 锁着的写还差什么（等级锁再给一条等级进度），整页跳走的（种植园、账号、拟物桌面）箭头朝右上
 */
export function MorePage() {
  const t = useT()
  const { user } = useFlat()
  const isAdmin = !!user?.isAdmin
  const badges = useBadges()
  const tint = useMoreTint()

  const onPointerOver = (event: PointerEvent<HTMLDivElement>) => {
    const id = entryOf(event.target)
    // 停在磁贴之间的缝里：保持当前颜色，等真正离开网格再恢复
    if (id === undefined) return
    tint(id, id ? TINT_IN_MS : TINT_OUT_MS)
  }
  const onFocus = (event: FocusEvent<HTMLDivElement>) => {
    const id = entryOf(event.target)
    if (id !== undefined) tint(id, id ? TINT_IN_MS : TINT_OUT_MS)
  }
  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    // 焦点还在网格里（Tab 到下一块）：交给下一块的 focus 处理
    if (
      event.relatedTarget instanceof Node &&
      event.currentTarget.contains(event.relatedTarget)
    )
      return
    tint(null, TINT_OUT_MS)
  }

  return (
    <section
      className="arc-page wb-page more-page"
      data-wb="more"
      aria-label={t("nav.more")}
    >
      <div
        className="more-board"
        onPointerOver={onPointerOver}
        onPointerLeave={() => tint(null, TINT_OUT_MS)}
        onFocus={onFocus}
        onBlur={onBlur}
      >
        {MORE_GROUPS.map((group, index) => {
          const visibleItems = group.items.filter((item) => (PLANTATION_ENABLED && isAdmin) || item.id !== "plantation")
          if (visibleItems.length === 0) return null
          return (
            <section
              key={group.id}
              className={`more-group more-group--${group.size} more-group--${group.id}`}
              data-wb-slot={group.slot}
              aria-labelledby={`more-group-${group.id}`}
              // 组内磁贴错峰：每组比上一组晚 80ms 开始浮起
              style={{ "--more-at": `${140 + index * 80}ms` } as CSSProperties}
            >
              <WbHead id={`more-group-${group.id}`} title={t(group.titleKey)} />
              <div className="more-grid">
                {visibleItems.map((item) => (
                  <MoreEntry key={item.id} item={item} badge={badges[item.id]} />
                ))}
              </div>
            </section>
          )
        })}
        <WbWatermark text={WB_THEMES.more.watermark} />
      </div>
    </section>
  )
}

function MoreEntry({ item, badge }: { item: NavItem; badge?: Badge }) {
  const { progress } = useFlat()
  const t = useT()
  const lock = item.feature ? featureLockHint(item.feature, progress) : null
  const lockTag =
    lock && item.feature ? featureLockTag(item.feature, progress) : null
  const need = lock && item.feature ? unlockLevelOf(item.feature) : 0
  const levelGap = need > progress.level
  const Icon = NAV_ICONS[item.id]
  const ready = !lock && badge?.good
  // 主题色按模块 id 写在 more.css 里（more-entry--supply 这样），和顶栏面包屑的颜色对得上
  const className = [
    "arc-panel arc-panel--interactive more-entry",
    `more-entry--${item.id}`,
    item.id === "desk" && "fl-desk-link",
    ready && "arc-panel--accent",
  ]
    .filter(Boolean)
    .join(" ")
  return (
    <NavEntry item={item} className={className}>
      {/* data-more-id：给网格外层的悬停染色认磁贴用（NavEntry 只收 className） */}
      <span className="more-entry__seat" data-more-id={item.id} aria-hidden>
        {Icon && <Icon />}
      </span>
      <span className="more-entry__text">
        <span className="more-entry__head">
          <b>{t(item.labelKey)}</b>
          {lockTag ? (
            <span className="arc-pill arc-pill--purple more-entry__tag">
              <LuLock aria-hidden />
              {lockTag}
            </span>
          ) : (
            badge && (
              <span
                className={
                  badge.alert
                    ? "arc-seg__badge arc-seg__badge--alert"
                    : badge.good
                      ? "arc-seg__badge arc-seg__badge--good"
                      : "arc-seg__badge"
                }
              >
                {badge.text}
              </span>
            )
          )}
        </span>
        {lock && <span className="more-entry__hint">{lock}</span>}
        {levelGap && (
          // 只是给眼睛看的等级进度，文字上一行已经写了解锁条件；进场时从 0 长到实际值
          <span
            className="arc-meter arc-meter--purple more-entry__meter"
            aria-hidden
            style={
              {
                "--meter": `${(progress.level / need) * 100}%`,
              } as CSSProperties
            }
          >
            <span className="arc-meter__fill wb-meter-grow" />
          </span>
        )}
      </span>
      {item.route ? (
        <LuChevronRight className="more-entry__go" aria-hidden />
      ) : (
        <LuArrowUpRight className="more-entry__go" aria-hidden />
      )}
    </NavEntry>
  )
}
