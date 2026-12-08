import { useEffect, useState, type ReactNode } from "react"
import { LuArrowLeftRight, LuPlus, LuShieldAlert, LuSparkles, LuTrendingUp } from "react-icons/lu"

import { GameCardFace } from "@/card/GameCardFace"
import { toFace, type ApiUserCard } from "@/desk/session/api"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import { rarityName } from "@/i18n/rarity"
import { DAILY_WHIP_LIMIT, type GuardSnapshot, type WorkerSnapshot } from "@choke/shared/plantation"

import { CardDefFace } from "./CardDefFace"
import { DogBoneIcon, SpottedDogIcon } from "./DogIcons"
import { GUARD_SEAT } from "./api"

/** 打工立牌偶尔冒出的摸鱼/加油小气泡 */
const WORKER_CHATTER = [
  "努力浇水中，别扣工资！",
  "刚才差点 Choke 了一下…",
  "DT 加速拉满，稳稳的！",
  "偷偷摸 3 秒鱼不会被发现吧",
  "今天这茬必出高星 pp！",
  "手速热身完毕，随时出货！",
]

/** 去好友家时对方看门狗的盯人警告台词 */
const GUARD_DOG_WARNINGS = [
  "盯——别动我家熟地！",
  "敢伸手我就把你咬肿！",
  "汪！我都看见你贼眉鼠眼了！",
  "HD 隐身巡逻中，劝你三思…",
]

interface StationedPanelProps {
  workers: WorkerSnapshot[]
  guard: GuardSnapshot | null
  cardsById: Record<number, ApiUserCard>
  speedBonus: number
  yieldBonus: number
  /** 串门看朋友的木屋：只读，不能派驻 */
  visiting?: boolean
  ownerName?: string
  onSeat?: (index: number) => void
}

function Bubble({ text }: { text: string }) {
  return (
    <span className="pointer-events-none absolute -top-3 left-1/2 -translate-x-1/2 z-10 max-w-[92%] px-2.5 py-1 rounded-2xl bg-[#fffbeb] dark:bg-[#221738] text-[#5c3114] dark:text-[#fdf4ff] border-2 border-[#d9488a] text-[11px] font-black whitespace-nowrap truncate shadow-[0_3px_0_rgba(157,35,92,0.35)]">
      {text}
    </span>
  )
}

function Placeholder({ icon }: { icon: ReactNode }) {
  return <div className="min-h-[92px] rounded-2xl bg-[#fde2e8] dark:bg-[#3b1a2e] flex items-center justify-center">{icon}</div>
}

/** 院子旁边的打工木屋（2 个工位）和看门斑点狗窝（1 席），两栏布局同原型；串门时只读 */
export function StationedPanel({
  workers,
  guard,
  cardsById,
  speedBonus,
  yieldBonus,
  visiting = false,
  ownerName = "",
  onSeat,
}: StationedPanelProps) {
  const [tick, setTick] = useState(0)

  useEffect(() => {
    const timer = window.setInterval(() => setTick((t) => t + 1), 5500)
    return () => window.clearInterval(timer)
  }, [])

  const seats: (WorkerSnapshot | null)[] = [0, 1].map((i) => workers.find((w) => w.slot === i) ?? null)
  const activeBubble = tick % 2
  const workerQuote = WORKER_CHATTER[tick % WORKER_CHATTER.length]
  const guardWarning = GUARD_DOG_WARNINGS[tick % GUARD_DOG_WARNINGS.length]
  const guardCard = guard ? cardsById[guard.userCardId] : undefined
  const seatable = !visiting && Boolean(onSeat)
  const pick = (index: number) => {
    if (seatable) onSeat?.(index)
  }
  const guardHd = guard?.mods.includes("HD") ?? false
  const guardRate = guard ? Math.round(guard.interceptRate * 100) : 0

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
      <section className="xl:col-span-7 relative rounded-3xl overflow-visible paper-panel border-[3px] border-[#8c5228] dark:border-[#6a4487] shadow-[0_7px_0_rgba(110,60,22,0.4)] dark:shadow-[0_7px_0_rgba(10,6,24,0.75)] flex flex-col">
        <div
          className="relative rounded-t-[20px] px-4 py-3 border-b-[3px] border-[#7c451d] dark:border-[#4c2e6b] overflow-hidden"
          style={{
            backgroundImage: "repeating-linear-gradient(90deg, #d9488a 0px, #d9488a 24px, #fff4e0 24px, #fff4e0 48px)",
          }}
        >
          <div className="absolute inset-0 bg-gradient-to-b from-white/15 to-black/25 pointer-events-none" />
          <div className="relative flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xl bg-[#fff8e7] dark:bg-[#1e1533] border-2 border-[#7c451d] dark:border-[#d9488a] shadow-[0_3px_0_#5c3114] dark:shadow-[0_3px_0_#120b24]">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M14 4 L20 10 L17 13 L11 7 Z" fill="#3cbadb" stroke="#0f172a" strokeWidth="1.8" strokeLinejoin="round" />
                <path d="M13 11 L5 19" stroke="#92400e" strokeWidth="2.8" strokeLinecap="round" />
                <circle cx="5" cy="19" r="2" fill="#f59e0b" />
              </svg>
              <h2 className="text-sm font-black text-[#5c3114] dark:text-[#fdf4ff] whitespace-nowrap">
                {visiting ? `${ownerName} 的打工木屋` : "打工木屋"}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="px-2.5 py-1 rounded-xl bg-[#ecfeff] dark:bg-[#112438] border-2 border-[#0e8db0] dark:border-[#3cbadb] text-[11px] font-black text-cyan-900 dark:text-[#5ad1ee] shadow-sm inline-flex items-center gap-1 whitespace-nowrap">
                <LuSparkles className="w-3.5 h-3.5" />
                <span>加速</span>
                <strong className="font-num">+{Math.round(speedBonus * 100)}%</strong>
              </span>
              <span className="px-2.5 py-1 rounded-xl bg-[#fdf2f8] dark:bg-[#2c1530] border-2 border-[#d9488a] text-[11px] font-black text-[#9d235c] dark:text-[#f9a8d4] shadow-sm inline-flex items-center gap-1 whitespace-nowrap">
                <LuTrendingUp className="w-3.5 h-3.5" />
                <span>产量</span>
                <strong className="font-num">+{Math.round(yieldBonus * 100)}%</strong>
              </span>
            </div>
          </div>
        </div>

        <div className="p-4 pt-7 flex-1 grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
          {seats.map((worker, index) => {
            const card = worker && !visiting ? cardsById[worker.userCardId] : undefined
            const showChatter = Boolean(worker) && activeBubble === index
            return (
              <div key={index} className="flex flex-col justify-between gap-2.5">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-black text-[#78350f] dark:text-amber-200/90">工位 #{index + 1}</span>
                  {seatable && (
                    <button
                      type="button"
                      onClick={() => pick(index)}
                      className="game-btn game-btn-wood px-2.5 py-1 rounded-lg text-[11px] font-extrabold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      <LuArrowLeftRight className="w-3 h-3" />
                      <span>{worker ? "换人" : "派驻"}</span>
                    </button>
                  )}
                </div>

                {worker ? (
                  <div
                    role={seatable ? "button" : undefined}
                    tabIndex={seatable ? 0 : undefined}
                    onClick={() => pick(index)}
                    onKeyDown={(e) => {
                      if (seatable && (e.key === "Enter" || e.key === " ")) {
                        e.preventDefault()
                        pick(index)
                      }
                    }}
                    className={`relative rounded-2xl ${seatable ? "cursor-pointer" : ""}`}
                    style={{ outline: `3px solid ${RARITY_COLOR[worker.rarity]}`, outlineOffset: 2 }}
                  >
                    {visiting ? (
                      <CardDefFace cardId={worker.cardId} fallback={<Placeholder icon={<LuPlus className="w-6 h-6 text-[#8c5228]" />} />} />
                    ) : card ? (
                      <GameCardFace card={toFace(card)} thumbnail />
                    ) : null}
                    <div className="mt-1.5 text-[11px] font-extrabold text-[#78350f] dark:text-amber-100 truncate">
                      {worker.name} · Lv{worker.level} · {rarityName(worker.rarity, "zh")}
                    </div>
                    <div className="text-[11px] font-bold text-[#8c5228] dark:text-[#7ce5ff] font-num">
                      加速+{Math.round(worker.speedBonus * 100)}% · 产量+{Math.round(worker.yieldBonus * 100)}%
                    </div>
                    {showChatter && !visiting && <Bubble text={workerQuote} />}
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={!seatable}
                    onClick={() => pick(index)}
                    className={`min-h-[92px] rounded-2xl border-2 border-dashed border-[#b45309]/45 dark:border-white/20 bg-[#f6ebd4]/70 dark:bg-white/[0.04] flex flex-col items-center justify-center gap-1 text-xs font-extrabold text-[#8c5228] dark:text-slate-300 transition-colors ${
                      seatable ? "hover:border-[#d9488a] hover:text-[#d9488a] cursor-pointer" : "cursor-default"
                    }`}
                  >
                    <LuPlus className="w-5 h-5" />
                    <span>{visiting ? "空置工位" : "插一张打工立牌"}</span>
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </section>

      <section className="xl:col-span-5 relative rounded-3xl overflow-visible bg-gradient-to-b from-[#fff1f5] to-[#ffe4ec] dark:from-[#291736] dark:to-[#1e1229] border-[3px] border-[#be185d] dark:border-[#d9488a] shadow-[0_7px_0_rgba(157,23,77,0.45)] dark:shadow-[0_7px_0_rgba(10,5,20,0.8)] flex flex-col">
        <div className="relative rounded-t-[20px] px-4 py-3 bg-gradient-to-r from-[#e11d48] via-[#d9488a] to-[#e11d48] border-b-[3px] border-[#9d174d] text-white">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-white/95 border-2 border-[#831843] shadow-sm flex items-center justify-center shrink-0">
                <SpottedDogIcon size={34} />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-black truncate flex items-center gap-1.5">
                  <span>看门斑点狗窝</span>
                  <DogBoneIcon className="w-6 h-3.5 shrink-0" />
                </h2>
                <p className="text-[11px] font-bold text-pink-100 font-num">
                  {guard ? `拦截率 ${guardRate}%${guardHd ? " · HD 潜行反侦察" : ""}` : "还没派驻看门狗"}
                </p>
              </div>
            </div>

            {seatable && (
              <button
                type="button"
                onClick={() => pick(GUARD_SEAT)}
                className="game-btn game-btn-gold px-2.5 py-1 rounded-xl text-[11px] font-black inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LuArrowLeftRight className="w-3 h-3" />
                <span>{guard ? "换狗" : "派驻"}</span>
              </button>
            )}
          </div>
        </div>

        <div className="p-4 pt-7 flex-1 flex flex-col justify-end">
          {guard ? (
            <div
              role={seatable ? "button" : undefined}
              tabIndex={seatable ? 0 : undefined}
              onClick={() => pick(GUARD_SEAT)}
              onKeyDown={(e) => {
                if (seatable && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault()
                  pick(GUARD_SEAT)
                }
              }}
              className={`relative mx-auto w-full max-w-[200px] rounded-2xl ${seatable ? "cursor-pointer" : ""}`}
              style={{ outline: `3px solid ${RARITY_COLOR[guard.rarity]}`, outlineOffset: 2 }}
            >
              {visiting ? (
                <CardDefFace
                  cardId={guard.cardId}
                  fallback={<Placeholder icon={<SpottedDogIcon size={44} />} />}
                />
              ) : guardCard ? (
                <GameCardFace card={toFace(guardCard)} thumbnail />
              ) : (
                <Placeholder icon={<LuShieldAlert className="w-8 h-8 text-[#be123c] dark:text-rose-300" />} />
              )}
              <div className="mt-1.5 text-[11px] font-extrabold text-[#78350f] dark:text-amber-100 truncate">
                {guard.name} · Lv{guard.level} · {rarityName(guard.rarity, "zh")}
              </div>
              <div className="text-[11px] font-bold text-[#be123c] dark:text-rose-300 font-num">
                抓捕拦截率 {guardRate}%{guardHd ? " (HD+12%)" : ""}
              </div>
              <Bubble text={visiting ? guardWarning : guardHd ? "HD 隐身蹲草丛中…" : "汪！谁敢来偷菜！"} />
            </div>
          ) : (
            <button
              type="button"
              disabled={!seatable}
              onClick={() => pick(GUARD_SEAT)}
              className={`min-h-[96px] rounded-2xl border-2 border-dashed border-[#d9488a]/55 bg-white/60 dark:bg-white/[0.04] flex flex-col items-center justify-center gap-1.5 text-xs font-extrabold text-[#be185d] dark:text-pink-300 transition-colors ${
                seatable ? "hover:bg-white/90 dark:hover:bg-white/10 cursor-pointer" : "cursor-default"
              }`}
            >
              <LuShieldAlert className="w-5 h-5" />
              <span>{visiting ? "狗窝空着！快来白嫖熟地！" : "派 1 张卡牌守门防偷"}</span>
            </button>
          )}
        </div>
      </section>

      <p className="xl:col-span-12 px-1 text-[11px] font-bold text-[#78350f]/75 dark:text-slate-400">
        每日最多抽 {DAILY_WHIP_LIMIT} 次鞭子 · 看门狗在朋友串门时会咬住偷菜的人
      </p>
    </div>
  )
}
