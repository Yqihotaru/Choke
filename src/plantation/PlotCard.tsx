import type { CSSProperties } from "react"
import { LuGift, LuHand, LuLock, LuPlus, LuShieldAlert, LuSparkles, LuZap } from "react-icons/lu"

import { CROPS, MAX_STEAL_PERCENT, WHIP_BOOST_RATIO, computeHarvestReward, type PlotSnapshot } from "@choke/shared/plantation"

import { CropArt } from "./CropArt"
import { LockedTarpSvg } from "./PlantationArt"
import { formatCountdown, type Live } from "./format"

const WHIP_PERCENT = Math.round(WHIP_BOOST_RATIO * 100)

export interface PlotFloat {
  id: number
  slot: number
  text: string
  tone: "pink" | "cyan" | "amber"
  /** 收获粒子：从田块中央向两侧飞散 */
  burst?: { dx: number; endX: number }
}

export interface PlotQuote {
  key: number
  text: string
}

export type PlotMode = "own" | "visit"

interface PlotCardProps {
  /** own 为自己的田（可播种、收获、抽鞭子）；visit 为串门看朋友的田（可偷菜、帮抽鞭子） */
  mode?: PlotMode
  plot: PlotSnapshot
  live: Live | null
  yieldBonus: number
  whipRemaining: number
  /** 串门时当天还能偷几次 */
  stealRemaining?: number
  busy: boolean
  /** 本块地最近一次抽鞭子的时间戳，变化时重播抖动和鞭影 */
  whipKey: number
  quote: PlotQuote | null
  floats: PlotFloat[]
  onUnlock: (slot: number) => void
  onSeed: (slot: number) => void
  onWhip: (slot: number) => void
  onHarvest: (slot: number) => void
  onSteal?: (slot: number) => void
}

const TONE: Record<PlotFloat["tone"], string> = {
  pink: "text-[#ff6cb0]",
  cyan: "text-[#3cbadb]",
  amber: "text-amber-300",
}

/** 迷你 SVG 圆形进度环（配合倒计时气泡悬浮在作物上方） */
function MiniProgressRing({ progress }: { progress: number }) {
  const r = 9
  const c = 2 * Math.PI * r
  const offset = c * (1 - Math.max(0, Math.min(1, progress)))
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" className="-rotate-90 shrink-0" aria-hidden="true">
      <circle cx="12" cy="12" r={r} fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="3.2" />
      <circle
        cx="12"
        cy="12"
        r={r}
        fill="none"
        stroke="#3cbadb"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={offset}
      />
    </svg>
  )
}

function FloatLayer({ floats }: { floats: PlotFloat[] }) {
  return (
    <>
      {floats.map((f) =>
        f.burst ? (
          <div key={f.id} className="pointer-events-none absolute inset-x-0 top-10 z-40 flex justify-center">
            <span
              style={{ "--fly-x": `${f.burst.dx}px`, "--fly-end-x": `${f.burst.endX}px` } as CSSProperties}
              className={`absolute font-num font-black text-base sm:text-lg drop-shadow-[0_2px_0_rgba(0,0,0,0.6)] whitespace-nowrap animate-fly-hud ${TONE[f.tone]}`}
            >
              {f.text}
            </span>
          </div>
        ) : (
          <span
            key={f.id}
            className={`pointer-events-none absolute top-14 left-1/2 z-40 font-num font-black text-2xl tracking-tight drop-shadow-[0_3px_0_rgba(20,10,30,0.85)] whitespace-nowrap animate-float-up ${TONE[f.tone]}`}
          >
            {f.text}
          </span>
        ),
      )}
    </>
  )
}

/** 串门看别人的田时，空地和未开垦的地只显示状态，不给任何操作入口 */
function VisitEmptyPlot({ unlocked }: { unlocked: boolean }) {
  return (
    <div className="relative pt-5 pb-2 flex flex-col items-center justify-end min-h-[252px]">
      <div
        className={`relative w-full h-[212px] rounded-[26px] border-[3px] flex items-center justify-center text-xs font-black ${
          unlocked
            ? "border-[#9a6337] dark:border-[#6a4431] bg-gradient-to-b from-[#d8a773] to-[#a8713e] dark:from-[#6d4831] dark:to-[#42281a] text-[#5c3114] dark:text-amber-100/80"
            : "border-[#5b4d42] dark:border-[#3c334a] bg-gradient-to-b from-[#9c9286] to-[#696057] dark:from-[#3d3649] dark:to-[#221d2b] text-white/85"
        }`}
      >
        {unlocked ? "空置松土" : "主人尚未开垦"}
      </div>
      {unlocked && (
        <p className="absolute -bottom-0.5 left-0 right-0 text-center text-[11px] font-bold text-[#5c3114]/75 dark:text-amber-100/60">好友还没种新作物</p>
      )}
    </div>
  )
}

/**
 * 立体泥土田块：荒地（帆布铁链）→ 松土（点我播种）→ 生长中（倒计时）→ 成熟（金光收获）
 * 串门模式下：成熟的地显示偷菜入口，生长中的地可以帮抽鞭子
 */
export function PlotCard({
  mode = "own",
  plot,
  live,
  yieldBonus,
  whipRemaining,
  stealRemaining = 0,
  busy,
  whipKey,
  quote,
  floats,
  onUnlock,
  onSeed,
  onWhip,
  onHarvest,
  onSteal,
}: PlotCardProps) {
  const slot = plot.slot
  const visit = mode === "visit"

  if (visit && (!plot.unlocked || !plot.cropId || !live)) {
    return <VisitEmptyPlot unlocked={plot.unlocked} />
  }

  if (!plot.unlocked) {
    return (
      <div className="relative pt-5 pb-2 flex flex-col items-center justify-end min-h-[252px]">
        <div
          role="button"
          tabIndex={0}
          onClick={() => onUnlock(slot)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault()
              onUnlock(slot)
            }
          }}
          className="group relative w-full h-[212px] rounded-[26px] overflow-hidden border-[3px] border-[#5b4d42] dark:border-[#3c334a] bg-gradient-to-b from-[#9c9286] via-[#877c70] to-[#696057] dark:from-[#3d3649] dark:via-[#2e2838] dark:to-[#221d2b] shadow-[0_8px_0_#4a3f36,0_12px_18px_rgba(0,0,0,0.22)] dark:shadow-[0_8px_0_#16121f,0_12px_20px_rgba(0,0,0,0.45)] flex flex-col items-center justify-center p-4 transition-transform hover:-translate-y-1 active:translate-y-0.5 cursor-pointer"
        >
          <div
            className="absolute inset-0 opacity-20 pointer-events-none"
            style={{
              backgroundImage: "repeating-linear-gradient(135deg, #fff 0px, #fff 10px, transparent 10px, transparent 22px)",
            }}
          />
          <LockedTarpSvg />

          <div className="relative z-10 -rotate-2 group-hover:rotate-0 transition-transform flex flex-col items-center">
            <div className="px-4 py-2.5 rounded-xl bg-gradient-to-b from-[#f6d69f] to-[#daa560] dark:from-[#493459] dark:to-[#332242] border-[2.5px] border-[#6b3e19] dark:border-[#9f7aea] shadow-[0_4px_0_#593112] dark:shadow-[0_4px_0_#1a1026] text-center">
              <div className="flex items-center justify-center gap-1.5 text-xs font-black text-[#5c3114] dark:text-[#fdf4ff]">
                <LuLock className="w-3.5 h-3.5 text-[#b45309] dark:text-[#facc15]" />
                <span>第 {slot + 1} 号荒地</span>
              </div>
              <p className="mt-1 text-xs font-black text-[#b45309] dark:text-[#fcd34d] font-num">
                {plot.unlockCost ?? 0} 金币开垦
              </p>
            </div>
            <div className="w-2.5 h-6 bg-[#7c451d] dark:bg-[#312040] border-x-2 border-b-2 border-[#4d280f] rounded-b" />
          </div>
        </div>
      </div>
    )
  }

  if (!plot.cropId || !live) {
    return (
      <div className="relative pt-5 pb-2 flex flex-col items-center justify-end min-h-[252px]">
        <FloatLayer floats={floats} />
        <div
          role="button"
          tabIndex={0}
          onClick={() => onSeed(slot)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault()
              onSeed(slot)
            }
          }}
          className="group relative w-full h-[212px] rounded-[26px] border-[3px] border-[#9a6337] dark:border-[#6a4431] bg-gradient-to-b from-[#d8a773] via-[#c48d57] to-[#a8713e] dark:from-[#6d4831] dark:via-[#583724] dark:to-[#42281a] shadow-[0_8px_0_#7d4b24,inset_0_5px_12px_rgba(255,234,200,0.35),0_12px_18px_rgba(0,0,0,0.18)] dark:shadow-[0_8px_0_#2c1910,inset_0_4px_10px_rgba(255,210,170,0.12),0_12px_20px_rgba(0,0,0,0.45)] flex flex-col items-center justify-center p-4 transition-all hover:-translate-y-1 hover:brightness-105 cursor-pointer"
        >
          <div className="pointer-events-none absolute inset-4 rounded-2xl border-2 border-dashed border-[#8a5429]/30 dark:border-amber-200/15 flex flex-col justify-evenly px-3 opacity-70">
            <div className="h-1.5 rounded-full bg-[#8a5429]/22 dark:bg-black/25" />
            <div className="h-1.5 rounded-full bg-[#8a5429]/22 dark:bg-black/25" />
            <div className="h-1.5 rounded-full bg-[#8a5429]/22 dark:bg-black/25" />
          </div>

          <div className="relative z-10 flex flex-col items-center">
            <div className="px-4 py-2 rounded-xl bg-gradient-to-b from-[#fff8e7] to-[#f4deb4] dark:from-[#382952] dark:to-[#271d3d] border-[2.5px] border-[#8c5228] dark:border-[#d9488a] shadow-[0_4px_0_#6b3c1b] dark:shadow-[0_4px_0_#160e26] flex items-center gap-1.5 animate-wiggle">
              <span className="w-6 h-6 rounded-lg bg-[#d9488a] text-white flex items-center justify-center shadow-inner">
                <LuPlus className="w-4 h-4" />
              </span>
              <span className="text-xs font-black text-[#5c3114] dark:text-[#fdf4ff] whitespace-nowrap">点我播种</span>
            </div>
            <div className="w-2.5 h-6 bg-[#7c451d] dark:bg-[#2a1d3d] border-x-2 border-b-2 border-[#4d280f] rounded-b" />
          </div>

          <span className="relative z-10 mt-1 text-[11px] font-bold text-[#5c3114]/80 dark:text-amber-100/75">
            永不枯萎 · 自由选种
          </span>
        </div>
      </div>
    )
  }

  const cropId = plot.cropId
  const crop = CROPS[cropId]
  const reward = computeHarvestReward(cropId, yieldBonus)
  const ready = live.ready
  const stealBlocked = visit && (busy || stealRemaining <= 0 || plot.stolenPercent >= MAX_STEAL_PERCENT)
  const isProtected = visit && plot.stolenPercent >= MAX_STEAL_PERCENT
  const onReady = () => (visit ? onSteal?.(slot) : onHarvest(slot))
  const isFresh = !ready && live.progress < 0.2
  const progressPercent = Math.min(100, Math.floor(live.progress * 100))

  const soilClass = ready
    ? "border-[#f59e0b] dark:border-[#facc15] bg-gradient-to-b from-[#a86a34] via-[#8b5022] to-[#6c3b15] dark:from-[#6b4226] dark:via-[#52301b] dark:to-[#3b2011] shadow-[0_8px_0_#592e0d,inset_0_0_24px_rgba(250,204,21,0.45),0_12px_22px_rgba(245,158,11,0.35)] animate-soil-glow"
    : isFresh
      ? "border-[#9a6337] dark:border-[#6a4431] bg-gradient-to-b from-[#d29f6a] via-[#bc844f] to-[#9b6534] dark:from-[#68452f] dark:via-[#543523] dark:to-[#3f2618] shadow-[0_8px_0_#72441e,inset_0_4px_10px_rgba(255,234,200,0.3),0_12px_18px_rgba(0,0,0,0.2)]"
      : "border-[#6b3f20] dark:border-[#4c2d1e] bg-gradient-to-b from-[#965f36] via-[#7c4a26] to-[#5e3418] dark:from-[#543423] dark:via-[#422719] dark:to-[#301b10] shadow-[0_8px_0_#47250e,inset_0_4px_12px_rgba(60,186,219,0.18),0_12px_18px_rgba(0,0,0,0.24)]"

  return (
    <div className="relative pt-5 pb-2 flex flex-col items-center justify-end min-h-[252px] select-none">
      <FloatLayer floats={floats} />

      {quote && (
        <div
          key={`quote-${quote.key}`}
          className="pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 z-30 max-w-[96%] px-3 py-1.5 rounded-2xl bg-[#fffbeb] dark:bg-[#221738] text-[#5c3114] dark:text-[#fdf4ff] border-2 border-[#d9488a] text-xs font-black shadow-[0_4px_0_rgba(157,35,92,0.35)] whitespace-nowrap truncate"
        >
          {quote.text}
        </div>
      )}

      <div key={`jelly-${whipKey}`} className={`w-full ${whipKey > 0 ? "animate-choke-jelly" : ""}`}>
        <div
          onClick={ready && (!visit || !stealBlocked) ? onReady : undefined}
          className={`relative w-full h-[212px] rounded-[26px] border-[3px] px-3.5 pt-2 pb-3 flex flex-col items-center justify-between transition-transform ${soilClass} ${
            ready ? "cursor-pointer hover:-translate-y-1" : ""
          }`}
        >
          {whipKey > 0 && (
            <div key={`slash-${whipKey}`} className="pointer-events-none absolute inset-0 overflow-hidden rounded-[22px] z-30">
              <div className="animate-whip-slash absolute -inset-y-10 left-0 w-16 bg-gradient-to-r from-transparent via-white to-transparent opacity-95 shadow-[0_0_24px_#ffffff]" />
            </div>
          )}

          <div className="pointer-events-none absolute inset-x-5 bottom-12 flex justify-between opacity-35">
            <span className="w-3 h-1.5 rounded-full bg-[#3b1f0b]" />
            <span className="w-2 h-1.5 rounded-full bg-[#3b1f0b]" />
            <span className="w-4 h-1.5 rounded-full bg-[#3b1f0b]" />
          </div>

          <div className="relative z-20 -mt-6 flex items-center justify-center">
            {ready ? (
              <div className="animate-bubble-hop px-3 py-1 rounded-full bg-gradient-to-b from-[#fef08a] via-[#facc15] to-[#f59e0b] text-[#451a03] border-2 border-[#92400e] shadow-[0_4px_0_#92400e,0_0_16px_rgba(250,204,21,0.6)] flex items-center gap-1.5 text-xs font-black whitespace-nowrap">
                <LuGift className="w-3.5 h-3.5 text-[#be185d]" />
                <span className="font-num">+{reward.displayPp} pp!</span>
                <LuSparkles className="w-3.5 h-3.5 text-[#be185d]" />
              </div>
            ) : (
              <div className="px-2.5 py-1 rounded-full bg-[#1a132b]/82 backdrop-blur-sm border-2 border-[#3cbadb]/85 text-white shadow-md flex items-center gap-1.5 text-[11px] font-bold whitespace-nowrap">
                <MiniProgressRing progress={live.progress} />
                <span className="font-num text-[#7ce5ff]">{formatCountdown(live.remaining)}</span>
                <span className="font-num text-white/80">{progressPercent}%</span>
              </div>
            )}
          </div>

          <div className="relative z-10 -my-2 flex flex-col items-center justify-center">
            <CropArt cropId={cropId} growth={live.progress} mature={ready} size={102} />
          </div>

          <div className="relative z-20 w-full space-y-1.5">
            <div className="flex items-center justify-between gap-1 px-1">
              <span className="text-xs font-black text-[#fffbeb] drop-shadow-[0_1.5px_0_rgba(40,18,5,0.9)] truncate">
                {crop.name}
              </span>
              {ready ? (
                <span
                  title={plot.stolenBy.length > 0 ? `被顺走：${plot.stolenBy.join("、")}` : undefined}
                  className="text-[11px] font-extrabold text-amber-200 drop-shadow-[0_1px_0_rgba(40,18,5,0.9)] font-num truncate"
                >
                  {plot.stolenPercent > 0
                    ? `被顺走 ${plot.stolenPercent}%`
                    : [
                        reward.coins > 0 ? `${reward.coins}金` : null,
                        reward.expPool > 0 ? `${reward.expPool}经验` : null,
                        reward.normalPacks > 0 ? `${reward.normalPacks}包` : null,
                      ]
                        .filter(Boolean)
                        .join("+")}
                </span>
              ) : (
                <span className="text-[11px] font-extrabold text-amber-100/90 drop-shadow-[0_1px_0_rgba(40,18,5,0.9)] font-num">
                  +{reward.displayPp} pp
                </span>
              )}
            </div>

            {ready && visit ? (
              isProtected ? (
                <div className="w-full py-1.5 px-2.5 rounded-xl bg-slate-900/75 border-2 border-slate-500 text-slate-200 text-[11px] font-black flex items-center justify-center gap-1 whitespace-nowrap">
                  <LuShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>主人已设防，偷不动了</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onReady()
                  }}
                  disabled={stealBlocked}
                  className={`game-btn w-full py-1.5 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed ${
                    stealBlocked ? "game-btn-disabled" : "game-btn-pink"
                  }`}
                >
                  <LuHand className="w-3.5 h-3.5" />
                  <span>{stealRemaining <= 0 ? "今日偷菜次数已光" : "顺手偷菜"}</span>
                </button>
              )
            ) : ready ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onHarvest(slot)
                }}
                disabled={busy}
                className="game-btn game-btn-gold w-full py-1.5 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
              >
                <LuGift className="w-3.5 h-3.5" />
                <span>立即收获</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onWhip(slot)}
                disabled={busy || whipRemaining <= 0}
                title={whipRemaining <= 0 ? "今天的鞭子抽完了" : `抽一鞭子，推进 ${WHIP_PERCENT}%`}
                className={`game-btn w-full py-1.5 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer ${
                  whipRemaining > 0 && !busy ? "game-btn-cyan" : "game-btn-disabled"
                }`}
              >
                <LuZap className="w-3.5 h-3.5" />
                <span>{whipRemaining > 0 ? (visit ? `帮他抽鞭子 +${WHIP_PERCENT}%` : `抽一鞭子 +${WHIP_PERCENT}%`) : "今日鞭子已用光"}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
