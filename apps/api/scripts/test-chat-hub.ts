/**
 * 聊天推送的合并规则（ChatHub.broadcast）：安静时马上发，热闹时 100 毫秒内的攒成一帧，
 * 保持先后顺序，拉黑了发言者的人那一条不进他的帧，攒满 50 条立刻发，关服时丢弃没发的。
 * 用假连接，不碰数据库。
 *
 *   pnpm --filter @choke/api exec tsx scripts/test-chat-hub.ts
 */
import assert from "node:assert/strict"

import { framedEvents, type ChatEvent, type ChatFrame } from "@choke/shared/chat"

import { ChatHub, PUSH_BATCH_MAX, PUSH_BATCH_MS, type ChatSocket } from "../src/chat/hub"

class FakeSocket implements ChatSocket {
  readyState = 1
  frames: ChatFrame[] = []
  terminated = false
  send(data: string) {
    this.frames.push(JSON.parse(data) as ChatFrame)
  }
  close() {}
  terminate() {
    this.terminated = true
  }
  /** 收到的事件，按顺序摊平 */
  get events(): ChatEvent[] {
    return this.frames.flatMap(framedEvents)
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const deleted = (id: number): ChatEvent => ({ type: "message_deleted", channel: "general", id })
const idsOf = (socket: FakeSocket) => socket.events.map((event) => (event as { id: number }).id)

function setup(users = ["a", "b"]) {
  const hub = new ChatHub()
  const sockets = Object.fromEntries(users.map((id) => [id, new FakeSocket()])) as Record<string, FakeSocket>
  for (const id of users) hub.add(id, sockets[id]!)
  return { hub, sockets }
}

{
  const { hub, sockets } = setup()
  hub.broadcast(deleted(1))
  assert.equal(sockets.a!.frames.length, 1, "安静时第一条马上发，不等")
  assert.deepEqual(sockets.a!.frames[0], deleted(1), "只有一个事件时不包 batch，旧客户端也读得懂")
  hub.closeAll()
}

{
  const { hub, sockets } = setup()
  hub.broadcast(deleted(1))
  hub.broadcast(deleted(2))
  hub.broadcast(deleted(3))
  hub.broadcast(deleted(4))
  assert.equal(sockets.a!.frames.length, 1, "窗口内后来的先攒着")
  await sleep(PUSH_BATCH_MS + 80)
  assert.equal(sockets.a!.frames.length, 2, "到点合成一帧发出")
  assert.equal(sockets.a!.frames[1]!.type, "batch")
  assert.deepEqual(idsOf(sockets.a!), [1, 2, 3, 4], "先后顺序不变")
  assert.deepEqual(idsOf(sockets.b!), [1, 2, 3, 4], "每个连接都收到")

  hub.broadcast(deleted(5))
  await sleep(PUSH_BATCH_MS + 80)
  assert.deepEqual(sockets.a!.frames.at(-1), deleted(5), "合并后再安静下来，又恢复成马上发")
  hub.closeAll()
}

{
  const { hub, sockets } = setup()
  hub.broadcast(deleted(1))
  hub.broadcast(deleted(2))
  await sleep(PUSH_BATCH_MS + 80)
  assert.deepEqual(sockets.a!.frames.at(-1), deleted(2), "攒下来只有一条时也不包 batch")
  hub.closeAll()
}

{
  const { hub, sockets } = setup(["a", "b", "c"])
  hub.broadcast(deleted(1))
  hub.broadcast(deleted(2), new Set(["a", "c"]))
  hub.broadcast(deleted(3))
  hub.broadcast(deleted(4), new Set(["c"]))
  await sleep(PUSH_BATCH_MS + 80)
  assert.deepEqual(idsOf(sockets.a!), [1, 3, 4], "a 被排除在第 2 条之外，其余照收")
  assert.deepEqual(idsOf(sockets.b!), [1, 2, 3, 4], "b 全收")
  assert.deepEqual(idsOf(sockets.c!), [1, 3], "c 被排除在第 2、4 条之外")
  hub.closeAll()
}

{
  const { hub, sockets } = setup(["a", "b"])
  hub.broadcast(deleted(1))
  hub.broadcast(deleted(2), new Set(["a"]))
  await sleep(PUSH_BATCH_MS + 80)
  assert.deepEqual(idsOf(sockets.a!), [1], "整个窗口里只有被排除的那条，a 一帧都不多收")
  assert.equal(sockets.a!.frames.length, 1)
  assert.deepEqual(idsOf(sockets.b!), [1, 2])
  hub.closeAll()
}

{
  const { hub, sockets } = setup()
  hub.broadcast(deleted(0))
  for (let i = 1; i <= PUSH_BATCH_MAX; i += 1) hub.broadcast(deleted(i))
  assert.equal(idsOf(sockets.a!).length, PUSH_BATCH_MAX + 1, "攒满上限立刻发，不等到点")
  hub.closeAll()
}

{
  const { hub, sockets } = setup()
  hub.broadcast(deleted(1))
  hub.sendTo("a", { type: "muted", until: "2099-01-01T00:00:00.000Z" })
  assert.equal(sockets.a!.frames.length, 2, "点对点的事件不进合并队列，马上发")
  assert.equal(sockets.b!.frames.length, 1)
  hub.closeAll()
}

{
  const { hub, sockets } = setup()
  hub.broadcast(deleted(1))
  hub.broadcast(deleted(2))
  hub.closeAll()
  await sleep(PUSH_BATCH_MS + 80)
  assert.deepEqual(idsOf(sockets.a!), [1], "关服时没发出去的丢掉，不会在连接断了之后还去发")
  assert.ok(sockets.a!.terminated)
}

console.log("chat-hub 全部通过")
