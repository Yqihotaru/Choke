import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import {
  LuArrowLeft,
  LuBell,
  LuBellOff,
  LuHash,
  LuSparkles,
} from "react-icons/lu"
import {
  CHAT_CHANNEL_IDS,
  CHAT_CHANNELS,
  type ChatChannelId,
  type ChatUserBrief,
} from "@choke/shared/chat"
import { useRoutePath, useRouteSearch } from "../router"
import { useFlat } from "@/flat/context"
import { PlayerProfile } from "./PlayerProfile"
import { SharePicker } from "./SharePicker"
import { WbTabs } from "@/flat/ui/Workbench"
import { featureLockHint } from "@/tutorial/unlocks"
import { blockPlayer, unblockPlayer, type ReportTarget } from "./api"
import { Conversation } from "./ChannelView"
import { DmList } from "./DmView"
import { ReportDialog, errText, type ChatCtx } from "./parts"
import { PlayersView } from "./PlayersView"
import { useLiveChat } from "./live"
import { ChatLauncher } from "../Nav"
import { useChatBadge } from "./unread-store"
import { CHAT_CARD_TYPE } from "./card-link"
import type { CardLinkData } from "./CardLink"
import { ChatWindow } from "./ChatWindow"
import { SharedCardDialog } from "./SharedCardDialog"
import "./chat.css"

type Tab = "messages" | "friends" | "players"
export type Room = ChatChannelId | number
type Overlay =
  | { kind: "picker"; choose: (uuid: string) => void }
  | { kind: "card"; card: CardLinkData }
  | { kind: "player"; player: ChatUserBrief }
  | { kind: "report"; target: ReportTarget; title: string }

const narrow = window.matchMedia("(max-width: 839px)")
function subscribeWidth(listener: () => void) {
  narrow.addEventListener("change", listener)
  return () => narrow.removeEventListener("change", listener)
}
const SOCKET_TEXT = {
  connecting: "连接中…",
  open: "实时连接",
  closed: "推送中断，正在重连…",
  unauthorized: "登录已失效，请重新登录",
  limit: "连接已满，请关闭其他聊天标签页",
} as const

export function ChatPage({
  onClose,
  minimized = false,
}: {
  onClose?: () => void
  minimized?: boolean
}) {
  const live = useLiveChat(minimized)
  if (minimized) return <ChatLauncher minimized quiet={live.quiet} />
  if (!onClose) return <ChatContent live={live} />
  return (
    <ChatWindow onClose={onClose}>
      {(wide, leaving) => (
        <ChatContent live={live} floating wide={wide} leaving={leaving} />
      )}
    </ChatWindow>
  )
}

function ChatContent({
  live,
  floating = false,
  wide = false,
  leaving = false,
}: {
  live: ReturnType<typeof useLiveChat>
  floating?: boolean
  wide?: boolean
  leaving?: boolean
}) {
  const { bus, emit, mutedUntil, status, reconnect, quiet, toggleQuiet } = live
  const { user, progress, notify, chatMemory, routePhase, toggleChat } =
    useFlat()
  const mobile = useSyncExternalStore(subscribeWidth, () => narrow.matches)
  const compact = mobile || (floating && !wide)
  const [tab, setTab] = useState<Tab>(chatMemory.location.tab)
  const [room, setRoom] = useState<Room>(chatMemory.location.room)
  const [thread, setThread] = useState(() =>
    floating ? chatMemory.location.thread : !!history.state?.chatThread
  )
  const [overlay, setOverlay] = useState<Overlay | null>(null)
  const badge = useChatBadge()
  // 浮窗只在手机当前页放一个返回标记，逐层收起时复用，不写聊天内容。
  const path = useRoutePath() + useRouteSearch()
  const backLayer = useEffectEvent(() => {
    if (!floating) {
      setOverlay(null)
      setThread(!!history.state?.chatThread)
      return false
    }
    if (overlay) setOverlay(null)
    else if (thread) setThread(false)
    else {
      toggleChat()
      return false
    }
    return true
  })
  useEffect(() => {
    if (floating && !mobile) return
    const mark = () => {
      if (floating && !history.state?.chatDrawer)
        history.pushState({ ...history.state, chatDrawer: true }, "")
    }
    mark()
    const back = () => {
      if (location.pathname + location.search === path && backLayer()) mark()
    }
    window.addEventListener("popstate", back)
    return () => {
      window.removeEventListener("popstate", back)
      // 仅在当前历史条目仍属于本次打开时撤销。严格模式下的重挂载会先重新接管。
      if (
        floating &&
        history.state?.chatDrawer &&
        location.pathname + location.search === path
      ) {
        const state = history.state
        queueMicrotask(() => {
          if (
            history.state === state &&
            (!narrow.matches || !document.querySelector(".chat-window"))
          )
            history.back()
        })
      }
    }
  }, [floating, mobile, path])
  useEffect(() => {
    chatMemory.remember({
      tab,
      room,
      thread: floating ? thread : !compact || thread,
    })
  }, [chatMemory, tab, room, floating, compact, thread])
  const page = useRef<HTMLElement>(null)
  useEffect(() => {
    const viewport = window.visualViewport
    const root = page.current
    if (floating || !viewport || !root) return
    const fit = () => {
      const keyboard =
        viewport.scale === 1 && viewport.height < innerHeight - 100
      root.toggleAttribute("data-keyboard", keyboard)
      if (keyboard) {
        const available =
          viewport.height +
          viewport.offsetTop -
          root.getBoundingClientRect().top
        root.style.height = `${Math.max(0, available)}px`
      } else root.style.removeProperty("height")
    }
    fit()
    viewport.addEventListener("resize", fit)
    viewport.addEventListener("scroll", fit)
    return () => {
      viewport.removeEventListener("resize", fit)
      viewport.removeEventListener("scroll", fit)
    }
  }, [floating])
  const showOverlay = useCallback(
    (next: Overlay) => {
      if (!floating && compact && !history.state?.chatOverlay)
        history.pushState({ ...history.state, chatOverlay: true }, "")
      setOverlay(next)
    },
    [compact, floating]
  )
  const closeOverlay = useCallback(() => {
    if (!floating && history.state?.chatOverlay) history.back()
    setOverlay(null)
  }, [floating])
  const open = useCallback(
    (next: Room) => {
      if (floating) {
        setThread(true)
        setTab("messages")
      } else if (history.state?.chatOverlay) {
        if (thread || !compact) history.back()
        else history.replaceState({ chatThread: true }, "")
      } else if (compact && !thread) history.pushState({ chatThread: true }, "")
      setOverlay(null)
      if (!floating) setThread(compact || thread)
      setRoom(next)
    },
    [compact, thread, floating]
  )

  const locked = featureLockHint("chat", progress)
  const ctx = useMemo<ChatCtx>(
    () => ({
      meId: user.publicId,
      meName: user.username,
      pick: (choose) => showOverlay({ kind: "picker", choose }),
      inspect: (card) => showOverlay({ kind: "card", card }),
      bus,
      notify,
      emit,
      sendLock:
        locked ??
        (mutedUntil
          ? `禁言至 ${mutedUntil.toLocaleString()}，期间不能发言。`
          : null),
      openDm: open,
      player: (player) => showOverlay({ kind: "player", player }),
      report: (target, title) => showOverlay({ kind: "report", target, title }),
      block: async (player, blocked = false) => {
        if (
          !blocked &&
          !window.confirm(
            `拉黑 ${player.username}？\n将隐藏对方的频道消息，双方取消关注，无法互发私聊。已有私聊保留，解除拉黑不会恢复关注。`
          )
        )
          return
        try {
          await (blocked ? unblockPlayer : blockPlayer)(player.publicId)
          emit({ type: "block", id: player.publicId, blocked: !blocked })
          notify(
            `已${blocked ? "取消拉黑" : "拉黑"} ${player.username}`,
            "success"
          )
          closeOverlay()
        } catch (error) {
          notify(errText(error), "error")
        }
      },
    }),
    [
      user.publicId,
      user.username,
      bus,
      notify,
      emit,
      locked,
      mutedUntil,
      open,
      showOverlay,
      closeOverlay,
    ]
  )
  // 选卡途中窗口变窄时保留原输入框，避免回调写进已经卸载的会话。
  const showRoom = !compact || thread || overlay?.kind === "picker"
  const showList = !compact || !showRoom
  const player = overlay?.kind === "player" ? overlay.player : null
  const connection = (
    <>
      <button
        className="chat-tool chat-bell"
        aria-label="聊天免打扰"
        aria-pressed={quiet}
        onClick={toggleQuiet}
        title={quiet ? "开启私聊与提及提示音" : "开启免打扰"}
      >
        {quiet ? <LuBellOff /> : <LuBell />}
      </button>
      <div className="chat-status" role="status" data-state={status}>
        <i aria-hidden />
        {SOCKET_TEXT[status]}
        {status === "limit" && (
          <button className="chat-link" onClick={reconnect}>
            重连
          </button>
        )}
      </div>
    </>
  )
  return (
    <section
      ref={page}
      className="arc-page arc-page--wide arc-page--fill wb-page chat"
      data-wb="chat"
      data-compact={compact || undefined}
      aria-label="聊天"
    >
      <aside
        className="wb-zone chat-sidebar"
        data-wb-slot="main"
        hidden={!showList}
      >
        <WbTabs
          as="tab"
          label="聊天分区"
          current={tab}
          onSelect={(id) => {
            setTab(id as Tab)
            if (floating) setThread(false)
          }}
          items={[
            {
              id: "messages",
              label: "消息",
              count:
                tab !== "messages" && badge.unread
                  ? badge.unread > 99
                    ? "99+"
                    : badge.unread
                  : undefined,
            },
            { id: "friends", label: "好友" },
            { id: "players", label: "找人" },
          ]}
        />
        {tab === "messages" ? (
          <>
            <h3 className="chat-section">频道</h3>
            {CHAT_CHANNEL_IDS.map((id) => {
              const channel = badge.channels.find((c) => c.id === id)
              return (
                <button
                  key={id}
                  className="chat-channel"
                  aria-current={showRoom && room === id}
                  onClick={() => open(id)}
                >
                  {id === "general" ? <LuHash /> : <LuSparkles />}
                  {CHAT_CHANNELS[id].label}
                  {id === "pulls" && "播报"}
                  {!!channel?.unread && (
                    <b
                      className={
                        channel.mentions ? "chat-num urgent" : "chat-num"
                      }
                    >
                      {channel.mentions ? "@ " : ""}
                      {channel.unread > 99 ? "99+" : channel.unread}
                    </b>
                  )}
                </button>
              )
            })}
            <h3 className="chat-section">
              最近私聊
              {badge.dmUnread > 0 && (
                <b className="chat-num urgent">
                  {badge.dmUnread > 99 ? "99+" : badge.dmUnread}
                </b>
              )}
            </h3>
            {showList && <DmList ctx={ctx} active={showRoom ? room : null} />}
          </>
        ) : (
          <PlayersView key={tab} friends={tab === "friends"} ctx={ctx} />
        )}
        {compact && !showRoom && connection}
      </aside>
      {showRoom && (
        <article
          className="wb-zone chat-panel"
          data-wb-slot="focus"
          onDragOver={
            room === "pulls"
              ? (e) => {
                  if (e.dataTransfer.types.includes(CHAT_CARD_TYPE))
                    e.preventDefault()
                }
              : undefined
          }
          onDrop={
            room === "pulls"
              ? (e) => {
                  if (!e.dataTransfer.types.includes(CHAT_CARD_TYPE)) return
                  e.preventDefault()
                  notify("抽卡播报为只读频道，请切换到综合频道或私聊")
                }
              : undefined
          }
        >
          <Conversation
            key={room}
            room={room}
            ctx={ctx}
            visible={
              !leaving && !overlay && (floating || routePhase !== "exiting")
            }
            back={
              compact && (
                <button
                  className="chat-tool"
                  aria-label="返回列表"
                  onClick={() => (floating ? setThread(false) : history.back())}
                >
                  <LuArrowLeft />
                </button>
              )
            }
            connection={connection}
          />
        </article>
      )}
      {overlay?.kind === "card" && (
        <SharedCardDialog
          key={overlay.card.uuid}
          snapshot={overlay.card}
          onClose={closeOverlay}
        />
      )}
      {overlay?.kind === "report" && (
        <ReportDialog {...overlay} notify={notify} onClose={closeOverlay} />
      )}
      {player && (
        <PlayerProfile
          key={player.publicId}
          player={player}
          ctx={ctx}
          onClose={closeOverlay}
        />
      )}
      {overlay?.kind === "picker" && (
        <SharePicker
          choose={(uuid) => {
            if (compact && !thread) open(room)
            else closeOverlay()
            if (ctx.sendLock) return notify(ctx.sendLock, "error")
            overlay.choose(uuid)
          }}
          onClose={closeOverlay}
        />
      )}
    </section>
  )
}
