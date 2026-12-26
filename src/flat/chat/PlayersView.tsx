import { useCallback, useEffect, useRef, useState } from "react"

import { formatPublicId } from "@/lib/publicId"
import { LuEllipsis, LuUserMinus, LuUserPlus } from "react-icons/lu"

import {
  fetchBlocks,
  fetchPlayers,
  followPlayer,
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
  { id: "friends", label: "互关" },
  { id: "following", label: "已关注" },
  { id: "followers", label: "关注我的" },
  { id: "blocked", label: "已拉黑" },
]

const EMPTY_TEXT: Record<Scope, string> = {
  online: "现在没有别的玩家在线。",
  all: "没有找到玩家。",
  friends: "还没有好友。互相关注就是好友。",
  following: "你没有单方面关注的人。",
  followers: "还没有人关注你。",
  blocked: "没有拉黑任何人。",
}

export function PlayersView({
  ctx,
  friends,
}: {
  ctx: ChatCtx
  friends: boolean
}) {
  const [scope, setScope] = useState<Scope>(friends ? "friends" : "all")
  const [input, setInput] = useState("")
  const [q, setQ] = useState("")
  const [page, setPage] = useState(1)
  const [players, setPlayers] = useState<PlayerRow[]>([])
  const [blocks, setBlocks] = useState<BlockedPlayer[]>([])
  const [total, setTotal] = useState(0)
  const [pageSize, setPageSize] = useState(20)
  const [settled, setSettled] = useState<{
    key: string
    status: "ready" | "error"
  } | null>(null)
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
              if (!signal?.aborted) setBlocks(data.players)
            })
          : fetchPlayers(scope, q, page, signal).then((data) => {
              if (signal?.aborted) return
              setPlayers(data.players)
              setTotal(data.total)
              setPage(
                Math.min(
                  page,
                  Math.max(1, Math.ceil(data.total / data.pageSize))
                )
              )
              setPageSize(data.pageSize)
            })
      return request.then(
        () => {
          if (!signal?.aborted) setSettled({ key, status: "ready" })
        },
        (error) => {
          if (signal?.aborted) return
          setSettled({ key, status: "error" })
          notifyRef.current(errText(error), "error")
        }
      )
    },
    [scope, q, page]
  )

  const [revision, reload] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load, revision])

  useEffect(
    () =>
      ctx.bus.subscribe(
        (event) =>
          (event.type === "reconnect" || event.type === "block" || event.type === "relation") &&
          reload((n) => n + 1)
      ),
    [ctx.bus]
  )

  const [busy, setBusy] = useState<number | null>(null)
  const [newFriend, setNewFriend] = useState<number | null>(null)
  const toggleFollow = async (row: PlayerRow) => {
    if (busy !== null) return
    setBusy(row.publicId)
    try {
      const action = row.relation.following ? unfollowPlayer : followPlayer
      const { relation } = await action(row.publicId)
      setNewFriend(relation.friend ? row.publicId : null)
      if (relation.friend)
        ctx.notify(`与 ${row.username} 已成为好友`, "success")
      else ctx.notify(relation.following ? "已关注" : "已取消关注", "success")
      reload((n) => n + 1)
    } catch (error) {
      ctx.notify(errText(error), "error")
    } finally {
      setBusy(null)
    }
  }

  const pages = Math.max(1, Math.ceil(total / pageSize))
  const isBlocks = scope === "blocked"
  const empty =
    state === "ready" && (isBlocks ? blocks.length === 0 : players.length === 0)

  return (
    <>
      <div className="chat-players-bar">
        <div className="arc-seg" role="tablist" aria-label="玩家筛选">
          {SCOPES.filter(
            ({ id }) => friends === (id !== "online" && id !== "all")
          ).map((item) => (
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
            <button
              type="button"
              className="chat-link"
              onClick={() => reload((n) => n + 1)}
            >
              重试
            </button>
          </EmptyNote>
        )}
        {empty && (
          <EmptyNote>
            {q && !isBlocks ? "没有找到符合的玩家。" : EMPTY_TEXT[scope]}
          </EmptyNote>
        )}

        {state === "ready" &&
          isBlocks &&
          blocks.map((player) => (
            <div key={player.publicId} className="chat-row chat-row--static">
              <span className="chat-row__avatar">
                <Avatar name={player.username} osuId={player.osuId} />
              </span>
              <span className="chat-row__main">
                <span className="chat-row__name">{player.username}</span>
                <span className="chat-row__sub">
                  Lv.{player.level} · #{formatPublicId(player.publicId)}
                </span>
              </span>
              <button
                type="button"
                className="arc-btn arc-btn--ghost arc-btn--sm"
                onClick={() => void ctx.block(player, true)}
              >
                取消拉黑
              </button>
            </div>
          ))}

        {state === "ready" &&
          !isBlocks &&
          players.map((row) => (
            <div key={row.publicId} className="chat-row chat-row--static">
              <button
                type="button"
                className="chat-player"
                title={row.username}
                disabled={row.isSelf}
                onClick={() =>
                  row.blocked ? ctx.player(row) : ctx.openDm(row.publicId)
                }
              >
                <span className="chat-row__avatar">
                  <Avatar name={row.username} osuId={row.osuId} />
                  {row.online && <i className="chat-dot" aria-label="在线" />}
                </span>
                <span className="chat-row__main">
                  <span className="chat-row__name">{row.username}</span>
                  <span className="chat-row__sub">
                    Lv.{row.level} · #{formatPublicId(row.publicId)} ·{" "}
                    {row.online ? "在线" : "离线"}
                  </span>
                </span>
              </button>
              {row.isSelf ? (
                <small className="chat-tag">我</small>
              ) : (
                <>
                  {!row.blocked && (
                    <button
                      className="chat-tool chat-follow"
                      data-connected={newFriend === row.publicId || undefined}
                      onAnimationEnd={() => setNewFriend(null)}
                      aria-label={`${row.relation.following ? "取消关注" : "关注"} ${row.username}`}
                      title={row.relation.following ? "取消关注" : "关注"}
                      disabled={busy !== null}
                      onClick={() => void toggleFollow(row)}
                    >
                      {row.relation.following ? (
                        <LuUserMinus />
                      ) : (
                        <LuUserPlus />
                      )}
                      <span>
                        {row.relation.friend
                          ? "好友"
                          : row.relation.following
                            ? "已关注"
                            : row.relation.followedBy
                              ? "回关"
                              : "关注"}
                      </span>
                    </button>
                  )}
                  <button
                    className="chat-tool"
                    aria-label={`更多操作 ${row.username}`}
                    onClick={() => ctx.player(row)}
                  >
                    <LuEllipsis />
                  </button>
                </>
              )}
            </div>
          ))}
      </div>

      {!isBlocks && pages > 1 && (
        <div className="chat-pager">
          <button
            type="button"
            className="arc-btn arc-btn--ghost arc-btn--sm"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            上一页
          </button>
          <span>
            {page} / {pages}
          </span>
          <button
            type="button"
            className="arc-btn arc-btn--ghost arc-btn--sm"
            disabled={page >= pages}
            onClick={() => setPage(page + 1)}
          >
            下一页
          </button>
        </div>
      )}
    </>
  )
}
