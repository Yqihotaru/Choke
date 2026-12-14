import { useEffect, useState } from "react"
import {
  LuBan,
  LuFlag,
  LuMessageCircle,
  LuUserPlus,
  LuUserMinus,
} from "react-icons/lu"
import type { ChatUserBrief } from "@choke/shared/chat"
import { FlatDialog } from "../ui/FlatDialog"
import {
  fetchPlayer,
  followPlayer,
  unfollowPlayer,
  type PlayerRow,
} from "./api"
import { Avatar, errText, type ChatCtx } from "./parts"

export function PlayerProfile({
  player,
  ctx,
  onClose,
}: {
  player: ChatUserBrief
  ctx: ChatCtx
  onClose: () => void
}) {
  const [data, setData] = useState<PlayerRow | null>(null)
  const [error, setError] = useState("")
  const [revision, retry] = useState(0)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const ctrl = new AbortController()
    fetchPlayer(player.publicId, ctrl.signal).then(
      (row) => {
        if (!ctrl.signal.aborted) setData(row)
      },
      (error) => {
        if (!ctrl.signal.aborted) setError(errText(error))
      }
    )
    return () => ctrl.abort()
  }, [player.publicId, revision])
  const person = data ?? player
  const relation = data?.relation
  const follow = async () => {
    if (!data || busy) return
    setBusy(true)
    try {
      const action = data.relation.following ? unfollowPlayer : followPlayer
      const { relation } = await action(data.publicId)
      setData({ ...data, relation })
      ctx.emit({ type: "relation" })
      setError("")
    } catch (error) {
      setError(errText(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <FlatDialog title="玩家名片" onClose={onClose} className="chat-profile">
      <div className="chat-profile__identity">
        <Avatar name={person.username} osuId={person.osuId} />
        <div>
          <h3>{person.username}</h3>
          <span>
            #{person.publicId}
            {data && ` · Lv.${data.level}`}
          </span>
        </div>
        {data && (
          <b data-online={data.online}>{data.online ? "在线" : "离线"}</b>
        )}
      </div>
      {error && (
        <div role="alert">
          {error}
          {!data && (
            <button
              className="chat-link"
              onClick={() => {
                setError("")
                retry((n) => n + 1)
              }}
            >
              重试
            </button>
          )}
        </div>
      )}
      {!data && !error && <span role="status">正在读取资料…</span>}
      {data && !data.isSelf && (
        <>
          <div className="chat-profile__relation">
            {data.blocked
              ? "已拉黑"
              : relation?.friend
                ? "互关好友"
                : relation?.following
                  ? "已关注"
                  : relation?.followedBy
                    ? "关注了你"
                    : "尚未关注"}
          </div>
          {!data.blocked && (
            <div className="chat-profile__actions">
              <button
                className="arc-btn arc-btn--primary"
                onClick={() => ctx.openDm(data.publicId)}
              >
                <LuMessageCircle />
                私聊
              </button>
              <button
                className="arc-btn"
                disabled={busy}
                onClick={() => void follow()}
              >
                {relation?.following ? <LuUserMinus /> : <LuUserPlus />}
                {relation?.following
                  ? "取消关注"
                  : relation?.followedBy
                    ? "回关"
                    : "关注"}
              </button>
            </div>
          )}
        </>
      )}
      {person.publicId !== ctx.meId && (
        <div className="chat-profile__extra">
          <button
            onClick={() =>
              ctx.report(
                { kind: "player", publicId: person.publicId },
                `举报玩家 ${person.username}`
              )
            }
          >
            <LuFlag />
            举报玩家
          </button>
          {data && (
            <button
              disabled={busy}
              onClick={() => void ctx.block(data, data.blocked)}
            >
              <LuBan />
              {data.blocked ? "取消拉黑" : "拉黑"}
            </button>
          )}
        </div>
      )}
    </FlatDialog>
  )
}
