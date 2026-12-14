import { useCallback, useEffect, useRef, useState } from "react"
import { LuBan, LuFlag, LuMessageCircle, LuUserMinus, LuUserPlus } from "react-icons/lu"

import {
  fetchBlocks,
  fetchPlayers,
  followPlayer,
  unblockPlayer,
  unfollowPlayer,
  type BlockedPlayer,
  type PlayerRow,
  type PlayerScope,
} from "./api"
import { Avatar, EmptyNote, errText, type ChatCtx } from "./parts"

type Scope = PlayerScope | "blocked"

const SCOPES: { id: Scope; label: string }[] = [
  { id: "online", label: "在线" },
  { id: "all", label: "所有人" },
  { id: "friends", label: "好友" },
  { id: "following", label: "已关注" },
  { id: "followers", label: "关注我的" },
  { id: "blocked", label: "已拉黑" },
]

const EMPTY_TEXT: Record<Scope, string> = {
  online: "现在没有别的玩家在线。",
  all: "没有找到玩家。",
  friends: "还没有好友。互相关注就是好友，去「所有人」里找人关注吧。",
  following: "你没有单方面关注的人。",
  followers: "还没有人关注你。",
  blocked: "没有拉黑任何人。",
}

export function PlayersView({ ctx }: { ctx: ChatCtx }) {
  const [scope, setScope] = useState<Scope>("online")
  const [input, setInput] = useState("")
  const [q, setQ] = useState("")
  const [page, setPage] = useState(1)
  const [players, setPlayers] = useState<PlayerRow[]>([])
  const [blocks, setBlocks] = useState<BlockedPlayer[]>([])
  const [total, setTotal] = useState(0)
  const [pageSize, setPageSize] = useState(20)
  const [settled, setSettled] = useState<{ key: string; status: "ready" | "error" } | null>(null)
  // 条件一变，在新结果回来之前都算加载中
  const queryKey = `${scope}|${q}|${page}`
  const state = settled?.key === queryKey ? settled.status : "loading"
  const notifyRef = useRef(ctx.notify)
  useEffect(() => {
    notifyRef.current = ctx.notify
  })

  // 输入停下来再搜，免得每个字都发请求
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQ(input.trim())
      setPage(1)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [input])

  const load = useCallback(
    (signal?: AbortSignal) => {
      const key = `${scope}|${q}|${page}`
      const request =
        scope === "blocked"
          ? fetchBlocks(signal).then((data) => {
              setBlocks(data.players)
            })
          : fetchPlayers(scope, q, page, signal).then((data) => {
              setPlayers(data.players)
              setTotal(data.total)
              setPageSize(data.pageSize)
            })
      return request.then(
        () => setSettled({ key, status: "ready" }),
        (error) => {
          if (signal?.aborted) return
          setSettled({ key, status: "error" })
          notifyRef.current(errText(error), "error")
        },
      )
    },
    [scope, q, page],
  )

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load])

  useEffect(() => ctx.bus.subscribe((event) => event.type === "reconnect" && void load()), [ctx.bus, load])

  const patch = (publicId: number, change: Partial<PlayerRow>) =>
    setPlayers((prev) => prev.map((row) => (row.publicId === publicId ? { ...row, ...change } : row)))

  const toggleFollow = async (row: PlayerRow) => {
    try {
      if (row.relation.following) {
        await unfollowPlayer(row.publicId)
        patch(row.publicId, {
          relation: { following: false, followedBy: row.relation.followedBy, friend: false },
        })
      } else {
        await followPlayer(row.publicId)
        patch(row.publicId, {
          relation: { following: true, followedBy: row.relation.followedBy, friend: row.relation.followedBy },
        })
      }
      // 在「好友」「已关注」这类视图里，操作完这个人多半该换地方了，重新取一次
      if (scope !== "all" && scope !== "online") void load()
    } catch (error) {
      ctx.notify(errText(error), "error")
    }
  }

  const block = async (row: PlayerRow) => {
    if (await ctx.block(row)) {
      patch(row.publicId, {
        blocked: true,
        relation: { following: false, followedBy: false, friend: false },
      })
    }
  }

  const unblock = async (player: { publicId: number; username: string }) => {
    try {
      await unblockPlayer(player.publicId)
      setBlocks((prev) => prev.filter((p) => p.publicId !== player.publicId))
      ctx.notify(`已取消拉黑 ${player.username}`, "success")
    } catch (error) {
      ctx.notify(errText(error), "error")
    }
  }

  const unblockRow = async (row: PlayerRow) => {
    await unblock(row)
    patch(row.publicId, { blocked: false })
  }

  const pages = Math.max(1, Math.ceil(total / pageSize))
  const isBlocks = scope === "blocked"
  const empty = state === "ready" && (isBlocks ? blocks.length === 0 : players.length === 0)

  return (
    <>
      <div className="chat-players-bar">
        <div className="arc-seg" role="tablist" aria-label="玩家筛选">
          {SCOPES.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              className="arc-seg__item"
              aria-selected={scope === item.id}
              onClick={() => {
                setScope(item.id)
                setPage(1)
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
        {!isBlocks && (
          <input
            className="chat-input chat-input--search"
            type="search"
            value={input}
            placeholder="按名字或编号搜索"
            aria-label="搜索玩家"
            onChange={(event) => setInput(event.target.value)}
          />
        )}
      </div>

      <div className="chat-scroll chat-scroll--list">
        {state === "loading" && <EmptyNote>正在加载…</EmptyNote>}
        {state === "error" && (
          <EmptyNote>
            加载失败。
            <button type="button" className="chat-link" onClick={() => void load()}>
              重试
            </button>
          </EmptyNote>
        )}
        {empty && <EmptyNote>{q && !isBlocks ? "没有找到符合的玩家。" : EMPTY_TEXT[scope]}</EmptyNote>}

        {state === "ready" &&
          isBlocks &&
          blocks.map((player) => (
            <div key={player.publicId} className="chat-row chat-row--static">
              <span className="chat-row__avatar">
                <Avatar name={player.username} osuId={player.osuId} />
              </span>
              <span className="chat-row__main">
                <span className="chat-row__name">{player.username}</span>
                <span className="chat-row__sub">Lv.{player.level} · #{player.publicId}</span>
              </span>
              <button type="button" className="arc-btn arc-btn--ghost arc-btn--sm" onClick={() => void unblock(player)}>
                取消拉黑
              </button>
            </div>
          ))}

        {state === "ready" &&
          !isBlocks &&
          players.map((row) => (
            <div key={row.publicId} className="chat-row chat-row--static">
              <span className="chat-row__avatar">
                <Avatar name={row.username} osuId={row.osuId} />
                {row.online && <i className="chat-dot" aria-label="在线" />}
              </span>
              <span className="chat-row__main">
                <span className="chat-row__name">
                  {row.username}
                  {row.isSelf && <small className="chat-tag">我</small>}
                  {row.relation.friend ? (
                    <small className="chat-tag chat-tag--good">好友</small>
                  ) : row.relation.following ? (
                    <small className="chat-tag">已关注</small>
                  ) : row.relation.followedBy ? (
                    <small className="chat-tag">关注了你</small>
                  ) : null}
                  {row.blocked && <small className="chat-tag chat-tag--bad">已拉黑</small>}
                </span>
                <span className="chat-row__sub">
                  Lv.{row.level} · #{row.publicId} · {row.online ? "在线" : "离线"}
                </span>
              </span>
              {!row.isSelf && (
                <span className="chat-row__actions">
                  {row.blocked ? (
                    <button type="button" className="arc-btn arc-btn--ghost arc-btn--sm" onClick={() => void unblockRow(row)}>
                      取消拉黑
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="chat-tool"
                        title="私聊"
                        aria-label={`私聊 ${row.username}`}
                        onClick={() => ctx.openDm(row.publicId)}
                      >
                        <LuMessageCircle aria-hidden />
                      </button>
                      <button
                        type="button"
                        className="chat-tool"
                        title={row.relation.following ? "取消关注" : "关注"}
                        aria-label={`${row.relation.following ? "取消关注" : "关注"} ${row.username}`}
                        onClick={() => void toggleFollow(row)}
                      >
                        {row.relation.following ? <LuUserMinus aria-hidden /> : <LuUserPlus aria-hidden />}
                      </button>
                      <button
                        type="button"
                        className="chat-tool"
                        title="拉黑"
                        aria-label={`拉黑 ${row.username}`}
                        onClick={() => void block(row)}
                      >
                        <LuBan aria-hidden />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="chat-tool"
                    title="举报这个玩家"
                    aria-label={`举报 ${row.username}`}
                    onClick={() => ctx.report({ kind: "player", publicId: row.publicId }, `举报玩家 ${row.username}`)}
                  >
                    <LuFlag aria-hidden />
                  </button>
                </span>
              )}
            </div>
          ))}
      </div>

      {!isBlocks && pages > 1 && (
        <div className="chat-pager">
          <button type="button" className="arc-btn arc-btn--ghost arc-btn--sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            上一页
          </button>
          <span>
            {page} / {pages}
          </span>
          <button type="button" className="arc-btn arc-btn--ghost arc-btn--sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>
            下一页
          </button>
        </div>
      )}
    </>
  )
}
