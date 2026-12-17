import { CHAT_SOCKET_IDLE_MS, CHAT_SOCKET_MAX_PER_USER, type ChatEvent } from "@choke/shared/chat"

/** hub 只用到连接上的这几样，测试里可以塞假的 */
export interface ChatSocket {
  readyState: number
  bufferedAmount?: number
  send(data: string): void
  close(code?: number, reason?: string): void
  terminate(): void
}

const OPEN = 1
/** 积压超过这么多没发出去就断开，免得慢客户端把内存撑起来 */
const MAX_BUFFERED = 512 * 1024

interface Entry {
  socket: ChatSocket
  lastActive: number
}

/** 广播的合并窗口：上一次发出不到这么久，新来的广播先攒着 */
export const PUSH_BATCH_MS = 100
/** 一帧最多合并几个事件，攒满就立刻发 */
export const PUSH_BATCH_MAX = 50

interface Queued {
  /** 事件序列化好的 JSON，攒着的这些在发的时候各只序列化这一次 */
  json: string
  /** 跳过这些读者 */
  exclude?: ReadonlySet<string>
  /** 只推给这些读者 */
  include?: ReadonlySet<string>
}

/**
 * 在线连接表：谁连着，往谁推消息。只在本进程内存里，多实例部署需要换成 Redis 之类的广播（见设计稿）。
 * 在线状态本身仍以心跳（users.last_seen_at）为准，这里只管推送。
 */
export class ChatHub {
  private readonly byUser = new Map<string, Set<Entry>>()
  private sweeper: ReturnType<typeof setInterval> | null = null
  private queue: Queued[] = []
  private flushTimer: ReturnType<typeof setTimeout> | null = null
  private lastFlush = 0

  add(userId: string, socket: ChatSocket, now = Date.now()): Entry {
    const entry: Entry = { socket, lastActive: now }
    let set = this.byUser.get(userId)
    if (!set) {
      set = new Set()
      this.byUser.set(userId, set)
    }
    set.add(entry)
    // 标签页开多了，踢掉最老的
    while (set.size > CHAT_SOCKET_MAX_PER_USER) {
      const oldest = set.values().next().value as Entry
      set.delete(oldest)
      oldest.socket.close(4409, "too many connections")
      // 对方不回应关闭帧的话，库会干等 30 秒；过一会儿直接掐断
      setTimeout(() => oldest.socket.terminate(), 2_000).unref()
    }
    this.startSweeper()
    return entry
  }

  remove(userId: string, entry: Entry) {
    const set = this.byUser.get(userId)
    if (!set) return
    set.delete(entry)
    if (set.size === 0) this.byUser.delete(userId)
    if (this.byUser.size === 0) this.stopSweeper()
  }

  touch(entry: Entry, now = Date.now()) {
    entry.lastActive = now
  }

  isConnected(userId: string): boolean {
    return (this.byUser.get(userId)?.size ?? 0) > 0
  }

  connectedUsers(): number {
    return this.byUser.size
  }

  sendTo(userId: string, event: ChatEvent) {
    const set = this.byUser.get(userId)
    if (!set) return
    this.deliver(set, JSON.stringify(event))
  }

  /**
   * 推给所有在线连接。聊天安静时马上发；上一次发出不到 PUSH_BATCH_MS，就先攒着，
   * 到点把攒下的合成一帧一起发（每个事件只序列化一次，每个连接只写一次），
   * 热闹的时候开销不再随消息条数线性涨。攒满 PUSH_BATCH_MAX 条也立刻发。
   */
  broadcast(event: ChatEvent, exclude?: ReadonlySet<string>, include?: ReadonlySet<string>) {
    const item: Queued = { json: JSON.stringify(event), exclude, include }
    const now = Date.now()
    if (this.queue.length === 0 && now - this.lastFlush >= PUSH_BATCH_MS) {
      this.lastFlush = now
      this.dispatch([item])
      return
    }
    this.queue.push(item)
    if (this.queue.length >= PUSH_BATCH_MAX) {
      this.flush()
      return
    }
    if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => this.flush(), Math.max(0, PUSH_BATCH_MS - (now - this.lastFlush)))
      this.flushTimer.unref()
    }
  }

  /** 把攒着的广播发出去（到点自动调，测试里也可以手动调） */
  flush() {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer)
      this.flushTimer = null
    }
    const items = this.queue
    this.queue = []
    if (items.length === 0) return
    this.lastFlush = Date.now()
    this.dispatch(items)
  }

  private dispatch(items: Queued[]) {
    const frame = (list: Queued[]) =>
      list.length === 1 ? list[0]!.json : `{"type":"batch","events":[${list.map((item) => item.json).join(",")}]}`
    const shared = frame(items)
    const hasFilter = items.some((item) => item.include || item.exclude?.size)
    for (const [userId, set] of this.byUser) {
      let payload = shared
      if (hasFilter) {
        const mine = items.filter((item) => !item.exclude?.has(userId) && (!item.include || item.include.has(userId)))
        if (mine.length === 0) continue
        if (mine.length !== items.length) payload = frame(mine)
      }
      this.deliver(set, payload)
    }
  }

  /** 断开空闲太久的连接（客户端每 25 秒会 ping 一次，正常连接不会被扫到） */
  sweep(now = Date.now()) {
    for (const [userId, set] of this.byUser) {
      for (const entry of [...set]) {
        if (now - entry.lastActive <= CHAT_SOCKET_IDLE_MS) continue
        set.delete(entry)
        entry.socket.terminate()
      }
      if (set.size === 0) this.byUser.delete(userId)
    }
    if (this.byUser.size === 0) this.stopSweeper()
  }

  /** 关服务或测试收尾时用 */
  closeAll() {
    if (this.flushTimer) clearTimeout(this.flushTimer)
    this.flushTimer = null
    this.queue = []
    for (const set of this.byUser.values()) for (const entry of set) entry.socket.terminate()
    this.byUser.clear()
    this.stopSweeper()
  }

  private deliver(set: Set<Entry>, payload: string) {
    for (const entry of set) {
      const { socket } = entry
      if (socket.readyState !== OPEN) continue
      if ((socket.bufferedAmount ?? 0) > MAX_BUFFERED) {
        socket.terminate()
        continue
      }
      try {
        socket.send(payload)
      } catch {
        socket.terminate()
      }
    }
  }

  private startSweeper() {
    if (this.sweeper) return
    this.sweeper = setInterval(() => this.sweep(), 30_000)
    this.sweeper.unref()
  }

  private stopSweeper() {
    if (!this.sweeper) return
    clearInterval(this.sweeper)
    this.sweeper = null
  }
}

export const chatHub = new ChatHub()
