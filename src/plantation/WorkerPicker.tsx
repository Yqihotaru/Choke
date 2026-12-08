import { useEffect, useState } from "react"
import { GameCardFace } from "@/card/GameCardFace"
import { LuBookOpen, LuCheck, LuChevronLeft, LuChevronRight, LuShield, LuSparkles, LuUserMinus, LuX } from "react-icons/lu"

import { ApiError, fetchUserCards, toFace, type ApiUserCard } from "@/desk/session/api"
import { calcGuardRate, calcWorkerBonus } from "@choke/shared/plantation"

import { GUARD_SEAT, setPlantationWorkers } from "./api"

const PAGE_SIZE = 12

interface Props {
  userId: string
  /** 三个席位的卡实例 id：0、1 为打工席，GUARD_SEAT 为看门狗窝，空位为 null */
  seats: (number | null)[]
  /** 要替换的席位 */
  seatIndex: number
  onClose: () => void
  onSaved: () => void
  onError: (message: string) => void
}

/** 玩家卡册选卡弹窗：卡册样式与原型一致，搜索与分页走 /cards 接口，占用标签按当前席位算 */
export function WorkerPicker({ userId, seats, seatIndex, onClose, onSaved, onError }: Props) {
  const isGuard = seatIndex === GUARD_SEAT
  const currentCardId = seats[seatIndex] ?? null

  const [query, setQuery] = useState("")
  const [keyword, setKeyword] = useState("")
  const [page, setPage] = useState(0)
  const [rows, setRows] = useState<ApiUserCard[]>([])
  const [total, setTotal] = useState(0)
  const [loadedKey, setLoadedKey] = useState("")
  const [saving, setSaving] = useState(false)

  const requestKey = `${keyword}|${page}`
  const loading = loadedKey !== requestKey

  useEffect(() => {
    const controller = new AbortController()
    fetchUserCards(userId, { q: keyword || undefined, page, limit: PAGE_SIZE, sort: "rarity", order: "desc", signal: controller.signal })
      .then((data) => {
        setRows(data.rows as ApiUserCard[])
        setTotal(data.total)
        setLoadedKey(requestKey)
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setLoadedKey(requestKey)
        onError(err instanceof ApiError ? err.message : "卡牌加载失败")
      })
    return () => controller.abort()
  }, [userId, keyword, page, requestKey, onError])

  const save = async (cardId: number | null) => {
    setSaving(true)
    try {
      const workerSeats = seats.slice(0, GUARD_SEAT)
      if (isGuard) {
        const workerIds = workerSeats.filter((id): id is number => id !== null && id !== cardId)
        await setPlantationWorkers(userId, workerIds, cardId)
      } else {
        const next = workerSeats.map((id, index) => (index === seatIndex ? cardId : id))
        const cardIds = next.filter((id): id is number => id !== null)
        await setPlantationWorkers(userId, cardIds)
      }
      onSaved()
    } catch (err) {
      onError(err instanceof Error ? err.message : "打工席保存失败")
    } finally {
      setSaving(false)
    }
  }

  const occupiedLabel = (cardId: number): string | null => {
    if (seats[0] === cardId) return "打工位 #1"
    if (seats[1] === cardId) return "打工位 #2"
    if (seats[GUARD_SEAT] === cardId) return "看门狗窝"
    return null
  }

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl rounded-3xl paper-panel border-[3px] border-[#8c5228] dark:border-[#d9488a] shadow-[0_12px_0_rgba(65,30,15,0.5),0_26px_54px_rgba(0,0,0,0.5)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 卡册封面顶栏 */}
        <div
          className={`px-5 py-3.5 border-b-[3px] flex flex-wrap items-center justify-between gap-2 ${
            isGuard
              ? "bg-gradient-to-r from-[#e11d48] to-[#d9488a] border-[#881337] text-white"
              : "wood-grain border-[#6b3c1b] dark:border-[#593a75] text-white"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-white/95 border-2 border-[#451a03] text-[#d9488a] flex items-center justify-center shadow-[0_3px_0_rgba(0,0,0,0.3)]">
              <LuBookOpen className="w-5 h-5" />
            </span>
            <div>
              <h3 className="text-base font-black drop-shadow-[0_1.5px_0_rgba(0,0,0,0.4)]">
                {isGuard ? "玩家卡册 · 挑选看门斑点狗" : `玩家卡册 · 挑选打工立牌 #${seatIndex + 1}`}
              </h3>
              <p className="text-[11px] font-bold text-white/90">
                {isGuard
                  ? "HD 潜行模组额外 +12% 抓捕拦截率！"
                  : "DT / NC 加速成熟 · HR 增加产量 · 点击已派驻卡牌可直接互换"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {currentCardId !== null && (
              <button
                type="button"
                disabled={saving}
                onClick={() => save(null)}
                className="game-btn game-btn-danger px-3 py-1.5 rounded-xl text-xs font-black inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
              >
                <LuUserMinus className="w-3.5 h-3.5" />
                <span>撤下</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭卡册"
              className="game-btn game-btn-wood w-9 h-9 rounded-xl flex items-center justify-center shrink-0 cursor-pointer"
            >
              <LuX className="w-4 h-4" />
            </button>
          </div>
        </div>

        <form
          className="px-5 pt-4 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            setPage(0)
            setKeyword(query.trim())
          }}
        >
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索卡牌名字"
            aria-label="搜索卡牌"
            className="flex-1 min-w-0 px-3 py-1.5 rounded-xl border-2 border-[#d6a773] dark:border-[#533f78] bg-white/90 dark:bg-[#1e1533] text-sm font-bold text-[#451a03] dark:text-white outline-none focus:border-[#d9488a]"
          />
          <button
            type="submit"
            className="game-btn game-btn-wood px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer"
          >
            搜索
          </button>
        </form>

        {/* 卡册内页：每页 12 张，列表样式同原型 */}
        <div className="p-4 sm:p-5 grid grid-cols-2 md:grid-cols-3 gap-3 min-h-[240px] max-h-[62vh] overflow-y-auto">
          {loading && rows.length === 0 && (
            <p className="col-span-full py-8 text-center text-xs font-bold text-[#78350f] dark:text-slate-300">加载中…</p>
          )}
          {!loading && rows.length === 0 && (
            <p className="col-span-full py-8 text-center text-xs font-bold text-[#78350f] dark:text-slate-300">没有找到卡牌</p>
          )}
          {rows.map((row) => {
            const isSelected = currentCardId === row.userCardId
            const occupied = occupiedLabel(row.userCardId)
            const mods = (row.chips ?? []).map((chip) => chip.kind)
            const disabled = saving || Boolean(row.locked) || Boolean(row.listed)
            return (
              <button
                key={row.userCardId}
                type="button"
                disabled={disabled}
                onClick={() => save(row.userCardId)}
                className={`game-btn relative text-left rounded-2xl p-2 border-[2.5px] flex flex-col gap-2 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                  isSelected
                    ? "bg-[#fdf2f8] dark:bg-[#3a1a3d] border-[#d9488a] shadow-[0_4px_0_#9d235c]"
                    : "bg-white/95 dark:bg-[#2a2040] border-[#d6a773] dark:border-[#533f78] shadow-[0_4px_0_rgba(140,82,40,0.22)] dark:shadow-[0_4px_0_rgba(10,6,22,0.6)] hover:border-[#d9488a]"
                }`}
              >
                <div className="w-full">
                  <GameCardFace card={toFace(row)} thumbnail />
                </div>

                <div className="absolute -top-2 left-2 z-10">
                  {isSelected ? (
                    <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-[#d9488a] text-white text-[10px] font-black shadow">
                      <LuCheck className="w-3 h-3" />
                      <span>上阵中</span>
                    </span>
                  ) : occupied ? (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900 text-[#92400e] dark:text-amber-300 text-[10px] font-extrabold shadow">
                      {occupied}
                    </span>
                  ) : row.locked || row.listed ? (
                    <span className="px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[10px] font-extrabold shadow">
                      {row.locked ? "出征中" : "挂单中"}
                    </span>
                  ) : null}
                </div>

                {isGuard ? (
                  <p className="text-xs font-extrabold text-amber-700 dark:text-amber-300 flex items-center gap-1 font-num">
                    <LuShield className="w-3.5 h-3.5 shrink-0" />
                    <span>拦截率 {Math.round(calcGuardRate(row.rarity, mods) * 100)}%</span>
                    {mods.includes("HD") && <span className="text-[#0e7490] dark:text-[#5ad1ee]">· HD加成</span>}
                  </p>
                ) : (
                  <WorkerStatLine rarity={row.rarity} mods={mods} />
                )}
              </button>
            )
          })}
        </div>

        <footer className="px-5 pb-4 flex items-center justify-center gap-3">
          <button
            type="button"
            disabled={page <= 0}
            onClick={() => setPage((p) => p - 1)}
            className="game-btn game-btn-wood px-3 py-1.5 rounded-xl text-xs font-black inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          >
            <LuChevronLeft className="w-3.5 h-3.5" />
            <span>上一页</span>
          </button>
          <span className="text-xs font-extrabold text-[#78350f] dark:text-slate-300 font-num">
            {page + 1} / {pages}
          </span>
          <button
            type="button"
            disabled={page + 1 >= pages}
            onClick={() => setPage((p) => p + 1)}
            className="game-btn game-btn-wood px-3 py-1.5 rounded-xl text-xs font-black inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span>下一页</span>
            <LuChevronRight className="w-3.5 h-3.5" />
          </button>
        </footer>
      </div>
    </div>
  )
}

function WorkerStatLine({ rarity, mods }: { rarity: ApiUserCard["rarity"]; mods: string[] }) {
  const bonus = calcWorkerBonus(rarity, mods)
  return (
    <p className="mt-1 text-xs font-extrabold text-[#5c3114] dark:text-cyan-200 flex items-center gap-1 font-num">
      <LuSparkles className="w-3.5 h-3.5 text-[#3cbadb] shrink-0" />
      <span>
        加速+{Math.round(bonus.speedBonus * 100)}% · 产量+{Math.round(bonus.yieldBonus * 100)}%
      </span>
    </p>
  )
}
