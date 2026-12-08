import { LuClock, LuCoins, LuSprout, LuX } from "react-icons/lu"

import {
  CROP_IDS,
  CROPS,
  computeHarvestReward,
  effectiveDurationMs,
  type CropId,
} from "@choke/shared/plantation"

import { CropArt } from "./CropArt"
import { formatCountdown } from "./format"

interface SeedPickerModalProps {
  /** 为 null 时关闭 */
  slot: number | null
  coins: number
  speedBonus: number
  yieldBonus: number
  busy: boolean
  onClose: () => void
  onPick: (slot: number, cropId: CropId) => void
}

/** 选种小抽屉：木质手账质感 + 4 种作物种子袋卡片 */
export function SeedPickerModal({ slot, coins, speedBonus, yieldBonus, busy, onClose, onPick }: SeedPickerModalProps) {
  if (slot === null) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-3xl paper-panel border-[3px] border-[#8c5228] dark:border-[#d9488a] shadow-[0_12px_0_rgba(80,40,15,0.45),0_24px_48px_rgba(0,0,0,0.45)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="wood-grain px-5 py-3.5 border-b-[3px] border-[#6b3c1b] dark:border-[#593a75] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#4ade80] border-2 border-[#14532d] shadow-[0_3px_0_#14532d] flex items-center justify-center text-[#14532d]">
              <LuSprout className="w-5 h-5" />
            </span>
            <div>
              <h3 className="text-base font-black text-white drop-shadow-[0_1.5px_0_rgba(0,0,0,0.45)]">
                选种小抽屉 · 第 {slot + 1} 号松土
              </h3>
              <p className="text-[11px] font-bold text-amber-100 dark:text-pink-100">
                永不枯萎 · 当前打工加成：加速 +{Math.round(speedBonus * 100)}% / 产量 +{Math.round(yieldBonus * 100)}%
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭选种抽屉"
            className="game-btn game-btn-wood w-9 h-9 rounded-xl flex items-center justify-center shrink-0 cursor-pointer"
          >
            <LuX className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5 max-h-[75vh] overflow-y-auto">
          {CROP_IDS.map((cropId) => {
            const def = CROPS[cropId]
            const gain = computeHarvestReward(cropId, yieldBonus)
            const canAfford = coins >= def.seedCost
            const boostedMs = effectiveDurationMs(cropId, speedBonus)

            return (
              <div
                key={cropId}
                className={`rounded-2xl p-4 border-[2.5px] flex flex-col justify-between gap-3 transition-transform ${
                  canAfford
                    ? "bg-white/90 dark:bg-[#2c2242] border-[#d6a773] dark:border-[#6a4c93] shadow-[0_5px_0_rgba(140,82,40,0.25)] dark:shadow-[0_5px_0_rgba(10,6,20,0.65)]"
                    : "bg-slate-100/70 dark:bg-white/[0.04] border-slate-300 dark:border-white/10 opacity-60"
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="w-[72px] h-[72px] rounded-2xl bg-[#f4fae8] dark:bg-[#191529] border-2 border-[#86efac] dark:border-[#3cbadb]/40 flex items-center justify-center shrink-0">
                    <CropArt cropId={cropId} growth={1} mature size={68} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <h4 className="text-sm font-black text-[#451a03] dark:text-white truncate">{def.name}</h4>
                      <span className="px-2 py-0.5 rounded-full bg-[#d9488a]/15 text-[#d9488a] dark:text-[#f472b6] font-num text-xs font-black shrink-0">
                        +{gain.displayPp} pp!
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] font-medium text-[#78350f]/85 dark:text-slate-300 leading-relaxed">
                      {def.desc}
                    </p>
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t-2 border-dashed border-[#e5caa4] dark:border-white/10">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-extrabold text-[#5c3114] dark:text-amber-200">
                      产出：{gain.coins} 金 / {gain.expPool} 经验
                      {gain.normalPacks > 0 ? ` / ${gain.normalPacks} 包` : ""}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0e7490] dark:text-[#5ad1ee] font-num whitespace-nowrap">
                      <LuClock className="w-3 h-3" />
                      {Math.round(def.durationMs / 3600_000)}h
                      {speedBonus > 0 ? `→${formatCountdown(boostedMs)}` : ""}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={!canAfford || busy}
                    onClick={() => onPick(slot, cropId)}
                    className={`game-btn w-full py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                      canAfford && !busy ? (def.seedCost === 0 ? "game-btn-cyan" : "game-btn-pink") : "game-btn-disabled"
                    }`}
                  >
                    {def.seedCost === 0 ? (
                      <span>免费种下 {def.name}</span>
                    ) : (
                      <>
                        <LuCoins className="w-3.5 h-3.5" />
                        <span className="font-num">{def.seedCost}</span>
                        <span>金币种下</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
