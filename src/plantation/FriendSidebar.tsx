import { useState, type FormEvent } from "react"
import { LuDoorOpen, LuHouse, LuMapPin, LuUserPlus, LuX, LuZap } from "react-icons/lu"

import type { FriendSummary } from "./social"

interface FriendSidebarProps {
  friends: FriendSummary[]
  visitingId: string | null
  publicId: number | null
  signature: string
  adding: boolean
  mobileOpen: boolean
  onCloseMobile: () => void
  onVisit: (friendId: string) => void
  onGoHome: () => void
  onAdd: (publicId: number) => Promise<boolean>
  onSaveSignature: (signature: string) => Promise<boolean>
}

interface FriendListProps {
  friends: FriendSummary[]
  visitingId: string | null
  publicId: number | null
  signature: string
  adding: boolean
  onSelect: (friendId: string) => void
  onGoHome: () => void
  onAdd: (publicId: number) => Promise<boolean>
  onSaveSignature: (signature: string) => Promise<boolean>
}

function FriendList({
  friends,
  visitingId,
  publicId,
  signature,
  adding,
  onSelect,
  onGoHome,
  onAdd,
  onSaveSignature,
}: FriendListProps) {
  const [draft, setDraft] = useState("")
  const [signatureDraft, setSignatureDraft] = useState(signature)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const id = Number(draft.trim())
    if (!Number.isInteger(id) || id <= 0) return
    if (await onAdd(id)) setDraft("")
  }

  const submitSignature = async (e: FormEvent) => {
    e.preventDefault()
    await onSaveSignature(signatureDraft.trim())
  }

  return (
    <div className="space-y-3">
      {visitingId && (
        <button
          type="button"
          onClick={onGoHome}
          className="game-btn game-btn-pink w-full py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <LuHouse className="w-4 h-4" />
          <span>飞回我的院子</span>
        </button>
      )}

      {friends.length === 0 && (
        <p className="text-xs font-bold text-[#78350f]/80 dark:text-slate-400">
          还没有邻居。输入对方的 Choke! 编号加为邻居，才能串门、帮抽鞭子和偷菜。
        </p>
      )}

      {friends.map((friend) => {
        const isVisiting = visitingId === friend.userId
        return (
          <div
            key={friend.userId}
            className={`relative rounded-2xl border-[2.5px] p-3 transition-all ${
              isVisiting
                ? "bg-[#fdf2f8] dark:bg-[#331430] border-[#d9488a] shadow-[0_4px_0_#9d235c]"
                : "bg-[#fffbeb] dark:bg-[#1a132c] border-[#c99762] dark:border-[#55407c] shadow-[0_4px_0_rgba(140,82,40,0.28)] dark:shadow-[0_4px_0_rgba(10,6,22,0.65)]"
            }`}
          >
            {friend.stealableCount > 0 && (
              <div className="animate-wiggle absolute -top-2.5 -right-2 z-10 px-2 py-0.5 rounded-full bg-gradient-to-b from-[#ff5e7e] to-[#e11d48] text-white border-2 border-[#881337] shadow-md flex items-center gap-0.5 text-[10px] font-black whitespace-nowrap">
                <LuZap className="w-3 h-3" />
                <span>可偷 {friend.stealableCount}!</span>
              </div>
            )}

            <div className="flex items-center gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    title={friend.online ? "在线" : "离线"}
                    className={`w-2 h-2 rounded-full shrink-0 ${friend.online ? "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]" : "bg-slate-400"}`}
                  />
                  <p className="text-sm font-black text-[#451a03] dark:text-white truncate">{friend.name}</p>
                </div>
                <p className="text-[11px] font-bold text-[#78350f]/75 dark:text-slate-400 font-num">#{friend.publicId}</p>
                {friend.signature && (
                  <p className="mt-0.5 text-[11px] font-bold text-[#78350f]/85 dark:text-slate-300 truncate">{friend.signature}</p>
                )}
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {friend.whippableCount > 0 && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-[#ecfeff] dark:bg-[#14293d] border border-[#3cbadb]/60 text-[10px] font-extrabold text-[#0e7490] dark:text-[#5ad1ee] font-num">
                      <LuZap className="w-2.5 h-2.5" />
                      可帮抽 {friend.whippableCount}
                    </span>
                  )}
                  {friend.stealableCount === 0 && friend.whippableCount === 0 && (
                    <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500">院子静悄悄的</span>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onSelect(friend.userId)}
                className={`game-btn px-3 py-1.5 rounded-xl text-xs font-black whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1 ${
                  isVisiting ? "game-btn-pink" : "game-btn-cyan"
                }`}
              >
                <LuDoorOpen className="w-3.5 h-3.5" />
                <span>{isVisiting ? "在院中" : "串门"}</span>
              </button>
            </div>
          </div>
        )
      })}

      <form onSubmit={submitSignature} className="pt-2 border-t-2 border-dashed border-[#c99762]/50 dark:border-white/10 space-y-2">
        <p className="text-[11px] font-bold text-[#78350f]/80 dark:text-slate-300 font-num">我的编号 #{publicId ?? "—"}</p>
        <div className="flex gap-2">
          <input
            value={signatureDraft}
            onChange={(e) => setSignatureDraft(e.target.value)}
            maxLength={40}
            placeholder="写一句个性签名（最多 40 字）"
            aria-label="我的个性签名"
            className="min-w-0 flex-1 rounded-xl border-2 border-[#c99762] dark:border-[#55407c] bg-white dark:bg-[#1a132c] px-3 py-1.5 text-xs font-bold text-[#451a03] dark:text-white"
          />
          <button
            type="submit"
            disabled={signatureDraft.trim() === signature}
            className="game-btn game-btn-wood px-3 py-1.5 rounded-xl text-xs font-black whitespace-nowrap cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
          >
            保存
          </button>
        </div>
      </form>

      <form onSubmit={submit} className="pt-2 border-t-2 border-dashed border-[#c99762]/50 dark:border-white/10 space-y-2">
        <div className="flex gap-2">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            inputMode="numeric"
            placeholder="对方编号"
            aria-label="对方的 Choke! 编号"
            className="min-w-0 flex-1 rounded-xl border-2 border-[#c99762] dark:border-[#55407c] bg-white dark:bg-[#1a132c] px-3 py-1.5 text-xs font-bold font-num text-[#451a03] dark:text-white"
          />
          <button
            type="submit"
            disabled={adding || draft.trim() === ""}
            className="game-btn game-btn-cyan px-3 py-1.5 rounded-xl text-xs font-black inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
          >
            <LuUserPlus className="w-3.5 h-3.5" />
            <span>加邻居</span>
          </button>
        </div>
      </form>
    </div>
  )
}

/** 邻居串门街区：桌面端侧栏，移动端滑出抽屉 */
export function FriendSidebar({
  friends,
  visitingId,
  publicId,
  signature,
  adding,
  mobileOpen,
  onCloseMobile,
  onVisit,
  onGoHome,
  onAdd,
  onSaveSignature,
}: FriendSidebarProps) {
  const list = (
    <FriendList
      friends={friends}
      visitingId={visitingId}
      publicId={publicId}
      signature={signature}
      adding={adding}
      onSelect={onVisit}
      onGoHome={onGoHome}
      onAdd={onAdd}
      onSaveSignature={onSaveSignature}
    />
  )

  return (
    <>
      <aside className="hidden lg:block rounded-3xl paper-panel border-[3px] border-[#8c5228] dark:border-[#6a4487] shadow-[0_7px_0_rgba(110,60,22,0.4)] dark:shadow-[0_7px_0_rgba(10,6,24,0.75)] overflow-hidden">
        <header className="wood-grain px-4 py-3 border-b-[3px] border-[#6b3c1b] dark:border-[#4c2e6b] flex items-center justify-between gap-2 text-white">
          <div className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-lg bg-[#3cbadb] border-2 border-[#083344] flex items-center justify-center text-[#083344] shadow-sm">
              <LuMapPin className="w-4 h-4" />
            </span>
            <h2 className="text-sm font-black drop-shadow-[0_1px_0_rgba(0,0,0,0.45)]">邻居串门街区</h2>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-black/25 font-num text-[11px] font-extrabold text-amber-100">
            {friends.filter((f) => f.online).length}/{friends.length} 在线
          </span>
        </header>
        <div className="p-3.5">{list}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-black/60 backdrop-blur-[2px] flex justify-end" onClick={onCloseMobile}>
          <div
            className="w-full max-w-sm h-full paper-panel border-l-[3px] border-[#8c5228] dark:border-[#d9488a] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="wood-grain px-4 py-3.5 border-b-[3px] border-[#6b3c1b] dark:border-[#4c2e6b] flex items-center justify-between text-white">
              <div className="flex items-center gap-2">
                <LuMapPin className="w-4 h-4 text-[#5ad1ee]" />
                <h2 className="text-sm font-black">邻居串门街区</h2>
              </div>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="关闭串门列表"
                className="game-btn game-btn-wood w-8 h-8 rounded-xl flex items-center justify-center cursor-pointer"
              >
                <LuX className="w-4 h-4" />
              </button>
            </header>
            <div className="p-4 flex-1 overflow-y-auto">
              {list}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
