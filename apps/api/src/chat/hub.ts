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

/**
 * 在线连接表：谁连着，往谁推消息。只在本进程内存里，多实例部署需要换成 Redis 之类的广播（见设计稿）。
 * 在线状态本身仍以心跳（users.last_seen_at）为准，这里只管推送。
 */
export class ChatHub {
  private readonly byUser = new Map<string, Set<Entry>>()
  private sweeper: ReturnType<typeof setInterval> | null = null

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

  broadcast(event: ChatEvent, exclude?: ReadonlySet<string>) {
    const payload = JSON.stringify(event)
    for (const [userId, set] of this.byUser) {
      if (exclude?.has(userId)) continue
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
