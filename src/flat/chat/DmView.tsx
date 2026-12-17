import { useEffect, useRef, useState } from "react"
import { chatPlainText } from "@choke/shared/chat-faces"
import { fetchConversations, type DmConversation } from "./api"
import { Avatar, EmptyNote, errText, formatTime, type ChatCtx } from "./parts"
import type { Room } from "./ChatPage"

export function DmList({ ctx, active }: { ctx: ChatCtx; active: Room | null }) {
  const [rows, setRows] = useState<DmConversation[] | null>(null)
  const [error, setError] = useState(false)
  const [revision, retry] = useState(0)
  const { bus, notify } = ctx
  const read = useRef(new Map<number, number>())

  useEffect(() => {
    const controller = new AbortController()
    let timer: number | undefined
    const load = () => {
      void fetchConversations(controller.signal).then(
        ({ conversations }) => {
          if (controller.signal.aborted) return
          setRows(
            conversations.map((row) =>
              row.last.id <= (read.current.get(row.peer.publicId) ?? 0)
                ? { ...row, unread: 0 }
                : row
            )
          )
          setError(false)
        },
        (e) => {
          if (controller.signal.aborted) return
          notify(errText(e), "error")
          setError(true)
        }
      )
    }
    load()
    const off = bus.subscribe((event) => {
      if (event.type === "read" && event.peer) {
        read.current.set(event.peer, event.lastId)
        setRows(
          (prev) =>
            prev?.map((row) =>
              row.peer.publicId === event.peer && row.last.id <= event.lastId
                ? { ...row, unread: 0 }
                : row
            ) ?? null
        )
      }
      if (event.type === "reconnect" || event.type === "block")
        retry((n) => n + 1)
      // 同一批私聊（含私聊撤回）仅同步一次，持续有消息时也不会无限推迟。
      if (
        (event.type === "dm" ||
          (event.type === "recall" && event.scope === "dm")) &&
        timer === undefined
      ) {
        timer = window.setTimeout(() => {
          timer = undefined
          retry((n) => n + 1)
        }, 750)
      }
    })
    return () => {
      controller.abort()
      window.clearTimeout(timer)
      off()
    }
  }, [bus, notify, revision])

  if (error)
    return (
      <button className="chat-link" onClick={() => retry((n) => n + 1)}>
        重试加载私聊
      </button>
    )
  if (rows === null)
    return (
      <div className="chat-scroll">
        <EmptyNote>正在加载…</EmptyNote>
      </div>
    )
  if (rows.length === 0) {
    return (
      <div className="chat-scroll">
        <EmptyNote>
          还没有私聊。去「好友」或「找人」里点选玩家，开始对话。
        </EmptyNote>
      </div>
    )
  }
  return (
    <div className="chat-scroll chat-scroll--list">
      {rows.map((row) => {
        const mine = ctx.meId !== null && row.last.from.publicId === ctx.meId
        return (
          // 整行进私聊；头像上叠一个单独的按钮看名片（按钮里不能再套按钮）
          <div key={row.peer.publicId} className="chat-row-wrap">
            <button
              type="button"
              className="chat-row"
              aria-current={row.peer.publicId === active}
              onClick={() => ctx.openDm(row.peer.publicId)}
            >
              <span className="chat-row__avatar">
                <Avatar name={row.peer.username} osuId={row.peer.osuId} />
                {row.peer.online && (
                  <i className="chat-dot" aria-label="在线" />
                )}
              </span>
              <span className="chat-row__main">
                <span className="chat-row__name">
                  {row.peer.username}
                  {row.blocked && (
                    <small className="chat-tag chat-tag--bad">已拉黑</small>
                  )}
                </span>
                <span className="chat-row__sub">
                  {row.last.recalled
                    ? mine
                      ? "你撤回了一条消息"
                      : `${row.peer.username} 撤回了一条消息`
                    : `${mine ? "我：" : ""}${chatPlainText(row.last.body) || "[卡牌]"}`}
                </span>
              </span>
              <span className="chat-row__side">
                <time dateTime={row.last.createdAt}>
                  {formatTime(row.last.createdAt)}
                </time>
                {row.unread > 0 && (
                  <b className="arc-seg__badge arc-seg__badge--alert">
                    {row.unread > 99 ? "99+" : row.unread}
                  </b>
                )}
              </span>
            </button>
            <button
              type="button"
              className="chat-row__card"
              aria-label={`查看 ${row.peer.username} 的名片`}
              title="查看名片"
              onClick={() =>
                ctx.player({
                  publicId: row.peer.publicId,
                  username: row.peer.username,
                  osuId: row.peer.osuId,
                })
              }
            />
          </div>
        )
      })}
    </div>
  )
}
