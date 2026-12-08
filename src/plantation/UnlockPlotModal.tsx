import { LuCoins, LuLockOpen, LuX } from "react-icons/lu"

import { PLOT_UNLOCK_COSTS } from "@choke/shared/plantation"

interface UnlockPlotModalProps {
  /** 为 null 时关闭 */
  slot: number | null
  coins: number
  busy: boolean
  onClose: () => void
  onConfirm: (slot: number) => void
}

/** 点击荒地铁链木牌弹出的「开垦确认木牌弹窗」 */
export function UnlockPlotModal({ slot, coins, busy, onClose, onConfirm }: UnlockPlotModalProps) {
  if (slot === null) return null

  const cost = PLOT_UNLOCK_COSTS[slot] ?? 0
  const canAfford = coins >= cost

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4" onClick={onClose}>
      <div
        className="w-full max-w-sm rounded-3xl paper-panel border-[3px] border-[#8c5228] dark:border-[#f59e0b] shadow-[0_10px_0_rgba(80,40,15,0.45),0_22px_48px_rgba(0,0,0,0.45)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="wood-grain px-5 py-3.5 border-b-[3px] border-[#6b3c1b] dark:border-[#593a75] flex items-center justify-between">
          <div className="flex items-center gap-2 text-white">
            <LuLockOpen className="w-5 h-5 text-amber-300" />
            <h3 className="text-base font-black">开垦新荒地</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="game-btn game-btn-wood w-8 h-8 rounded-xl flex items-center justify-center cursor-pointer"
          >
            <LuX className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 text-center space-y-4">
          <div className="mx-auto w-16 h-16 rounded-2xl bg-amber-100 dark:bg-amber-500/20 border-2 border-amber-500 flex items-center justify-center text-amber-600 dark:text-amber-300 shadow-inner">
            <LuCoins className="w-8 h-8" />
          </div>

          <div>
            <p className="text-base font-black text-[#451a03] dark:text-white">掀开第 {slot + 1} 号荒地帆布？</p>
            <p className="mt-1.5 text-xs font-bold text-[#78350f]/85 dark:text-slate-300">
              拆除铁链并翻耕松土后，即可永久增加 1 块高产 PP 种植位。
            </p>
          </div>

          <div className="rounded-2xl bg-white/85 dark:bg-[#191329] border-2 border-[#e5caa4] dark:border-white/10 p-3 flex items-center justify-between text-xs font-extrabold">
            <span className="text-[#78350f] dark:text-slate-300">所需金币</span>
            <span className={`font-num text-base font-black ${canAfford ? "text-amber-600 dark:text-amber-400" : "text-rose-500"}`}>
              {cost} 金币（当前 {coins}）
            </span>
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="game-btn game-btn-wood flex-1 py-2.5 rounded-xl text-xs font-black cursor-pointer"
            >
              再想想
            </button>
            <button
              type="button"
              disabled={!canAfford || busy}
              onClick={() => onConfirm(slot)}
              className={`game-btn flex-1 py-2.5 rounded-xl text-xs font-black cursor-pointer ${
                canAfford && !busy ? "game-btn-gold" : "game-btn-disabled"
              }`}
            >
              {canAfford ? "确认开垦！" : "金币不够哦"}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
