import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react"

import { DeskObject, type DealButtonState } from "@/desk/shell/DeskObject"
import { DeskDrawer, type DeskDrawerHandle } from "@/desk/shell/DeskDrawer"
import {
  DeskBook,
  PANEL_IDS,
  type DeskBookHandle,
  type PanelId,
} from "@/desk/shell/DeskBook"
import { DragGhost } from "@/desk/shell/DragGhost"
import {
  ApiError,
  claimTutorialPack,
  fetchUserCards,
  onboard,
  openPack,
  returnPack as apiReturnPack,
  takePack,
  toFace,
  type OpenPackResult,
} from "@/desk/session/api"
import {
  DECK_ASSIGN_EVENT,
  GACHA_OPEN_EVENT,
  CARD_POINTER_DROP_EVENT,
  type CardPointerDrop,
  type GachaOpenDetail,
  toDeskCard,
} from "@/desk/lib/drag"
import { emitDeskData, emitDeskHover, onDeskData } from "@/desk/session/events"
import { useDeskSession } from "@/desk/session/useDeskSession"
import { hasBindReturn } from "@/desk/panels/player/bind-return"
import { MailBox } from "@/desk/panels/mail/MailBox"
import { LedgerBox } from "@/desk/panels/player/LedgerBox"
import { InviteLetter } from "@/desk/panels/invite/InviteLetter"
import { INVITE_OPEN_EVENT, readInviteStowed, saveInviteStowed } from "@/desk/lib/invite"
import { OBJECT_META, type DeskObjectId } from "@/desk/lib/objects"
import {
  emitTutorialEvent,
  TUTORIAL_CLOSE_BOOK_EVENT,
  TUTORIAL_ENSURE_STARTER_EVENT,
} from "@/tutorial/events"
import { useTutorialProgress } from "@/tutorial/store"
import { TutorialOverlay } from "@/tutorial/TutorialOverlay"
import {
  isModuleUnlocked,
  isModuleVisibleOnDesk,
  lockBadgeOf,
  lockHintOf,
} from "@/tutorial/unlocks"
import { POOL_META } from "@/desk/lib/rarity"
import { useGameConfig } from "@/desk/session/useGameConfig"
import { DEFAULT_SKIN } from "@/desk/lib/skins"
import { publishDeskCardIds } from "@/desk/session/presence"
import { cardsToItems, ITEM_SIZE, newId, sizeOf, useDesk } from "@/desk/session/store"
import type { CardData, DeskItem, PackPool } from "@/desk/lib/types"
import { DeskCard, DeskPack, LevelMeter } from "@/desk/shell/DeskBits"
import { GiSpeaker, GiSpeakerOff } from "react-icons/gi"

import { getSfxVolume, playSfx, setSfxVolume } from "@/audio/sfx"
import { useTheme } from "@/components/theme-provider"
import { UI_SCALE_STEPS, useUiScale } from "@/desk/lib/ui-scale"
import { FLAT_ROUTES } from "@/flat/router"
import {
  POOL_KEY,
  SERVER_POOL,
  acceptsDrop,
  readSavedPool,
  tiltOf,
  type FlightSlot,
  type FlightSource,
} from "@/desk/lib/desk-page-model"
import { PackOpener, type OriginRect } from "@/desk/opening/PackOpener"
import { resolvePulledCards } from "@/desk/opening/cards"
import "@/desk/desk.css"
import "@/desk/light.css"

type ToastKind = "info" | "success" | "error"

/** 第一次拖动桌面卡牌时提示一句「拖到卡册可以收回」，本机只提示一次 */
const CARD_BACK_HINT_KEY = "choke.hint.cardToAlbum"

interface PackReturnResult {
  ok: boolean
  data?: { pool: string; packs: Record<string, number> }
  error?: { code?: string }
}

export function DeskPage() {
  const { items, move, front, spawn, remove, reset, stow, unstow, refreshFaces } = useDesk()
  const { resolvedTheme, setTheme } = useTheme()
  const { step: uiStep, setStep: setUiStep } = useUiScale()
  const stageRef = useRef<HTMLDivElement>(null)
  const [stageSize, setStageSize] = useState({ w: 1200, h: 700 })
  const [lifted, setLifted] = useState<{
    item: DeskItem
    grab: { u: number; v: number }
  } | null>(null)
  const liftPointer = useRef({ x: 0, y: 0 })
  const [settling, setSettling] = useState<string | null>(null)
  /** key 区分每次开包；x/y 是开完后卡片落桌的位置（桌面卡包原位，抽卡面板用桌面中央） */
  const [opening, setOpening] = useState<{
    key: string
    x: number
    y: number
    /** null = 还没撕开，服务端请求尚未发出 */
    cards: CardData[] | null
    pool: PackPool
    rect?: OriginRect
    /** 撕开后调用：请求服务端并返回这包的卡；返回 null 表示静默关闭，抛出则提示后关闭。已有卡的（继续开包）不需要 */
    request?: () => Promise<CardData[] | null>
  } | null>(null)
  const [pool, setPool] = useState<PackPool>(readSavedPool)
  const config = useGameConfig()
  const packSize = config?.packSize ?? 5
  const [pressing, setPressing] = useState(false)
  const pressingRef = useRef(false)
  const pressHandled = useRef(false)
  const [pressId, setPressId] = useState(0)
  /** 按压动画结束后，请求仍可能进行中；继续拦住重复 /take。 */
  const dealBusy = useRef(false)
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const [collecting, setCollecting] = useState<{
    id: string
    left: number
    top: number
    viewportLeft: number
    viewportTop: number
    toLeft: number
    toTop: number
    scale: number
    fade: boolean
    transform: string
    transformOrigin: string
  } | null>(null)
  const collectionRef = useRef<HTMLDivElement>(null)
  /** 正在飞的那一件的收尾函数；新的飞行开始时先让上一件落定 */
  const flightDone = useRef<(() => void) | null>(null)
  /** 卡包正飞过来、翻盖先掀开等着的物件 */
  const [awaiting, setAwaiting] = useState<DeskObjectId | null>(null)
  /** 刚接住东西、正在回弹的物件 */
  const [receiving, setReceiving] = useState<DeskObjectId | null>(null)
  const receiveTimer = useRef<number | null>(null)
  const [quickTargets, setQuickTargets] = useState<Record<
    string,
    { dx: number; dy: number; index: number }
  > | null>(null)
  const [toast, setToast] = useState<{ text: string; kind: ToastKind } | null>(
    null
  )
  /** 重置桌面要点两下：第一下进入确认，几秒没点第二下就算了 */
  const [confirmReset, setConfirmReset] = useState(false)
  const [sfxVolume, setSfxVolumeState] = useState(getSfxVolume)
  /** 静音前的音量，取消静音时恢复到它 */
  const unmutedVolume = useRef(getSfxVolume() || 0.8)
  useEffect(() => {
    if (!confirmReset) return
    const timer = window.setTimeout(() => setConfirmReset(false), 4000)
    return () => window.clearTimeout(timer)
  }, [confirmReset])
  const {
    user,
    userReady,
    packState,
    setPackState,
    refreshUser,
    refreshPacks,
    logout,
  } = useDeskSession()
  const progress = useTutorialProgress(user?.id ?? null)
  const [book, setBook] = useState<{
    panel: PanelId
    origin: { x: number; y: number } | null
  } | null>(() => {
    // 从 osu! 绑定授权回来：直接翻开账号面板（二选一或结果提示在里面）
    if (hasBindReturn()) return { panel: "account", origin: null }
    const query = new URLSearchParams(window.location.search).get(
      "panel"
    ) as PanelId | null
    return query && PANEL_IDS.includes(query)
      ? { panel: query, origin: null }
      : null
  })
  const bookRef = useRef<DeskBookHandle>(null)
  const drawerRef = useRef<DeskDrawerHandle>(null)
  /** 抽屉里留给邀请函的位置；信收没收着由桌面持有，重置桌面时一起放回来 */
  const [inviteSlot, setInviteSlot] = useState<HTMLDivElement | null>(null)
  const [inviteStowed, setInviteStowed] = useState(readInviteStowed)
  const stowInvite = useCallback((stowed: boolean) => {
    saveInviteStowed(stowed)
    setInviteStowed(stowed)
  }, [])
  const collectTimer = useRef<number | null>(null)
  const quickTimer = useRef<number | null>(null)
  const toastTimer = useRef<number | null>(null)
  const settleTimer = useRef<number | null>(null)
  const openingBusy = useRef(false)
  const userIdRef = useRef(user?.id)
  const starterGrant = useRef<Promise<void> | null>(null)
  useLayoutEffect(() => {
    userIdRef.current = user?.id
  }, [user?.id])
  useEffect(() => {
    localStorage.setItem(POOL_KEY, pool)
  }, [pool])

  // 背包里点「打开邀请函」：先合上书，让信封从桌面底边弹上来时看得见
  useEffect(() => {
    const handler = () => bookRef.current?.close()
    window.addEventListener(INVITE_OPEN_EVENT, handler)
    return () => window.removeEventListener(INVITE_OPEN_EVENT, handler)
  }, [])

  // 抽卡面板开出卡：合上书，卡包从面板里的卡包图长出来，走和桌面卡包一样的开包动画
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<GachaOpenDetail>).detail
      const { pool, rect, userId } = detail
      if (userId !== userIdRef.current || openingBusy.current) {
        event.preventDefault()
        return
      }
      openingBusy.current = true
      bookRef.current?.close()
      setOpening({
        key: newId("gacha"),
        x: 0.45,
        y: 0.3,
        cards: null,
        pool,
        rect,
        request: async () => {
          const pulled = await detail.open()
          if (pulled.packs) setPackState({ userId, data: pulled.packs })
          emitDeskData("packs")
          return pulled.faces.map((face) => toDeskCard(face, face.userCardId))
        },
      })
    }
    window.addEventListener(GACHA_OPEN_EVENT, handler)
    return () => window.removeEventListener(GACHA_OPEN_EVENT, handler)
  }, [setPackState])

  const onInviteClaimed = useCallback(() => {
    refreshUser()
    emitDeskData("packs")
  }, [refreshUser])

  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      setStageSize({ w: entry.contentRect.width, h: entry.contentRect.height })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    return () => {
      for (const timer of [
        collectTimer,
        quickTimer,
        toastTimer,
        settleTimer,
        receiveTimer,
      ]) {
        if (timer.current) window.clearTimeout(timer.current)
      }
    }
  }, [])

  /** kind 不传：只显示，不出声（开包流程自己管音效）；错误多停一会儿，读得完 */
  const showToast = useCallback((text: string, kind?: ToastKind) => {
    setToast({ text, kind: kind ?? "info" })
    if (kind) playSfx(kind === "error" ? "error" : kind === "success" ? "success" : "tick")
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), kind === "error" ? 4000 : 1600)
  }, [])

  /**
   * 教程开场确认新手礼包：
   * - osu! 新号走 /auth/onboard
   * - 已领过礼包但 0 普通包的老玩家走 /auth/tutorial-pack
   * - 同一个页面里的并发调用共享同一个 Promise，避免重复发奖
   */
  const ensureStarter = useCallback(() => {
    if (!user) return undefined
    if (starterGrant.current) return starterGrant.current

    const task = (async () => {
      if (!user.onboarded) {
        try {
          await onboard()
        } catch (reason) {
          showToast(
            reason instanceof Error ? reason.message : "新手礼包领取失败，请刷新重试",
            "error"
          )
        }
      }

      try {
        const payload = await claimTutorialPack()
        if (payload?.granted) showToast("已补发 1 个新手卡包")
      } catch {
        // 老玩家补包失败不阻塞教程；抽卡面板会显示“领取新手卡包”重试
      }

      refreshUser()
      refreshPacks()
      emitDeskData("packs")
    })().finally(() => {
      starterGrant.current = null
    })

    starterGrant.current = task
    return task
  }, [user, refreshPacks, refreshUser, showToast])

  const finishTutorial = useCallback(
    (reason: "complete" | "skip") => {
      bookRef.current?.close()
      void ensureStarter()
      showToast(
        reason === "skip"
          ? "已跳过教程 · 等级补到 Lv.3"
          : "新手教程完成 · 背包、图鉴、邀请函已解锁"
      )
    },
    [ensureStarter, showToast]
  )

  useEffect(() => {
    const handler = () => void ensureStarter()
    window.addEventListener(TUTORIAL_ENSURE_STARTER_EVENT, handler)
    return () =>
      window.removeEventListener(TUTORIAL_ENSURE_STARTER_EVENT, handler)
  }, [ensureStarter])

  useEffect(() => {
    const handler = () => bookRef.current?.close()
    window.addEventListener(TUTORIAL_CLOSE_BOOK_EVENT, handler)
    return () => window.removeEventListener(TUTORIAL_CLOSE_BOOK_EVENT, handler)
  }, [])

  // 只在当前步骤需要时，把收进抽屉的目标放回桌面
  useEffect(() => {
    if (progress.tutorialDone || progress.tutorialStep === "idle") return
    const needed: Record<string, DeskObjectId> = {
      "gacha-entry": "packs",
      "gacha-open": "packs",
      album: "album",
      "album-view": "album",
      deck: "deck",
      "deck-view": "deck",
      "deck-review": "deck",
    }
    const id = needed[progress.tutorialStep]
    if (!id) return
    const item = items.find((entry) => entry.object === id && entry.stowed)
    if (item) {
      unstow(item.id, OBJECT_META[id].x, OBJECT_META[id].y)
    }
  }, [progress.tutorialStep, progress.tutorialDone, items, unstow])

  const itemsRef = useRef(items)
  useEffect(() => {
    itemsRef.current = items
  }, [items])

  const userId = user?.id
  useEffect(() => {
    if (!userId) return
    const ids = [...new Set(itemsRef.current.flatMap((item) =>
      item.kind === "card" && typeof item.card?.userCardId === "number" ? [item.card.userCardId] : []
    ))]
    if (!ids.length) return
    const controller = new AbortController()
    const chunks: number[][] = []
    for (let i = 0; i < ids.length; i += 60) chunks.push(ids.slice(i, i + 60))
    Promise.all(chunks.map((chunk) => fetchUserCards(userId, { ids: chunk, limit: 60, signal: controller.signal })))
      .then((pages) => {
        if (controller.signal.aborted) return
        refreshFaces(new Map(pages.flatMap((page) => page.rows.map((row) => [row.userCardId, toFace(row)] as const))))
      })
      .catch(() => {
        if (!controller.signal.aborted) showToast("桌面卡牌刷新失败，请刷新重试", "error")
      })
    return () => controller.abort()
  }, [userId, refreshFaces, showToast])

  useEffect(() => {
    const ids = items.flatMap((item) =>
      item.kind === "card" && typeof item.card?.userCardId === "number"
        ? [item.card.userCardId]
        : []
    )
    publishDeskCardIds(ids)
  }, [items])

  const spawnCards = useCallback(
    (cards: CardData[], clientX?: number, clientY?: number) => {
      if (!cards.length) return
      const stage = stageRef.current
      if (!stage) return
      const existing = new Set(
        itemsRef.current.flatMap((item) =>
          item.kind === "card" && typeof item.card?.userCardId === "number"
            ? [item.card.userCardId]
            : []
        )
      )
      const fresh = cards.filter(
        (card) => card.userCardId == null || !existing.has(card.userCardId)
      )
      if (fresh.length === 0) return
      const rect = stage.getBoundingClientRect()
      const size = ITEM_SIZE.card
      const originX = clientX == null ? rect.width * 0.5 : clientX - rect.left
      const originY = clientY == null ? rect.height * 0.42 : clientY - rect.top
      const step = 0.06
      const startX =
        (originX - size.w / 2 - ((fresh.length - 1) * step * rect.width) / 2) /
        rect.width
      const topZ = Math.max(0, ...itemsRef.current.map((item) => item.z)) + 1
      const next = fresh.map((card, index) => {
        const x = Math.min(
          Math.max(startX + index * step, 0.02),
          0.98 - size.w / rect.width
        )
        const y = Math.min(
          Math.max(
            (originY - size.h / 2) / rect.height + (index % 2) * 0.012,
            0.02
          ),
          0.98 - size.h / rect.height
        )
        return {
          id: newId("card"),
          kind: "card" as const,
          x,
          y,
          z: topZ + index,
          card,
        }
      })
      spawn(next)
    },
    [spawn]
  )

  useEffect(() => {
    return onDeskData<CardData[]>("cards", (cards) => {
      if (!Array.isArray(cards) || cards.length === 0) return
      spawnCards(cards)
      showToast(`已发到桌面 ×${cards.length}`)
    })
  }, [spawnCards, showToast])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const onDrop = (event: Event) => {
      if (event.defaultPrevented || event.target !== stage) return
      const { payload, x, y } = (event as CustomEvent<CardPointerDrop>).detail
      if (!payload.card) return
      event.preventDefault()
      spawnCards([payload.card], x, y)
      showToast(`${payload.card.name} · 已放到桌面`)
    }
    stage.addEventListener(CARD_POINTER_DROP_EVENT, onDrop)
    return () => stage.removeEventListener(CARD_POINTER_DROP_EVENT, onDrop)
  }, [spawnCards, showToast])

  // 收进抽屉的物件不在桌上：飞向它们的东西改落进抽屉
  const album = items.find((it) => it.object === "album" && !it.stowed)
  const backpack = items.find((it) => it.object === "backpack" && !it.stowed)

  /** 卡册 / 纸盒收在抽屉里时的落点：抽屉开着是它那一格，合着是抽屉面 */
  const drawerSlot = (
    object: DeskObjectId,
    size: { w: number; h: number }
  ): FlightSlot | null => {
    const box = drawerRef.current?.targetRect(object)
    const stage = stageRef.current?.getBoundingClientRect()
    if (!box || !stage) return null
    return {
      left: box.left - stage.left + box.width / 2 - size.w / 2,
      top: box.top - stage.top + box.height / 2 - size.h / 2,
    }
  }

  /** 卡飞进活页夹中心时的左上角 */
  const albumSlot = (): FlightSlot | null => {
    if (!album) return drawerSlot("album", ITEM_SIZE.card)
    const size = OBJECT_META.album
    return {
      left: album.x * stageSize.w + size.w / 2 - ITEM_SIZE.card.w / 2,
      top: album.y * stageSize.h + size.h / 2 - ITEM_SIZE.card.h / 2,
    }
  }

  /** 卡包飞进卡盒翻盖下沿时的左上角（翻盖高度见 desk-objects.css 的 .obj-box__lid） */
  const backpackSlot = (): FlightSlot | null => {
    if (!backpack) return drawerSlot("backpack", ITEM_SIZE.pack)
    const size = OBJECT_META.backpack
    return {
      left: backpack.x * stageSize.w + size.w / 2 - ITEM_SIZE.pack.w / 2,
      top: backpack.y * stageSize.h + size.h * 0.46 - ITEM_SIZE.pack.h / 2,
    }
  }

  /** 东西落进 receiver：翻盖扣回去（过冲），物件被砸得一沉再弹回；receiver 收在抽屉里就是抽屉弹一下 */
  const land = (receiver: DeskObjectId) => {
    setAwaiting(null)
    setReceiving(receiver)
    // 掉进盒子里的那一下
    playSfx("thud", { volume: 0.55, rate: 1.2 })
    if (receiveTimer.current) window.clearTimeout(receiveTimer.current)
    receiveTimer.current = window.setTimeout(() => setReceiving(null), 540)
    if (itemsRef.current.some((it) => it.object === receiver && it.stowed))
      drawerRef.current?.bump()
  }

  /**
   * 从松手的位置缩小飞到 slot，落地后把物件从桌面拿走。
   * 返回的 Promise 在落地时完成；receiver 是接住它的桌面物件：起飞时先掀开翻盖，落地时扣回并弹一下。
   */
  const flyInto = (
    item: DeskItem,
    source: FlightSource,
    slot: FlightSlot,
    receiver?: DeskObjectId
  ) =>
    new Promise<void>((resolve) => {
      // 上一件还在飞：让它立刻落定，不然会被这一件顶掉、永远留在桌上
      flightDone.current?.()
      setDropTarget(null)
      playSfx("paper")
      setCollecting({
        id: item.id,
        ...source,
        toLeft: slot.left,
        toTop: slot.top,
        scale: slot.scale ?? 0.16,
        fade: slot.fade ?? true,
      })
      if (receiver) setAwaiting(receiver)
      const done = () => {
        if (flightDone.current !== done) return
        flightDone.current = null
        if (collectTimer.current) window.clearTimeout(collectTimer.current)
        collectTimer.current = null
        remove(item.id)
        setCollecting((current) => (current?.id === item.id ? null : current))
        if (receiver) land(receiver)
        resolve()
      }
      flightDone.current = done
      collectTimer.current = window.setTimeout(done, 430)
    })

  const collectCard = (
    item: DeskItem,
    source: FlightSource,
    destination = albumSlot()
  ) => {
    if (!destination) return
    void flyInto(item, source, destination, album ? undefined : "album").then(
      () => showToast("已收入卡册")
    )
  }

  /**
   * 拖进翻开的卡册：这张卡在卡册里本来就有一格（压暗、标着"在桌面"）。
   * 那格在当前页就缩到格子大小、不透明地落进去，落地后那格亮起来弹一下；
   * 不在当前页就飞向右下角页码，像塞进后面的书页。
   */
  const collectIntoAlbum = (
    item: DeskItem,
    source: FlightSource,
    stage: DOMRect
  ) => {
    const size = sizeOf(item)
    const spread = document.querySelector<HTMLElement>(
      ".book__spread.album-panel:not([data-preload])"
    )
    const userCardId = item.card?.userCardId
    const slotEl =
      userCardId == null
        ? null
        : spread?.querySelector<HTMLElement>(
            `.album-slot[data-user-card="${userCardId}"]`
          )
    const target =
      slotEl ?? spread?.querySelector<HTMLElement>(".book__folio") ?? spread
    if (!target) return collectCard(item, source)
    const box = target.getBoundingClientRect()
    const slot: FlightSlot = {
      left: box.left - stage.left + box.width / 2 - size.w / 2,
      top: box.top - stage.top + box.height / 2 - size.h / 2,
      ...(slotEl ? { scale: box.width / size.w, fade: false } : {}),
    }
    void flyInto(item, source, slot).then(() => {
      if (slotEl?.isConnected) {
        // data-* 不归 React 管，卡位重渲染（去掉 is-on-desk）时不会被冲掉
        delete slotEl.dataset.landing
        void slotEl.offsetWidth
        slotEl.dataset.landing = ""
        window.setTimeout(() => delete slotEl.dataset.landing, 480)
      }
      showToast("已收入卡册")
    })
  }

  useLayoutEffect(() => {
    if (!collecting) return
    const item = collectionRef.current?.querySelector<HTMLElement>(".desk-body")
    if (!item) return
    const {
      left,
      top,
      toLeft,
      toTop,
      transform,
      transformOrigin,
      scale,
      fade,
    } = collecting
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches
    // 缩小是绕抓取点（transformOrigin）做的，抓得越偏，缩完的中心离落点越远；把这段偏移补回来
    const originPx = (part: string | undefined, full: number) => {
      const value = Number.parseFloat(part ?? "")
      if (!Number.isFinite(value)) return full / 2
      return part?.endsWith("%") ? (value / 100) * full : value
    }
    const parts = transformOrigin.split(" ")
    const w = item.offsetWidth
    const h = item.offsetHeight
    const dx = toLeft - left - (1 - scale) * (originPx(parts[0], w) - w / 2)
    const dy = toTop - top - (1 - scale) * (originPx(parts[1], h) - h / 2)
    const animation = item.animate(
      [
        { transform, transformOrigin, opacity: 1 },
        {
          transform: `translate(${dx}px, ${dy}px) scale(${scale})`,
          transformOrigin,
          opacity: fade ? 0 : 1,
        },
      ],
      {
        duration: reduced ? 1 : 420,
        easing: "cubic-bezier(.2,.8,.2,1)",
        fill: "forwards",
      }
    )
    return () => animation.cancel()
  }, [collecting])

  /** 把一个桌面卡包的 token 还给服务端。null = 请求没送到或回来的不是 JSON，这时 token 在服务端还有效 */
  const postPackReturn = (
    userId: string,
    token: string,
  ): Promise<PackReturnResult | null> =>
    apiReturnPack(userId, token)
      .then((data) => ({ ok: true, data }))
      .catch((error: unknown) =>
        error instanceof ApiError
          ? { ok: false, error: { code: error.code } }
          : null,
      )

  /** 快速收卡：卡飞进卡册，卡包飞进卡盒并还给背包 */
  const quickCollectAll = () => {
    const cardSlot = albumSlot()
    const packSlot = backpackSlot()
    const cards = cardSlot ? items.filter((it) => it.kind === "card") : []
    const packs = packSlot ? items.filter((it) => it.kind === "pack") : []
    const flying = [...cards, ...packs]
    if (!flying.length) return
    playSfx("paper")
    // 一张张飞走：最多响 6 下，音一下比一下高
    for (let i = 0; i < Math.min(flying.length, 6); i += 1) {
      playSfx("deal", { delay: 0.05 + i * 0.06, rate: 0.9 + i * 0.06, volume: 0.6 })
    }
    setQuickTargets(
      Object.fromEntries(
        flying.map((it, index) => {
          const slot = (it.kind === "pack" ? packSlot : cardSlot)!
          return [
            it.id,
            {
              dx: slot.left - it.x * stageSize.w,
              dy: slot.top - it.y * stageSize.h,
              index,
            },
          ]
        })
      )
    )
    if (packs.length) {
      // 第一个卡包起飞时掀开翻盖（卡包排在卡后面起飞），全部落地时扣回
      if (receiveTimer.current) window.clearTimeout(receiveTimer.current)
      receiveTimer.current = window.setTimeout(
        () => setAwaiting("backpack"),
        cards.length * 24
      )
    }
    if (quickTimer.current) window.clearTimeout(quickTimer.current)
    quickTimer.current = window.setTimeout(
      async () => {
        // 有 token 的卡包留到服务端确认归还后再删除，避免未登录或请求失败丢失凭证。
        flying
          .filter((it) => it.kind !== "pack" || !it.token)
          .forEach((it) => remove(it.id))
        if (packs.length) land("backpack")
        if (cards.length && !album) drawerRef.current?.bump()
        setQuickTargets(null)
        const parts: string[] = []
        if (cards.length) parts.push(`${cards.length} 张卡收入卡册`)
        if (!packs.length) {
          showToast(parts.join("，"))
          return
        }
        const userId = user?.id
        const results = await Promise.all(
          packs.map((pack) =>
            pack.token
              ? userId
                ? postPackReturn(userId, pack.token)
                : Promise.resolve(null)
              : Promise.resolve(undefined)
          )
        )
        const failed = packs.filter((_, index) => {
          const result = results[index]
          return (
            result === null ||
            (result &&
              !(result.ok && result.data) &&
              result.error?.code !== "invalid_token")
          )
        })
        packs
          .filter((pack) => !failed.includes(pack))
          .forEach((pack) => remove(pack.id))
        const latest = [...results]
          .reverse()
          .find((payload) => payload?.ok && payload.data)
        if (latest?.data && userId) {
          setPackState({ userId, data: latest.data.packs })
          emitDeskData("packs")
        } else {
          refreshPacks()
        }
        const returned = packs.length - failed.length
        if (returned) parts.push(`${returned} 个卡包放回背包`)
        if (failed.length)
          parts.push(`${failed.length} 个卡包放回失败，留在桌面`)
        showToast(parts.join("，"))
      },
      440 + flying.length * 24
    )
  }

  /** 快速收卡：每件从原位缩小飞向目标，依次错开 24ms */
  useLayoutEffect(() => {
    if (!quickTargets) return
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches
    const animations = Object.entries(quickTargets).flatMap(
      ([id, { dx, dy, index }]) => {
        const body = stageRef.current?.querySelector<HTMLElement>(
          `[data-id="${CSS.escape(id)}"] > .desk-body`
        )
        if (!body) return []
        return [
          body.animate(
            [
              { transform: "none", opacity: 1 },
              {
                transform: `translate(${dx}px, ${dy}px) scale(0.16)`,
                opacity: 0,
              },
            ],
            {
              duration: reduced ? 1 : 420,
              delay: reduced ? 0 : index * 24,
              easing: "cubic-bezier(.2,.8,.2,1)",
              fill: "both",
            }
          ),
        ]
      }
    )
    return () => animations.forEach((animation) => animation.cancel())
  }, [quickTargets])

  const spawnPack = async () => {
    const meta = POOL_META[pool]
    if (!user) {
      showToast("请先登录（osu! 或游客）")
      return
    }
    if (dealBusy.current) return
    dealBusy.current = true
    try {
      const payload = await takePack(user.id, SERVER_POOL[pool])
      setPackState({ userId: user.id, data: payload.packs })
      emitDeskData("packs")
      const topZ = Math.max(0, ...items.map((it) => it.z)) + 1
      const packCount = items.filter((it) => it.kind === "pack").length
      const offset = ((packCount % 3) - 1) * 0.045
      const pack: DeskItem = {
        id: newId("pack"),
        kind: "pack",
        x: 0.3 + offset,
        y: 0.3,
        z: topZ,
        pool,
        token: payload.token,
      }
      spawn([pack])
      // 卡包从上面甩下来（desk-deal 0.64s），落桌时闷响一声
      playSfx("whoosh", { volume: 0.7 })
      playSfx("thud", { delay: 0.46, volume: 0.7 })
      showToast(`${meta.label} · 卡包已发到桌面`)
    } catch (reason) {
      showToast(
        reason instanceof Error ? reason.message : `背包里没有${meta.label}`,
      )
      refreshPacks()
    } finally {
      dealBusy.current = false
    }
  }

  /**
   * 结束一次按钮按压：正常由 animationend 调用；如果浏览器漏了事件，
   * 450ms 的兜底定时器也会走到这里。pressHandled 保证一次按压只发一个包。
   */
  const finishDealPress = () => {
    if (!pressingRef.current || pressHandled.current) return
    pressHandled.current = true
    pressingRef.current = false
    setPressing(false)
    void spawnPack()
  }

  const finishDealPressRef = useRef(finishDealPress)
  useEffect(() => {
    finishDealPressRef.current = finishDealPress
  })

  useEffect(() => {
    if (!pressing) return
    const timer = window.setTimeout(() => finishDealPressRef.current(), 450)
    return () => window.clearTimeout(timer)
  }, [pressing, pressId])

  /**
   * 卡包放回背包。给了 flight 就从松手的位置飞进去，请求和飞行同时进行；
   * 不给（找不到落点）就直接拿走。item 要传拖起之前的那份：放回失败时按它的位置摆回桌面。
   */
  const returnPack = async (
    item: DeskItem,
    flight?: { source: FlightSource; slot: FlightSlot; receiver?: DeskObjectId }
  ) => {
    if (item.token && !user) {
      showToast("请先登录，卡包留在桌面")
      return
    }
    let landed: Promise<void>
    if (flight) {
      landed = flyInto(item, flight.source, flight.slot, flight.receiver)
    } else {
      remove(item.id)
      landed = Promise.resolve()
    }

    // 本地原型卡包没有预扣库存，可以直接收走。
    if (!item.token) {
      await landed
      refreshPacks()
      showToast("卡包已从桌面收回")
      return
    }

    const userId = user!.id
    const request = postPackReturn(userId, item.token)

    const [payload] = await Promise.all([request, landed])
    if (payload?.ok && payload.data) {
      setPackState({ userId, data: payload.data.packs })
      emitDeskData("packs")
      showToast("卡包已放回背包")
      return
    }
    if (payload?.error?.code === "invalid_token") {
      // 服务端明确拒绝：这个包已经失效，留在桌上也开不了
      refreshPacks()
      showToast("卡包已从桌面收回")
      return
    }
    // 没还成：把包摆回拖起之前的位置，放到最上面
    const topZ = Math.max(0, ...itemsRef.current.map((it) => it.z)) + 1
    spawn([{ ...item, z: topZ }])
    refreshPacks()
    showToast("放回失败，卡包留在桌面", "error")
  }

  const startDrag = (e: ReactPointerEvent<HTMLDivElement>, item: DeskItem) => {
    const stage = stageRef.current
    if (!stage) return
    const rect = stage.getBoundingClientRect()
    const size = sizeOf(item)
    // 从抽屉里拿出来：按原尺寸抓在物件正中
    const fromDrawer = !!item.stowed
    const originX = fromDrawer
      ? Math.min(
          Math.max(e.clientX - rect.left - size.w / 2, 0),
          rect.width - size.w
        )
      : item.x * rect.width
    const originY = fromDrawer
      ? Math.min(
          Math.max(e.clientY - rect.top - size.h / 2, 0),
          rect.height - size.h
        )
      : item.y * rect.height
    const startX = e.clientX
    const startY = e.clientY
    const grab = {
      u: Math.min(
        Math.max((startX - rect.left - originX) / size.w - 0.5, -0.5),
        0.5
      ),
      v: Math.min(
        Math.max((startY - rect.top - originY) / size.h - 0.5, -0.5),
        0.5
      ),
    }
    let moved = false
    let nx = originX
    let ny = originY
    let target: DeskObjectId | undefined
    let deckSlot: number | null = null
    let albumPanelHover = false
    let backpackPanelHover = false
    const assignId =
      item.card?.userCardId ??
      (item.card?.isHero ? user?.hero?.userCardId : undefined)
    const canAssign = item.kind === "card" && assignId != null
    front(item.id)
    /** 抽屉收得下它：桌上的物件收进去；卡册 / 纸盒在抽屉里时，卡和卡包也算收进它们 */
    const stowedIds = new Set(
      itemsRef.current.flatMap((it) =>
        it.stowed && it.object ? [it.object] : []
      )
    )
    const drawerTakes =
      item.kind === "object"
        ? !fromDrawer
        : stowedIds.has(item.kind === "card" ? "album" : "backpack")
    let overDrawer = false
    let drawerHot = false
    let drawerTimer = 0

    let hitFrame = 0
    let hitX = startX
    let hitY = startY
    const updateTarget = () => {
      hitFrame = 0
      const elements = document.elementsFromPoint(hitX, hitY)
      let slotEl: HTMLElement | null = null
      let overAlbum = false
      let overBackpack = false
      let hovered: DeskObjectId | undefined
      for (const el of elements) {
        if (canAssign && !slotEl)
          slotEl = el.closest<HTMLElement>("[data-slot]")
        if (item.kind === "card" && !overAlbum)
          overAlbum = !!el.closest(".album-panel")
        if (item.kind === "pack" && !overBackpack)
          overBackpack = !!el.closest(".backpack-panel")
        if (!hovered) {
          const object = el.closest<HTMLElement>(".desk-item[data-object]")
          if (object && object.dataset.id !== item.id)
            hovered = object.dataset.object as DeskObjectId
        }
      }
      const parsed = slotEl ? Number(slotEl.dataset.slot) : Number.NaN
      const nextSlot = Number.isInteger(parsed) ? parsed : null
      if (nextSlot !== deckSlot) {
        deckSlot = nextSlot
        emitDeskHover("deck", nextSlot)
      }
      if (overAlbum !== albumPanelHover) {
        albumPanelHover = overAlbum
        emitDeskHover("album", overAlbum)
      }
      if (overBackpack !== backpackPanelHover) {
        backpackPanelHover = overBackpack
        emitDeskHover("backpack", overBackpack)
      }
      // 抽屉压在物件层上面：指在抽屉上时不算悬在底下的桌面物件
      overDrawer = !!elements[0]?.closest(".desk-drawer")
      if (overDrawer) hovered = undefined
      const hot = overDrawer && drawerTakes
      if (hot !== drawerHot) {
        drawerHot = hot
        drawerRef.current?.hint(hot)
        if (hot) playSfx("tick")
      }
      // 拖着物件停在合着的抽屉面上一会儿：抽屉自己拉开
      const onFront =
        hot &&
        item.kind === "object" &&
        !!elements[0]?.closest(".desk-drawer__front")
      if (onFront && !drawerRef.current?.isOpen()) {
        if (!drawerTimer)
          drawerTimer = window.setTimeout(() => drawerRef.current?.open(), 450)
      } else if (drawerTimer) {
        window.clearTimeout(drawerTimer)
        drawerTimer = 0
      }
      const next = acceptsDrop(hovered, item) ? hovered : undefined
      if (next !== target) {
        target = next
        setDropTarget(next ?? null)
        if (next) playSfx("tick")
      }
    }

    /** 拖动结束的共用收尾：摘监听、放下幽灵、撤掉各处悬停高亮 */
    const release = () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
      window.removeEventListener("pointercancel", onUp)
      window.removeEventListener("keydown", onKey, true)
      window.removeEventListener("blur", abort)
      setLifted(null)
      if (deckSlot != null) emitDeskHover("deck", null)
      if (albumPanelHover) emitDeskHover("album", false)
      if (backpackPanelHover) emitDeskHover("backpack", false)
      setDropTarget(null)
      if (drawerTimer) window.clearTimeout(drawerTimer)
      if (drawerHot) drawerRef.current?.hint(false)
    }
    /** Esc / 窗口失焦：放弃这次拖动，物件回到拿起之前（桌上的不动，抽屉里的还在抽屉里） */
    const abort = () => {
      if (hitFrame) cancelAnimationFrame(hitFrame)
      release()
    }
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return
      // 只放弃拖动，不让同一下 Esc 把底下的书 / 抽屉也关了
      ev.stopPropagation()
      abort()
    }

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      const dx = ev.clientX - startX
      const dy = ev.clientY - startY
      if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return
      if (!moved) {
        moved = true
        // 越重的东西拿起来声音越沉：卡 < 卡包 < 桌上的物件
        playSfx("lift", { rate: item.kind === "object" ? 0.72 : item.kind === "pack" ? 0.9 : 1.12 })
        if (item.kind === "card" && !localStorage.getItem(CARD_BACK_HINT_KEY)) {
          localStorage.setItem(CARD_BACK_HINT_KEY, "1")
          showToast("把卡拖到卡册上，就能收回卡册")
        }
        liftPointer.current = { x: rect.left + originX, y: rect.top + originY }
        setLifted({ item, grab })
      }
      nx = Math.min(Math.max(originX + dx, 0), rect.width - size.w)
      ny = Math.min(Math.max(originY + dy, 0), rect.height - size.h)
      liftPointer.current = { x: rect.left + nx, y: rect.top + ny }

      hitX = ev.clientX
      hitY = ev.clientY
      if (!hitFrame) hitFrame = requestAnimationFrame(updateTarget)
    }
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      if (ev.type === "pointerup") onMove(ev)
      if (hitFrame) cancelAnimationFrame(hitFrame)
      if (moved && ev.type === "pointerup") updateTarget()
      const ghost = document.querySelector<HTMLElement>(".desk-ghost__body")
      const pose = ghost ? getComputedStyle(ghost) : null
      const source = {
        left: nx,
        top: ny,
        viewportLeft: rect.left + nx,
        viewportTop: rect.top + ny,
        transform: pose?.transform ?? `rotate(${tiltOf(item.id)}deg)`,
        transformOrigin: pose?.transformOrigin ?? "50% 50%",
      }
      release()
      if (!moved) {
        if (ev.type === "pointerup") void onTap(item)
        return
      }
      if (ev.type === "pointercancel") {
        if (!fromDrawer) move(item.id, nx / rect.width, ny / rect.height)
        return
      }
      if (drawerHot) {
        if (item.kind === "object" && item.object) {
          stow(item.id)
          playSfx("thud")
          drawerRef.current?.bump()
          showToast(`${OBJECT_META[item.object].thing}收进了抽屉`)
        } else if (item.kind === "card") {
          collectCard(item, source)
        } else {
          const slot = backpackSlot()
          void returnPack(
            item,
            slot ? { source, slot, receiver: "backpack" } : undefined
          )
        }
        return
      }
      // 从抽屉里拿起又放回抽屉上：原样收着
      if (fromDrawer && overDrawer) return
      if (albumPanelHover && item.kind === "card") {
        collectIntoAlbum(item, source, rect)
        return
      }
      if (backpackPanelHover && item.kind === "pack") {
        const panel = document
          .querySelector(".backpack-panel")
          ?.getBoundingClientRect()
        const slot = panel
          ? {
              left: panel.left - rect.left + panel.width / 2 - size.w / 2,
              top:
                panel.top -
                rect.top +
                Math.min(panel.height / 2, 180) -
                size.h / 2,
            }
          : backpackSlot()
        void returnPack(item, slot ? { source, slot } : undefined)
        return
      }
      if (deckSlot != null && assignId != null) {
        window.dispatchEvent(
          new CustomEvent(DECK_ASSIGN_EVENT, {
            detail: { userCardId: assignId, slot: deckSlot },
          })
        )
        remove(item.id)
        showToast(`已放入卡组第 ${deckSlot + 1} 槽`)
        return
      }
      if (target === "album") {
        collectCard(item, source)
        return
      }
      if (target === "backpack") {
        const slot = backpackSlot()
        void returnPack(
          item,
          slot ? { source, slot, receiver: "backpack" } : undefined
        )
        return
      }
      // 落桌：轻轻弹一下，影子收紧；从抽屉里拖出来的就落在松手的地方
      if (fromDrawer) unstow(item.id, nx / rect.width, ny / rect.height)
      else move(item.id, nx / rect.width, ny / rect.height)
      // 卡是轻轻一拍，卡包略沉，物件是闷的一声
      if (item.kind === "card") playSfx("deal")
      else if (item.kind === "pack") playSfx("drop", { rate: 0.88 })
      else playSfx("thud", { rate: 1.1 })
      setSettling(item.id)
      if (settleTimer.current) window.clearTimeout(settleTimer.current)
      settleTimer.current = window.setTimeout(() => setSettling(null), 460)
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
    window.addEventListener("pointercancel", onUp)
    window.addEventListener("keydown", onKey, true)
    window.addEventListener("blur", abort)
  }

  const openBook = (panel: PanelId, item: DeskItem) => {
    const stage = stageRef.current
    const size = sizeOf(item)
    const rect = stage?.getBoundingClientRect()
    // 收在抽屉里的物件从它那一格翻开
    const cell =
      item.stowed && item.object
        ? drawerRef.current?.targetRect(item.object)
        : null
    setBook({
      panel,
      origin: cell
        ? { x: cell.left + cell.width / 2, y: cell.top + cell.height / 2 }
        : rect
          ? {
              x: rect.left + item.x * rect.width + size.w / 2,
              y: rect.top + item.y * rect.height + size.h / 2,
            }
          : null,
    })
  }

  const onTap = async (item: DeskItem) => {
    if (item.kind === "object" && item.object) {
      if (item.object === "button") {
        if (!user) {
          showToast("请先登录（osu! 或游客）")
          return
        }
        if (poolPacks <= 0) {
          showToast(`背包里没有${POOL_META[pool].label}`)
          return
        }
        if (dealBusy.current) return
        // 上一次按压动画还没走完：直接吞掉这次点击，避免 class 在同一帧里被反复擦写
        if (pressingRef.current) return
        pressingRef.current = true
        pressHandled.current = false
        playSfx("click")
        setPressing(true)
        setPressId((id) => id + 1)
        return
      }
      if (!isModuleUnlocked(item.object, progress)) {
        playSfx("deny")
        showToast(
          `${OBJECT_META[item.object].label} · ${lockHintOf(item.object, progress)}`
        )
        return
      }
      openBook(item.object, item)
      return
    }

    if (item.kind === "pack") {
      if (openingBusy.current) return
      if (!user) {
        showToast("请先登录（osu! 或游客）")
        return
      }
      const stage = stageRef.current
      let rect: OriginRect | undefined
      if (stage) {
        const r = stage.getBoundingClientRect()
        const size = ITEM_SIZE.pack
        rect = {
          left: r.left + item.x * r.width,
          top: r.top + item.y * r.height,
          width: size.w,
          height: size.h,
        }
      }
      const packPool = item.pool ?? "normal"

      openingBusy.current = true
      setOpening({
        key: item.id,
        x: item.x,
        y: item.y,
        cards: null,
        pool: packPool,
        rect,
        request: async () => {
          let opened: OpenPackResult
          try {
            opened = await openPack(SERVER_POOL[packPool], packSize, item.token)
          } catch (reason) {
            const code = reason instanceof ApiError ? reason.code : undefined
            if (code === "no_packs" || code === "invalid_token") {
              remove(item.id)
              refreshPacks()
              showToast("这个桌面卡包已经失效，已移除，已开出的卡请到卡册查看", "error")
            } else {
              const message = reason instanceof Error ? reason.message : "开包失败"
              // 超时后服务端可能其实已处理：包先留在桌面，再点时若提示失效，卡已经在卡册里
              showToast(
                code === "timeout" || code === "network"
                  ? `${message}，卡包先留在桌面，可以再点一次`
                  : message,
                "error",
              )
            }
            return null
          }
          // 服务端已核销 token，卡面加载失败也不能留下可重复开的桌面包。
          remove(item.id)
          if (opened.packs && user) {
            setPackState({ userId: user.id, data: opened.packs })
            emitDeskData("packs")
          }
          try {
            const allPulled = opened.bonus ? [...opened.results, opened.bonus] : opened.results
            const faces = await resolvePulledCards(allPulled)
            const cards: CardData[] = faces.map((face, index) => ({
              ...toDeskCard(face, allPulled[index]!.userCardId),
              ...(opened.bonus && index === faces.length - 1 ? { isBonus: true } : {}),
            }))
            if (userIdRef.current !== user.id) return null
            return cards
          } catch (err) {
            showToast(
              `${err instanceof Error ? err.message : "开包失败"}，卡已收入卡册，请到卡册查看`,
              "error",
            )
            return null
          }
        },
      })
    }
  }

  /** 撕开后才请求服务端；请求失败则关闭开包层，卡包（若未核销）留在桌面 */
  const startOpeningRequest = (current: NonNullable<typeof opening>) => {
    if (!current.request) return
    void current
      .request()
      .then((cards) => {
        if (!cards) {
          openingBusy.current = false
          setOpening((cur) => (cur?.key === current.key ? null : cur))
          return
        }
        setOpening((cur) => (cur?.key === current.key ? { ...cur, cards } : cur))
        emitTutorialEvent("pack-revealed")
      })
      .catch((reason) => {
        openingBusy.current = false
        setOpening((cur) => (cur?.key === current.key ? null : cur))
        showToast(reason instanceof Error ? reason.message : "开包失败", "error")
      })
  }

  /** 撕开前关掉：卡包原样留在桌面，不请求服务端 */
  const cancelOpening = () => {
    openingBusy.current = false
    setOpening(null)
  }

  /** 背包里同款卡包还剩几个，给教程的开包门槛用（为 0 表示库存见底） */
  const packLeft = (pool: PackPool) => packState?.data[SERVER_POOL[pool]] ?? 0

  const finishOpening = () => {
    if (!opening?.cards) return
    spawn(cardsToItems(opening.cards, opening.x + 0.01, opening.y + 0.02))
    // 几张卡依次落到桌上
    opening.cards.forEach((_, i) =>
      playSfx("deal", { delay: 0.3 + i * 0.07, rate: 0.92 + i * 0.05, volume: 0.75 }),
    )
    openingBusy.current = false
    setOpening(null)
    emitTutorialEvent("pack-opened", { left: packLeft(opening.pool) })
  }

  const dropOpeningCard = (card: CardData) => {
    if (!opening?.cards) return
    const left = opening.cards.filter(
      (item) =>
        !(item.cardId === card.cardId && item.userCardId === card.userCardId)
    )
    spawnCards([card])
    showToast(`${card.name} · 已放到桌面`)
    if (left.length === 0) {
      openingBusy.current = false
      setOpening(null)
      emitTutorialEvent("pack-opened", { left: packLeft(opening.pool) })
      return
    }
    setOpening({ ...opening, cards: left })
  }

  const quickFinishOpening = () => {
    if (!opening) return
    openingBusy.current = false
    setOpening(null)
    showToast(`已收入卡册 ×${opening.cards?.length ?? 0}`)
    emitTutorialEvent("pack-opened", { left: packLeft(opening.pool) })
  }

  /** 从背包直接取下一个同等级卡包并开掉，供开包结算页的「继续开包」使用。和桌面卡包一样：撕开时才取包、请求服务端。 */
  const openNextPack = (pool: PackPool) => {
    if (!user || openingBusy.current) return
    const userId = user.id
    openingBusy.current = true
    setOpening({
      key: newId("open"),
      x: 0.5,
      y: 0.42,
      cards: null,
      pool,
      request: async () => {
        let taken: Awaited<ReturnType<typeof takePack>>
        try {
          taken = await takePack(userId, SERVER_POOL[pool])
        } catch (reason) {
          showToast(reason instanceof Error ? reason.message : "继续开包失败", "error")
          return null
        }
        setPackState({ userId, data: taken.packs })
        emitDeskData("packs")

        let opened: OpenPackResult
        try {
          opened = await openPack(SERVER_POOL[pool], packSize, taken.token)
        } catch (reason) {
          // 包已经从背包取出，开失败不能丢：先退回背包，退不回去就摆到桌面
          const message = reason instanceof Error ? reason.message : "开包失败"
          const back = await postPackReturn(userId, taken.token)
          if (back?.ok && back.data) {
            setPackState({ userId, data: back.data.packs })
            emitDeskData("packs")
            showToast(`${message}，卡包已退回背包`, "error")
          } else if (back?.error?.code === "invalid_token") {
            // 服务端其实已经开过了（比如超时前已处理）
            refreshPacks()
            showToast("这个卡包已经开启，请到卡册查看", "error")
          } else {
            const topZ = Math.max(0, ...itemsRef.current.map((it) => it.z)) + 1
            spawn([
              {
                id: newId("pack"),
                kind: "pack",
                x: 0.45,
                y: 0.3,
                z: topZ,
                pool,
                token: taken.token,
              },
            ])
            refreshPacks()
            showToast(`${message}，卡包已放到桌面，可以再点开`, "error")
          }
          return null
        }
        if (opened.packs) {
          setPackState({ userId, data: opened.packs })
          emitDeskData("packs")
        }

        try {
          const allPulled = opened.bonus ? [...opened.results, opened.bonus] : opened.results
          const faces = await resolvePulledCards(allPulled)
          const cards: CardData[] = faces.map((face, index) => ({
            ...toDeskCard(face, allPulled[index]!.userCardId),
            ...(opened.bonus && index === faces.length - 1 ? { isBonus: true } : {}),
          }))
          if (userIdRef.current !== userId) return null
          return cards
        } catch (err) {
          showToast(
            `${err instanceof Error ? err.message : "继续开包失败"}，卡已收入卡册，请到卡册查看`,
            "error",
          )
          return null
        }
      },
    })
  }

  const visibleItems = user
    ? items.filter((item) => {
        if (item.card?.isHero && !user.hero) return false
        if (item.kind === "object" && item.object) {
          return isModuleVisibleOnDesk(item.object, progress)
        }
        return true
      })
    : []
  const stowedItems = items.filter((item) => {
    if (!item.stowed) return false
    if (item.kind === "object" && item.object) {
      return isModuleVisibleOnDesk(item.object, progress)
    }
    return true
  })
  const poolPacks =
    packState && packState.userId === user?.id
      ? (packState.data[SERVER_POOL[pool]] ?? 0)
      : 0
  const deal: DealButtonState = {
    pool,
    available: !!user && poolPacks > 0,
    pressing,
    pressId,
    onPool: setPool,
    onPressed: finishDealPress,
  }

  const renderItem = (item: DeskItem) => {
    if (item.kind === "object" && item.object) {
      return (
        <DeskObject
          id={item.object}
          username={user?.username ?? null}
          avatarUrl={user?.avatarUrl ?? null}
          dropping={dropTarget === item.object}
          deal={deal}
          locked={!isModuleUnlocked(item.object, progress)}
          lockBadge={lockBadgeOf(item.object, progress)}
        />
      )
    }
    if (item.kind === "pack") return <DeskPack pool={item.pool ?? "normal"} />
    return item.card ? (
      <DeskCard
        card={item.card}
        hero={item.card.isHero ? (user?.hero ?? null) : null}
      />
    ) : null
  }

  const labelOf = (item: DeskItem) => {
    if (item.kind === "object" && item.object)
      return OBJECT_META[item.object].thing
    if (item.kind === "pack") return POOL_META[item.pool ?? "normal"].label
    return item.card?.name ?? "卡牌"
  }

  const toggleMute = () => {
    const current = getSfxVolume()
    if (current > 0) {
      unmutedVolume.current = current
      setSfxVolume(0)
    } else {
      setSfxVolume(unmutedVolume.current)
      // 恢复声音时响一下，听得到「开了」
      playSfx("tab")
    }
    setSfxVolumeState(getSfxVolume())
  }

  const resetDesk = () => {
    if (!confirmReset) {
      setConfirmReset(true)
      showToast("再点一次「确认重置」，桌上的东西会回到初始位置")
      return
    }
    setConfirmReset(false)
    // 带 token 的卡包是从背包预扣的，store 的 reset 会把它们留在桌上
    const kept = items.filter((it) => it.kind === "pack" && it.token).length
    reset()
    playSfx("whoosh")
    stowInvite(false)
    showToast(
      kept ? `桌面已重置 · ${kept} 个卡包还在桌上，可放回背包` : "桌面已重置"
    )
  }

  /** 键盘操作桌上的物件：方向键挪动（Shift 大步）；Delete / Backspace 收走，和拖进抽屉 / 卡册 / 背包走同一套 */
  const onItemKey = (event: ReactKeyboardEvent<HTMLDivElement>, item: DeskItem) => {
    const rect = stageRef.current?.getBoundingClientRect()
    if (!rect) return
    const size = sizeOf(item)
    const dir = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[event.key as "ArrowLeft"]
    if (dir) {
      event.preventDefault()
      const step = event.shiftKey ? 48 : 12
      const x = Math.min(Math.max(item.x * rect.width + dir[0] * step, 0), rect.width - size.w)
      const y = Math.min(Math.max(item.y * rect.height + dir[1] * step, 0), rect.height - size.h)
      move(item.id, x / rect.width, y / rect.height)
      return
    }
    if (event.key !== "Delete" && event.key !== "Backspace") return
    event.preventDefault()
    if (item.kind === "object" && item.object) {
      stow(item.id)
      playSfx("thud")
      drawerRef.current?.bump()
      showToast(`${OBJECT_META[item.object].thing}收进了抽屉`)
      return
    }
    const source: FlightSource = {
      left: item.x * rect.width,
      top: item.y * rect.height,
      viewportLeft: rect.left + item.x * rect.width,
      viewportTop: rect.top + item.y * rect.height,
      transform: `rotate(${tiltOf(item.id)}deg)`,
      transformOrigin: "50% 50%",
    }
    if (item.kind === "card") {
      collectCard(item, source)
      return
    }
    const slot = backpackSlot()
    void returnPack(item, slot ? { source, slot, receiver: "backpack" } : undefined)
  }

  return (
    <div className="desk-root">
      <header className="desk-topbar">
        <div className="desk-topbar__main">
          <div className="desk-topbar__brand-group">
            <img
              className="desk-topbar__brand"
              src={
                resolvedTheme === "light"
                  ? "/brand/choke-lockup-horizontal.svg"
                  : "/brand/choke-lockup-horizontal-light.svg"
              }
              alt="Choke!"
            />
            {user && <LevelMeter level={progress.level} exp={progress.exp} />}
          </div>
          <div className="desk-topbar__actions">
            <div className="desk-zoom" role="group" aria-label="界面大小" data-sfx="tick">
              <button
                type="button"
                className="desk-button"
                onClick={() => setUiStep(UI_SCALE_STEPS[UI_SCALE_STEPS.indexOf(uiStep) - 1])}
                disabled={uiStep === UI_SCALE_STEPS[0]}
                aria-label="界面缩小"
              >
                −
              </button>
              <button
                type="button"
                className="desk-button"
                onClick={() => setUiStep(1)}
                title="界面大小（已按窗口自动适配），点一下恢复 100%"
              >
                {Math.round(uiStep * 100)}%
              </button>
              <button
                type="button"
                className="desk-button"
                onClick={() => setUiStep(UI_SCALE_STEPS[UI_SCALE_STEPS.indexOf(uiStep) + 1])}
                disabled={uiStep === UI_SCALE_STEPS[UI_SCALE_STEPS.length - 1]}
                aria-label="界面放大"
              >
                +
              </button>
            </div>
            <button
              type="button"
              className="desk-button"
              onClick={() => setTheme(resolvedTheme === "light" ? "dark" : "light")}
              aria-label={resolvedTheme === "light" ? "切换到暗色" : "切换到亮色"}
              title={resolvedTheme === "light" ? "切换到暗色" : "切换到亮色"}
              data-sfx="toggle"
            >
              {resolvedTheme === "light" ? "☾ 暗色" : "☀ 亮色"}
            </button>
            <button
              type="button"
              className="desk-button"
              onClick={toggleMute}
              aria-pressed={sfxVolume === 0}
              aria-label="静音"
              title={sfxVolume === 0 ? "音效已静音，点一下恢复" : "静音"}
            >
              {sfxVolume === 0 ? <GiSpeakerOff aria-hidden /> : <GiSpeaker aria-hidden />}
            </button>
            {user && (
            <>
              <button
                type="button"
                className="desk-button"
                onClick={quickCollectAll}
                disabled={
                  !items.some((it) => it.kind === "card" || it.kind === "pack")
                }
              >
                快速收卡
              </button>
              <button
                type="button"
                className={`desk-button ${confirmReset ? "is-confirm" : ""}`}
                onClick={resetDesk}
                onBlur={() => setConfirmReset(false)}
              >
                {confirmReset ? "确认重置" : "重置桌面"}
              </button>
              {progress.tutorialDone && (
                <>
                  <a className="desk-button desk-button--link" href={FLAT_ROUTES.quests} data-tutorial-id="quests-entry">
                    任务
                  </a>
                  <a className="desk-button desk-button--link" href={FLAT_ROUTES.shop}>
                    商店
                  </a>
                  <a className="desk-button desk-button--link" href={FLAT_ROUTES.home}>
                    普通模式
                  </a>
                </>
              )}
            </>
            )}
          </div>
        </div>
      </header>

      <main
        ref={stageRef}
        className="desk-stage"
        style={
          {
            "--desk-bg": DEFAULT_SKIN.background,
            "--desk-blend": DEFAULT_SKIN.blend,
            "--desk-edge": DEFAULT_SKIN.edge,
          } as CSSProperties
        }
        onDoubleClick={(event) => {
          // React portal 仍会冒泡到这里，只处理真正位于桌面 DOM 内的空白。
          if (
            !(event.target instanceof Element) ||
            !event.currentTarget.contains(event.target)
          )
            return
          if (
            event.target.closest(
              ".desk-item, .book, .desk-drawer, .invite-env, .invite-modal"
            )
          )
            return
          bookRef.current?.close()
          drawerRef.current?.close()
        }}
      >
        <div className="desk-layer" inert={!!book}>
          {visibleItems.map((item, index) => {
            const size = sizeOf(item)
            const isCollecting = collecting?.id === item.id
            const quickTarget = quickTargets?.[item.id]
            const flying = isCollecting || !!quickTarget
            const locked =
              item.kind === "object" && item.object
                ? !isModuleUnlocked(item.object, progress)
                : false
            const dealX = stageSize.w / 2 - (item.x * stageSize.w + size.w / 2)
            const tilt = tiltOf(item.id)
            const style = {
              left: isCollecting ? collecting.left : item.x * stageSize.w,
              top: isCollecting ? collecting.top : item.y * stageSize.h,
              width: size.w,
              height: size.h,
              zIndex: flying ? 100000 : item.z,
              transform: isCollecting ? "none" : `rotate(${tilt}deg)`,
              pointerEvents: flying ? "none" : undefined,
              "--deal-x": `${dealX}px`,
              animationDelay: `${index * 40}ms`,
            } as CSSProperties
            const classes = [
              "desk-item",
              (lifted?.item.id === item.id || isCollecting) && "is-lifted",
              item.stowed && "is-stowed",
              settling === item.id && "is-settling",
              flying && "is-collecting",
              locked && "is-level-locked",
              awaiting != null && awaiting === item.object && "is-opening",
              receiving != null && receiving === item.object && "is-receiving",
            ]
              .filter(Boolean)
              .join(" ")
            return (
              <div
                key={item.id}
                className={classes}
                style={style}
                data-id={item.id}
                data-object={item.object}
                data-tutorial-id={
                  item.kind === "object" && item.object
                    ? `${item.object}-entry`
                    : undefined
                }
                data-locked={locked || undefined}
                aria-disabled={locked || undefined}
                onPointerDown={(e) => {
                  if (e.button !== 0 || flying || item.stowed) return
                  e.preventDefault()
                  e.currentTarget.setPointerCapture(e.pointerId)
                  startDrag(e, item)
                }}
                tabIndex={
                  !item.stowed && !flying ? 0 : undefined
                }
                onKeyDown={(event) => {
                  if (
                    event.target !== event.currentTarget ||
                    item.stowed ||
                    flying
                  )
                    return
                  if (event.key === "Enter" || event.key === " ") {
                    if (event.repeat) return
                    event.preventDefault()
                    void onTap(item)
                    return
                  }
                  onItemKey(event, item)
                }}
                role={
                  item.kind === "card" || item.object === "button"
                    ? "group"
                    : "button"
                }
                aria-label={labelOf(item)}
                aria-hidden={item.stowed || undefined}
              >
                {/* 收进抽屉的物件留着空壳不卸载，拖回桌面时不会再播一遍落桌动画；物件本身画在抽屉里 */}
                <div className="desk-body">
                  {item.stowed ? null : renderItem(item)}
                </div>
              </div>
            )
          })}
        </div>

        <DeskDrawer
          ref={drawerRef}
          items={stowedItems}
          liftedId={lifted?.item.id ?? null}
          render={renderItem}
          onItemPointerDown={(e, item) => {
            if (e.button !== 0) return
            e.preventDefault()
            e.currentTarget.setPointerCapture(e.pointerId)
            startDrag(e, item)
          }}
          onActivate={(item) => {
            if (!item.object) return
            unstow(item.id, OBJECT_META[item.object].x, OBJECT_META[item.object].y)
            playSfx("drop")
          }}
          extra={inviteStowed ? 1 : 0}
          slotRef={setInviteSlot}
        />

        {(!user || isModuleUnlocked("invite", progress)) && (
          <InviteLetter
            user={
              user
                ? { username: user.username, onboarded: user.onboarded }
                : null
            }
            ready={userReady}
            stageSize={stageSize}
            stageRef={stageRef}
            onToast={showToast}
            onClaimed={onInviteClaimed}
            onOpenBackpack={() => setBook({ panel: "backpack", origin: null })}
            stowed={inviteStowed}
            onStow={stowInvite}
            drawer={drawerRef}
            drawerSlot={inviteSlot}
            forceVisible={!user || isModuleUnlocked("invite", progress)}
          />
        )}

        <div className="desk-card-drop" aria-hidden>
          <span>松开</span>
          <b>放到桌面</b>
        </div>

        {book && (
          <DeskBook
            ref={bookRef}
            panel={book.panel}
            origin={book.origin}
            userId={user?.id ?? null}
            username={user?.username ?? null}
            publicId={user?.publicId ?? null}
            avatarUrl={user?.avatarUrl ?? null}
            essence={user?.essence ?? 0}
            coins={user?.coins ?? 0}
            hero={user?.hero ?? null}
            level={progress.level}
            tutorialDone={progress.tutorialDone}
            tutorialStep={progress.tutorialStep}
            linkedAccount={progress.linkedAccount}
            onSelect={(panel) => {
              if (!isModuleUnlocked(panel, progress)) {
                showToast(
                  `${OBJECT_META[panel].label} · ${lockHintOf(panel, progress)}`
                )
                return
              }
              setBook((prev) => ({ panel, origin: prev?.origin ?? null }))
            }}
            onLocked={(panel) =>
              showToast(
                `${OBJECT_META[panel].label} · ${lockHintOf(panel, progress)}`
              )
            }
            onClose={() => setBook(null)}
            accountRecords={
              user ? (
                <>
                  <MailBox
                    userId={user.id}
                    notify={showToast}
                    onGranted={() => {
                      refreshUser()
                      emitDeskData("packs")
                      emitDeskData("cards")
                    }}
                  />
                  <LedgerBox userId={user.id} />
                </>
              ) : null
            }
            onLogout={() => {
              logout()
              bookRef.current?.close()
            }}
            onHeroClaimed={refreshUser}
          />
        )}
      </main>

      {opening && (
        <PackOpener
          key={opening.key}
          cards={opening.cards ?? null}
          pool={opening.pool}
          origin={opening.rect}
          slots={packSize}
          onTear={() => startOpeningRequest(opening)}
          onCancel={cancelOpening}
          onDone={finishOpening}
          onQuick={quickFinishOpening}
          onDropCard={dropOpeningCard}
          hideToDesk={!progress.tutorialDone}
          remaining={packState?.data[SERVER_POOL[opening.pool]] ?? 0}
          onOpenNext={() => {
            const pool = opening.pool
            // 继续开包默认收进卡册，避免桌面上堆一片卡
            quickFinishOpening()
            void openNextPack(pool)
          }}
        />
      )}

      {lifted && (
        <DragGhost
          w={sizeOf(lifted.item).w}
          h={sizeOf(lifted.item).h}
          pointer={liftPointer}
          grab={lifted.grab}
          tilt={tiltOf(lifted.item.id)}
        >
          {renderItem(lifted.item)}
        </DragGhost>
      )}

      {collecting &&
        (() => {
          const item = items.find((entry) => entry.id === collecting.id)
          if (!item) return null
          const size = sizeOf(item)
          return (
            <div
              ref={collectionRef}
              className="desk-collection"
              style={{
                left: collecting.viewportLeft,
                top: collecting.viewportTop,
                width: size.w,
                height: size.h,
              }}
            >
              <div className="desk-body">{renderItem(item)}</div>
            </div>
          )
        })()}

      {toast ? (
        <div
          className={`desk-toast ${toast.kind === "error" ? "is-error" : ""}`}
          role={toast.kind === "error" ? "alert" : "status"}
          aria-live={toast.kind === "error" ? "assertive" : "polite"}
        >
          {toast.text}
        </div>
      ) : null}

      {user && (
        <TutorialOverlay
          key={user.id}
          userId={user.id}
          suspended={!!opening}
          onEnsureStarter={ensureStarter}
          onFinish={finishTutorial}
        />
      )}
    </div>
  )
}
