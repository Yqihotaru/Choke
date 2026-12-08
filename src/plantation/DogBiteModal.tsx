import { LuCoins, LuHand, LuShieldAlert, LuX } from "react-icons/lu"

import { CardDefFace } from "./CardDefFace"
import { SWOLLEN_HAND_PREVIEW_URI } from "./swollen-cursor"

export interface DogBiteReport {
  friendName: string
  dogName: string
  dogCardId: string
  cropName: string
  penaltyGold: number
}

interface DogBiteModalProps {
  report: DogBiteReport | null
  onClose: () => void
}

/** 偷菜被看门狗咬住时的漫画风战报弹窗：狗的卡面从卡库取，取不到时退回盾牌图标 */
export function DogBiteModal({ report, onClose }: DogBiteModalProps) {
  if (!report) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-3xl bg-[#fff5f7] dark:bg-[#291426] border-[4px] border-[#e11d48] shadow-[0_12px_0_#881337,0_28px_60px_rgba(0,0,0,0.6)] overflow-hidden animate-choke-jelly"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-r from-[#e11d48] via-[#d9488a] to-[#e11d48] px-5 py-3.5 border-b-[3px] border-[#881337] flex items-center justify-between text-white">
          <div className="flex items-center gap-2">
            <LuShieldAlert className="w-7 h-7" />
            <h3 className="text-base font-black tracking-tight drop-shadow-[0_1.5px_0_rgba(0,0,0,0.4)]">汪！！偷菜当场被抓包！</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭弹窗"
            className="w-8 h-8 rounded-xl bg-black/25 hover:bg-black/35 flex items-center justify-center text-white cursor-pointer"
          >
            <LuX className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 text-center space-y-4">
          <div className="flex items-center justify-center gap-4">
            <div className="flex flex-col items-center gap-1">
              <div className="w-24">
                <CardDefFace
                  cardId={report.dogCardId}
                  fallback={
                    <div className="w-16 h-16 mx-auto rounded-2xl bg-[#fde2e8] dark:bg-[#3b1a2e] border-2 border-[#e11d48] flex items-center justify-center">
                      <LuShieldAlert className="w-9 h-9 text-[#be123c] dark:text-rose-300" />
                    </div>
                  }
                />
              </div>
              <span className="text-xs font-black text-[#881337] dark:text-pink-200">{report.dogName}</span>
            </div>

            <span className="px-2.5 py-1 rounded-xl bg-amber-300 text-amber-950 border-2 border-amber-800 text-xs font-black -rotate-6 shadow-sm">
              一口咬住！
            </span>

            <div className="flex flex-col items-center gap-1">
              <div className="w-16 h-16 rounded-2xl bg-rose-100 dark:bg-rose-950/70 border-2 border-rose-400 flex items-center justify-center shadow-inner">
                <img src={SWOLLEN_HAND_PREVIEW_URI} alt="被咬红肿绷带手" className="w-13 h-13 animate-wiggle" />
              </div>
              <span className="text-xs font-black text-rose-600 dark:text-rose-300">你的肿手</span>
            </div>
          </div>

          <p className="text-sm font-extrabold text-[#451a03] dark:text-rose-50 leading-relaxed">
            你鬼鬼祟祟伸手摸向【{report.friendName}】的 <span className="text-[#d9488a]">{report.cropName}</span>
            ，被看门狗一口啃肿了手！
          </p>

          <div className="rounded-2xl bg-white/90 dark:bg-black/30 border-2 border-rose-300 dark:border-rose-500/40 p-3 space-y-1.5 text-xs font-extrabold">
            <p className="flex items-center justify-center gap-1.5 text-amber-700 dark:text-amber-300 font-num text-sm">
              <LuCoins className="w-4 h-4" />
              <span>当场赔偿医药费 -{report.penaltyGold} 金币</span>
            </p>
            <p className="flex items-center justify-center gap-1.5 text-rose-600 dark:text-rose-300">
              <LuHand className="w-3.5 h-3.5" />
              <span>彩蛋触发：全局鼠标光标已变成「红肿绷带手」，持续 60 秒！</span>
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="game-btn game-btn-danger w-full py-2.5 rounded-xl text-sm font-black cursor-pointer"
          >
            捂着肿手火速溜走！
          </button>
        </div>
      </div>
    </div>
  )
}
