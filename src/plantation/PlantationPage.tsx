import { useCallback, useEffect, useState, type ReactNode } from "react"
import { LuCheckCheck, LuCoins, LuHand, LuHouse, LuMapPin, LuSparkles, LuTicket, LuZap } from "react-icons/lu"

import { BackToDesk } from "@/components/BackToDesk"
import { playSfx } from "@/audio/sfx"
import { fetchMe, fetchUserCards, ApiError, type ApiUserCard } from "@/desk/session/api"
import {
  CROPS,
  DAILY_STEAL_LIMIT,
  DAILY_WHIP_LIMIT,
  computeHarvestReward,
  type CropId,
  type PlotSnapshot,
} from "@choke/shared/plantation"

import {
  fetchPlantation,
  GUARD_SEAT,
  harvestAllPlots,
  harvestPlot,
  plantCrop,
  setPlantationSignature,
  unlockPlot,
  whipPlot,
  type PlantationPayload,
  type Gained,
} from "./api"
import { CourtyardFenceBanner } from "./PlantationArt"
import { DogBiteModal, type DogBiteReport } from "./DogBiteModal"
import { FriendSidebar } from "./FriendSidebar"
import { PlotCard, type PlotFloat, type PlotQuote } from "./PlotCard"
import { SeedPickerModal } from "./SeedPickerModal"
import { StationedPanel } from "./StationedPanel"
import { UnlockPlotModal } from "./UnlockPlotModal"
import { WarReportBoard } from "./WarReportBoard"
import { WorkerPicker } from "./WorkerPicker"
import {
  addFriend,
  fetchFriendFarm,
  fetchFriends,
  stealFriendPlot,
  whipFriendPlot,
  type FriendFarmView,
  type FriendSummary,
} from "./social"
import { SWOLLEN_HAND_PREVIEW_URI, applySwollenHandCursor } from "./swollen-cursor"
import { liveOf } from "./format"
import "./plantation.css"
import "./plantation-scene.css"
import "./plantation-social.css"

const noop = () => {}



type NoticeTone = "pink" | "cyan" | "amber"

interface Notice {
  id: number
  text: string
  tone: NoticeTone
}

let seq = 0

function gainText(gained: Gained): string {
  return `+${gained.coins} 金币 / +${gained.expPool} 经验池${gained.normalPacks ? ` / +${gained.normalPacks} 普通卡包` : ""}`
}

function useIsDark(): boolean {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"))
  useEffect(() => {
    const observer = new MutationObserver(() => setDark(document.documentElement.classList.contains("dark")))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
    return () => observer.disconnect()
  }, [])
  return dark
}

const NOTICE_TONE: Record<NoticeTone, string> = {
  pink: "bg-[#fdf2f8] dark:bg-[#331430] text-[#9d235c] dark:text-[#f9a8d4] border-[#d9488a] shadow-[0_4px_0_#9d235c]",
  cyan: "bg-[#ecfeff] dark:bg-[#13293d] text-cyan-950 dark:text-[#7ce5ff] border-[#0e8db0] shadow-[0_4px_0_#136d87]",
  amber: "bg-[#fffbeb] dark:bg-[#332412] text-amber-950 dark:text-amber-200 border-amber-600 shadow-[0_4px_0_#92400e]",
}

function SkyDecor({ isNight }: { isNight: boolean }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 h-44 overflow-hidden z-0 opacity-85" aria-hidden="true">
      {!isNight ? (
        <>
          <svg className="absolute top-6 left-[8%] w-28 text-white/85" viewBox="0 0 120 48" fill="currentColor">
            <circle cx="34" cy="28" r="16" />
            <circle cx="58" cy="20" r="20" />
            <circle cx="84" cy="28" r="15" />
            <rect x="28" y="28" width="60" height="16" rx="8" />
          </svg>
          <svg className="absolute top-12 right-[12%] w-24 text-white/75" viewBox="0 0 120 48" fill="currentColor">
            <circle cx="34" cy="28" r="15" />
            <circle cx="58" cy="22" r="18" />
            <circle cx="84" cy="28" r="14" />
            <rect x="28" y="28" width="60" height="14" rx="7" />
          </svg>
        </>
      ) : (
        <svg className="absolute top-8 right-[9%] w-16 h-16 drop-shadow-[0_0_16px_rgba(254,240,138,0.65)]" viewBox="0 0 64 64" fill="none">
          <path d="M44 40 C30 40 20 30 20 16 C20 12 21 9 22 6 C12 10 6 20 6 32 C6 46 18 58 32 58 C44 58 54 51 58 40 C54 40 49 40 44 40 Z" fill="#fef08a" />
        </svg>
      )}
    </div>
  )
}

const PILL_TONE = {
  gold: "bg-[#fffbeb] dark:bg-[#1a132c] border-[#d97706] dark:border-amber-500/80 text-amber-950 dark:text-amber-100",
  cyan: "bg-[#ecfeff] dark:bg-[#141f33] border-[#0e8db0] dark:border-[#3cbadb]/80 text-cyan-950 dark:text-cyan-100",
  dark: "bg-[#1f2937]/85 dark:bg-[#120d22] border-[#3cbadb] text-white",
  pink: "bg-[#1f2937]/85 dark:bg-[#120d22] border-[#d9488a] text-white",
} as const

function ResourcePill({
  tone,
  icon,
  label,
  value,
}: {
  tone: keyof typeof PILL_TONE
  icon: ReactNode
  label: string
  value: string | number
}) {
  return (
    <div className={`flex items-center gap-1.5 pl-1.5 pr-3 py-1 rounded-full border-2 shadow-[0_2px_0_rgba(92,50,18,0.3)] ${PILL_TONE[tone]}`}>
      <span className="w-6 h-6 rounded-full flex items-center justify-center shadow-inner bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 border border-amber-700">
        {icon}
      </span>
      <span className="text-[11px] font-bold hidden xl:inline">{label}</span>
      <strong className="font-num text-xs sm:text-sm font-extrabold">{value}</strong>
    </div>
  )
}

/** 整页的加载中 / 未开放 / 失败提示：居中一块，返回桌面按钮照常在左上角 */
function PlantStatus({ title, alert = false, children }: { title: string; alert?: boolean; children?: ReactNode }) {
  return (
    <main className="plant-page plant-scene min-h-screen flex items-center justify-center px-4">
      <BackToDesk />
      <div className="plant-status" role={alert ? "alert" : "status"}>
        <h1 className="plant-status__title">{title}</h1>
        {children}
      </div>
    </main>
  )
}

export function PlantationPage() {
  const [userId, setUserId] = useState<string | null>(null)
  const [publicId, setPublicId] = useState<number | null>(null)
  const [data, setData] = useState<PlantationPayload | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  // 内测未开放和真的加载失败要分开说：前者没有下一步可做，后者可以重试
  const [locked, setLocked] = useState(false)
  const [loadKey, setLoadKey] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const [notices, setNotices] = useState<Notice[]>([])
  const [seedSlot, setSeedSlot] = useState<number | null>(null)
  const [unlockSlot, setUnlockSlot] = useState<number | null>(null)
  const [pickSeat, setPickSeat] = useState<number | null>(null)
  const [floats, setFloats] = useState<PlotFloat[]>([])
  const [quotes, setQuotes] = useState<Record<number, PlotQuote>>({})
  const [whipKeys, setWhipKeys] = useState<Record<number, number>>({})
  const [workerCards, setWorkerCards] = useState<Record<number, ApiUserCard>>({})
  const [friends, setFriends] = useState<FriendSummary[]>([])
  const [addingFriend, setAddingFriend] = useState(false)
  const [visitId, setVisitId] = useState<string | null>(null)
  const [farm, setFarm] = useState<FriendFarmView | null>(null)
  const [friendsOpen, setFriendsOpen] = useState(false)
  const [bite, setBite] = useState<DogBiteReport | null>(null)
  const [shaking, setShaking] = useState(false)
  const isDark = useIsDark()

  useEffect(() => {
    const controller = new AbortController()
    fetchMe(controller.signal)
      .then(async (me) => {
        if (!me.isAdmin) {
          setLocked(true)
          return
        }
        setUserId(me.id)
        setPublicId(me.publicId)
        const [payload, list] = await Promise.all([
          fetchPlantation(me.id, controller.signal),
          fetchFriends(me.id, controller.signal),
        ])
        setData(payload)
        setFriends(list)
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (err instanceof ApiError && err.code === "feature_locked") {
          setLocked(true)
          return
        }
        setLoadError(err instanceof Error ? err.message : "种植园加载失败")
      })
    return () => controller.abort()
  }, [loadKey])

  const visitFarm = visitId && farm && farm.userId === visitId ? farm : null
  const swollenActive = (data?.swollenUntil ?? 0) > now
  // 串门时自家一键全收仍需更新。最后一个倒计时结束就停表。
  const growing = (plot: PlotSnapshot) => liveOf(plot, now)?.ready === false
  const ticking = swollenActive || data?.plots.some(growing) || visitFarm?.plots.some(growing)
  useEffect(() => {
    if (!ticking) return
    const tick = () => setNow(Date.now())
    tick()
    const id = window.setInterval(tick, 1000)
    return () => window.clearInterval(id)
  }, [ticking])

  useEffect(() => {
    applySwollenHandCursor(swollenActive)
  }, [swollenActive])
  useEffect(() => () => applySwollenHandCursor(false), [])

  const cardKey = [
    ...(data?.workers.map((w) => w.userCardId) ?? []),
    ...(data?.guard ? [data.guard.userCardId] : []),
  ].join(",")
  useEffect(() => {
    if (!userId || !cardKey) return
    const ids = cardKey.split(",").map(Number)
    const controller = new AbortController()
    fetchUserCards(userId, { ids, limit: ids.length, signal: controller.signal })
      .then((page) => {
        const map: Record<number, ApiUserCard> = {}
        for (const row of page.rows as ApiUserCard[]) map[row.userCardId] = row
        setWorkerCards(map)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [userId, cardKey])

  const notify = useCallback((text: string, tone: NoticeTone = "pink") => {
    const id = ++seq
    setNotices((list) => [{ id, text, tone }, ...list].slice(0, 3))
    window.setTimeout(() => setNotices((list) => list.filter((n) => n.id !== id)), 3200)
  }, [])

  const pushFloat = (float: Omit<PlotFloat, "id">) => {
    const id = ++seq
    setFloats((list) => [...list, { ...float, id }])
    window.setTimeout(() => setFloats((list) => list.filter((f) => f.id !== id)), 1300)
  }

  const showQuote = (slot: number, text: string) => {
    const key = ++seq
    setQuotes((q) => ({ ...q, [slot]: { key, text } }))
    window.setTimeout(() => {
      setQuotes((q) => {
        if (q[slot]?.key !== key) return q
        const next = { ...q }
        delete next[slot]
        return next
      })
    }, 2600)
  }

  const harvestBurst = (slot: number, pp: number) => {
    pushFloat({ slot, text: `+${pp} pp!`, tone: "pink", burst: { dx: -26, endX: -48 } })
    pushFloat({ slot, text: "丰收!", tone: "amber", burst: { dx: 24, endX: 44 } })
    pushFloat({ slot, text: "+pp", tone: "cyan", burst: { dx: 0, endX: 8 } })
  }

  const perform = async (task: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    try {
      await task()
    } catch (err) {
      notify(err instanceof Error ? err.message : "操作失败", "amber")
    } finally {
      setBusy(false)
    }
  }

  const confirmUnlock = (slot: number) =>
    userId &&
    perform(async () => {
      const res = await unlockPlot(userId)
      setData((prev) => ({ ...res.plantation, coins: res.coins, expPool: prev?.expPool ?? 0 }))
      setUnlockSlot(null)
      playSfx("pop")
      notify(`第 ${slot + 1} 号新土地已开垦完毕，快种点什么吧！`, "cyan")
    })

  const onPlant = (slot: number, cropId: CropId) =>
    userId &&
    perform(async () => {
      const res = await plantCrop(userId, slot, cropId)
      setData((prev) => ({ ...res.plantation, coins: res.coins, expPool: prev?.expPool ?? 0 }))
      setSeedSlot(null)
      playSfx("pop")
      notify(`种下 ${CROPS[cropId].name} 啦！长周期永不枯萎~`, "cyan")
    })

  const onWhip = (slot: number) =>
    userId &&
    perform(async () => {
      const res = await whipPlot(userId, slot)
      setData((prev) => ({ ...res.plantation, coins: prev?.coins ?? 0, expPool: prev?.expPool ?? 0 }))
      showQuote(slot, res.quote)
      setWhipKeys((keys) => ({ ...keys, [slot]: ++seq }))
      pushFloat({ slot, text: "+15%", tone: "cyan" })
      playSfx("whip")
    })

  const onHarvest = (slot: number) =>
    userId &&
    perform(async () => {
      const res = await harvestPlot(userId, slot)
      setData({ ...res.plantation, coins: res.coins, expPool: res.expPool })
      harvestBurst(slot, res.gained.displayPp)
      notify(`丰收！${gainText(res.gained)}`, "pink")
      playSfx("harvest")
    })

  const onHarvestAll = () =>
    userId &&
    perform(async () => {
      const readyPlots = (data?.plots ?? []).filter((p) => liveOf(p, now)?.ready && p.cropId)
      const res = await harvestAllPlots(userId)
      setData({ ...res.plantation, coins: res.coins, expPool: res.expPool })
      for (const plot of readyPlots) {
        if (!plot.cropId) continue
        harvestBurst(plot.slot, computeHarvestReward(plot.cropId, data?.yieldBonus ?? 0, plot.stolenPercent).displayPp)
      }
      notify(`一键全收 ${res.harvestedCount} 块：${gainText(res.gained)}`, "pink")
      playSfx("harvest")
    })

  const refreshMine = useCallback(async () => {
    if (!userId) return
    setData(await fetchPlantation(userId))
  }, [userId])

  const refreshFriends = useCallback(async () => {
    if (!userId) return
    setFriends(await fetchFriends(userId))
  }, [userId])

  useEffect(() => {
    if (!userId || !visitId) return
    const controller = new AbortController()
    fetchFriendFarm(userId, visitId, controller.signal)
      .then(setFarm)
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setVisitId(null)
        notify(err instanceof Error ? err.message : "串门失败", "amber")
      })
    return () => controller.abort()
  }, [userId, visitId, notify])

  const reloadFarm = async (friendId: string) => {
    if (!userId) return
    setFarm(await fetchFriendFarm(userId, friendId))
  }

  const shake = () => {
    setShaking(true)
    window.setTimeout(() => setShaking(false), 520)
  }

  const visit = (friendId: string) => {
    if (friendId === visitId) return
    setVisitId(friendId)
    setQuotes({})
    setWhipKeys({})
    setFloats([])
  }

  const goHome = () => {
    setVisitId(null)
    setFarm(null)
    setQuotes({})
    setWhipKeys({})
    setFloats([])
  }

  const onVisitWhip = (slot: number) =>
    userId &&
    visitId &&
    perform(async () => {
      const friendId = visitId
      const res = await whipFriendPlot(userId, friendId, slot)
      await refreshMine()
      await reloadFarm(friendId)
      showQuote(slot, res.quote)
      setWhipKeys((keys) => ({ ...keys, [slot]: ++seq }))
      pushFloat({ slot, text: "+15%", tone: "cyan" })
      playSfx("whip")
    })

  const onSteal = (slot: number) =>
    userId &&
    visitId &&
    perform(async () => {
      const friendId = visitId
      const res = await stealFriendPlot(userId, friendId, slot)
      await refreshMine()
      await reloadFarm(friendId)
      await refreshFriends()
      if (res.bitten) {
        setBite({
          friendName: res.friendName,
          dogName: res.dogName,
          dogCardId: res.dogCardId,
          cropName: res.cropName,
          penaltyGold: res.penalty,
        })
        shake()
        playSfx("bite")
        return
      }
      pushFloat({ slot, text: `顺走 +${res.loot.displayPp} pp!`, tone: "pink" })
      notify(`偷到 ${res.friendName} 的 ${res.loot.displayPp}pp：+${res.loot.coins} 金币 / +${res.loot.expPool} 经验池`, "pink")
      playSfx("harvest")
    })

  const onAddFriend = async (targetPublicId: number): Promise<boolean> => {
    if (!userId) return false
    setAddingFriend(true)
    try {
      await addFriend(userId, targetPublicId)
      await refreshFriends()
      notify("结成邻居啦！可以去串门了", "cyan")
      return true
    } catch (err) {
      notify(err instanceof Error ? err.message : "加邻居失败", "amber")
      return false
    } finally {
      setAddingFriend(false)
    }
  }

  const onSaveSignature = async (signature: string): Promise<boolean> => {
    if (!userId) return false
    try {
      const res = await setPlantationSignature(userId, signature)
      setData((prev) => ({ ...res.plantation, coins: prev?.coins ?? 0, expPool: prev?.expPool ?? 0 }))
      await refreshFriends()
      notify("签名已更新", "cyan")
      return true
    } catch (err) {
      notify(err instanceof Error ? err.message : "签名保存失败", "amber")
      return false
    }
  }

  const onWorkersSaved = async () => {
    setPickSeat(null)
    try {
      await refreshMine()
    } catch (err) {
      notify(err instanceof Error ? err.message : "刷新失败", "amber")
    }
  }

  if (locked) {
    return (
      <PlantStatus title="种植园还在内测">
        <p className="plant-muted">目前只对内测成员开放，正式开放会在公告里通知。先回去打远征、开卡包吧。</p>
      </PlantStatus>
    )
  }

  if (loadError) {
    return (
      <PlantStatus title="种植园没加载出来" alert>
        <p className="plant-muted">{loadError}</p>
        <button
          type="button"
          className="game-btn game-btn-cyan mt-3 px-4 py-2 rounded-xl text-sm font-black cursor-pointer"
          onClick={() => {
            setLoadError(null)
            setLoadKey((k) => k + 1)
          }}
        >
          重试
        </button>
      </PlantStatus>
    )
  }

  if (!data || !userId) {
    return (
      <PlantStatus title="正在打开种植园…" />
    )
  }

  const readyCount = data.plots.filter((p: PlotSnapshot) => liveOf(p, now)?.ready).length
  const seatIds: (number | null)[] = [0, 1, GUARD_SEAT].map((i) =>
    i === GUARD_SEAT ? (data.guard?.userCardId ?? null) : (data.workers.find((w) => w.slot === i)?.userCardId ?? null),
  )
  const shownPlots = visitFarm ? visitFarm.plots : data.plots
  const stationedSource = visitId ? visitFarm : data
  const swollenLeft = Math.max(0, Math.ceil((data.swollenUntil - now) / 1000))

  return (
    <main className="plant-page plant-scene relative min-h-screen pb-14 text-[#3f2210] dark:text-[#f7f2ff]">
      <SkyDecor isNight={isDark} />

      <div className={`relative z-10 max-w-[1400px] mx-auto px-3 sm:px-5 pt-3 ${shaking ? "plant-shake" : ""}`}>
        <BackToDesk />

        <header className="sticky top-2 z-30 mt-2 mb-4 rounded-2xl wood-grain border-2 border-[#7c451d] dark:border-[#6a4487] shadow-[0_6px_0_rgba(92,50,18,0.45)] dark:shadow-[0_6px_0_rgba(10,6,22,0.75),0_0_24px_rgba(217,72,138,0.22)] px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="relative px-3.5 py-1.5 rounded-xl bg-[#fff8e7] dark:bg-[#19122b] border-2 border-[#8c5228] dark:border-[#d9488a] shadow-[0_3px_0_#7c451d] flex items-center gap-2 shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-[#b45309] dark:bg-[#3cbadb]" />
            <h1 className="text-base sm:text-lg font-black tracking-tight text-[#d9488a] whitespace-nowrap">PP 种植园</h1>
            <span className="hidden md:inline h-4 w-[2px] rounded-full bg-[#d6a773] dark:bg-white/20" />
            <span className="hidden md:inline text-xs sm:text-sm font-extrabold text-[#5c3317] dark:text-[#fdf4ff] whitespace-nowrap truncate max-w-[260px]">
              {visitFarm ? `正在偷看【${visitFarm.name}】的院子` : "睡前种下，醒来收菜"}
            </span>
            <span className="w-1.5 h-1.5 rounded-full bg-[#b45309] dark:bg-[#3cbadb]" />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setFriendsOpen(true)}
              className="lg:hidden game-btn game-btn-cyan px-3 py-1.5 rounded-xl text-xs font-black inline-flex items-center gap-1 cursor-pointer"
            >
              <LuMapPin className="w-3.5 h-3.5" />
              <span>邻居街区</span>
            </button>
            <ResourcePill tone="gold" icon={<LuCoins className="w-3.5 h-3.5" />} label="金币" value={data.coins.toLocaleString()} />
            <ResourcePill tone="cyan" icon={<LuTicket className="w-3.5 h-3.5" />} label="经验池" value={data.expPool.toLocaleString()} />
            <ResourcePill tone="dark" icon={<LuZap className="w-3.5 h-3.5 text-[#3cbadb]" />} label="鞭子" value={`${data.whipRemaining}/${DAILY_WHIP_LIMIT}`} />
            <ResourcePill tone="pink" icon={<LuHand className="w-3.5 h-3.5" />} label="偷菜" value={`${visitFarm ? visitFarm.stealRemaining : data.stealRemaining}/${DAILY_STEAL_LIMIT}`} />
          </div>
        </header>

        {swollenActive && (
          <div className="rounded-2xl bg-gradient-to-r from-rose-500 via-[#d9488a] to-rose-500 text-white border-2 border-rose-900 shadow-[0_4px_0_#881337] px-4 py-2 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={SWOLLEN_HAND_PREVIEW_URI}
                alt="被咬肿的卡通手"
                className="w-8 h-8 shrink-0 bg-white/25 rounded-xl p-0.5 border border-white/40 animate-wiggle"
              />
              <span className="text-xs sm:text-sm font-black whitespace-nowrap">
                红肿消退中 <span className="font-num text-base text-yellow-200">{swollenLeft}s</span>
              </span>
              <span className="hidden md:inline text-xs font-semibold text-rose-50 truncate">
                偷菜被看门斑点狗啃肿了手，鼠标已裹满绷带（依然可以正常点击！）
              </span>
            </div>
            <span className="px-2.5 py-0.5 rounded-full bg-black/25 text-[11px] font-extrabold whitespace-nowrap shrink-0">
              正在敷冰袋
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-8 space-y-6">
            <section className="relative rounded-[30px] overflow-hidden border-[4px] border-[#7c451d] dark:border-[#5e3b7a] shadow-[0_10px_0_rgba(92,50,18,0.45),0_20px_36px_rgba(0,0,0,0.2)] dark:shadow-[0_10px_0_rgba(10,6,22,0.85),0_0_40px_rgba(60,186,219,0.14)]">
              <div className="bg-gradient-to-b from-[#96df85] to-[#63c95b] dark:from-[#1b1636] dark:to-[#183635] pt-2">
                <CourtyardFenceBanner isNight={isDark} />
              </div>

              <div className="courtyard-lawn relative px-4 sm:px-6 pt-3 pb-6">
                <div className="pointer-events-none absolute top-3 left-6 text-yellow-200/80 dark:text-[#3cbadb]/50 text-xs select-none">✦</div>
                <div className="pointer-events-none absolute bottom-3 right-8 text-pink-200/80 dark:text-[#d9488a]/50 text-xs select-none">✦</div>

                <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                  <div className="inline-flex items-center gap-2.5 px-4 py-2 rounded-2xl bg-[#fff8e7]/95 dark:bg-[#1e1533]/92 border-[2.5px] border-[#8c5228] dark:border-[#3cbadb] shadow-[0_4px_0_rgba(92,50,18,0.35)] dark:shadow-[0_4px_0_rgba(10,6,22,0.75)]">
                    <LuSparkles className="w-4 h-4 text-[#d9488a] shrink-0" />
                    <div>
                      <h2 className="text-sm sm:text-base font-black text-[#451a03] dark:text-white leading-tight">
                        {visitFarm ? `${visitFarm.name} 的 PP 种植院` : "我的 PP 立体种植院"}
                      </h2>
                      <p className="text-[11px] font-bold text-[#78350f] dark:text-[#7ce5ff] font-num">
                        {visitFarm
                          ? `${visitFarm.plots.filter((p) => p.unlocked).length}/${visitFarm.plots.length} 块田 · 串门中，只能偷熟地、帮抽鞭子`
                          : `${data.unlockedPlots}/${data.maxPlots} 块田 · 永不枯萎 · 当前提速 +${Math.round(data.speedBonus * 100)}%`}
                      </p>
                    </div>
                  </div>

                  {!visitFarm && (
                    <button
                      type="button"
                      onClick={onHarvestAll}
                      disabled={busy || readyCount === 0}
                      className={`game-btn px-5 py-2.5 rounded-2xl text-xs sm:text-sm font-black inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                        readyCount > 0 && !busy ? "game-btn-gold" : "game-btn-disabled"
                      }`}
                    >
                      <LuCheckCheck className="w-4 h-4" />
                      <span>一键全收{readyCount > 0 ? ` (${readyCount})` : ""}</span>
                    </button>
                  )}
                </div>

                {visitFarm && (
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#d9488a] bg-[#fdf2f8]/95 dark:bg-[#331430]/92 px-4 py-2.5 shadow-[0_3px_0_rgba(157,35,92,0.3)]">
                    <p className="text-xs font-black text-[#9d235c] dark:text-[#f9a8d4]">
                      {visitFarm.guard
                        ? `${visitFarm.guard.name} 正在门口死死盯着你！拦截率 ${Math.round(visitFarm.guard.interceptRate * 100)}%`
                        : "院门敞开，这里没有看门狗"}
                    </p>
                    <button
                      type="button"
                      onClick={goHome}
                      className="game-btn game-btn-pink px-3 py-1.5 rounded-xl text-xs font-black inline-flex items-center gap-1 cursor-pointer"
                    >
                      <LuHouse className="w-3.5 h-3.5" />
                      <span>飞回我的院子</span>
                    </button>
                  </div>
                )}

                {visitId && !visitFarm ? (
                  <p className="plant-muted py-10 text-center">串门中…</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-x-5 gap-y-4">
                    {shownPlots.map((plot) => (
                      <PlotCard
                        key={plot.slot}
                        mode={visitFarm ? "visit" : "own"}
                        plot={plot}
                        live={liveOf(plot, now)}
                        yieldBonus={visitFarm ? visitFarm.yieldBonus : data.yieldBonus}
                        whipRemaining={visitFarm ? visitFarm.whipRemaining : data.whipRemaining}
                        stealRemaining={visitFarm ? visitFarm.stealRemaining : 0}
                        busy={busy}
                        whipKey={whipKeys[plot.slot] ?? 0}
                        quote={quotes[plot.slot] ?? null}
                        floats={floats.filter((f) => f.slot === plot.slot)}
                        onUnlock={visitFarm ? noop : setUnlockSlot}
                        onSeed={visitFarm ? noop : setSeedSlot}
                        onWhip={visitFarm ? onVisitWhip : onWhip}
                        onHarvest={visitFarm ? noop : onHarvest}
                        onSteal={onSteal}
                      />
                    ))}
                  </div>
                )}
              </div>
            </section>

            {stationedSource && (
              <StationedPanel
                visiting={visitFarm !== null}
                ownerName={visitFarm?.name ?? ""}
                workers={stationedSource.workers}
                guard={stationedSource.guard}
                cardsById={workerCards}
                speedBonus={stationedSource.speedBonus}
                yieldBonus={stationedSource.yieldBonus}
                onSeat={setPickSeat}
              />
            )}
          </div>

          <div className="lg:col-span-4 space-y-5">
            <FriendSidebar
              friends={friends}
              visitingId={visitId}
              publicId={publicId}
              adding={addingFriend}
              mobileOpen={friendsOpen}
              onCloseMobile={() => setFriendsOpen(false)}
              onVisit={(friendId) => {
                visit(friendId)
                setFriendsOpen(false)
              }}
              onGoHome={goHome}
              onAdd={onAddFriend}
              signature={data.signature}
              onSaveSignature={onSaveSignature}
            />
            <WarReportBoard logs={data.logs} />
          </div>
        </div>
      </div>

      <SeedPickerModal
        slot={seedSlot}
        coins={data.coins}
        speedBonus={data.speedBonus}
        yieldBonus={data.yieldBonus}
        busy={busy}
        onClose={() => setSeedSlot(null)}
        onPick={onPlant}
      />

      <UnlockPlotModal
        slot={unlockSlot}
        coins={data.coins}
        busy={busy}
        onClose={() => setUnlockSlot(null)}
        onConfirm={confirmUnlock}
      />

      {pickSeat !== null && (
        <WorkerPicker
          userId={userId}
          seats={seatIds}
          seatIndex={pickSeat}
          onClose={() => setPickSeat(null)}
          onSaved={onWorkersSaved}
          onError={(message) => notify(message, "amber")}
        />
      )}

      <DogBiteModal report={bite} onClose={() => setBite(null)} />

      {notices.length > 0 && (
        <div aria-live="polite" className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-none">
          {notices.map((notice) => (
            <div key={notice.id} className={`px-4 py-2.5 rounded-2xl border-2 text-xs font-black ${NOTICE_TONE[notice.tone]}`}>
              {notice.text}
            </div>
          ))}
        </div>
      )}
    </main>
  )
}
