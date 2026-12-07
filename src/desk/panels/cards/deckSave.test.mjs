// 用可控的请求完成顺序复现关面板、同账号重开和保存失败。
import assert from "node:assert/strict"
import { test } from "node:test"
import { createDeckSaves } from "./deckSave.ts"

const noop = () => {}

function setup() {
  const pending = []
  const server = new Map([["甲", { slots: [1, null], updatedAt: null }]])
  const saves = createDeckSaves((userId, slots, expectedSlots) => new Promise((resolve, reject) => {
    pending.push({
      userId,
      slots,
      expectedSlots,
      succeed() {
        const deck = { slots, updatedAt: "2026-12-07T00:00:00Z" }
        server.set(userId, deck)
        resolve(deck)
      },
      reject,
    })
  }))
  return { pending, server, saves }
}

test("关闭并重开配队：串行保存且只追写最新草稿", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const { pending, server, saves } = setup()
  const close = saves.watch("甲", noop, noop)
  const account = saves.forUser("甲")
  account.initialize(server.get("甲"))
  account.edit([2, null])
  t.mock.timers.tick(700)
  await Promise.resolve()
  const flushing = account.flush()

  account.edit([null, 3])
  close()
  assert.equal(pending.length, 1)

  const closeAgain = saves.watch("甲", noop, noop)
  assert.deepEqual(saves.read("甲").picked, [null, 3])
  saves.forUser("甲").edit([4, null])
  closeAgain()
  assert.equal(pending.length, 1)
  assert.deepEqual(pending[0].slots, [2, null])

  pending[0].succeed()
  await Promise.resolve()
  assert.equal(pending.length, 2)
  assert.deepEqual(pending[1].expectedSlots, [2, null])
  assert.deepEqual(pending[1].slots, [4, null])
  pending[1].succeed()
  assert.equal(await flushing, true)
  assert.deepEqual(server.get("甲").slots, [4, null])
  assert.equal(saves.read("甲").picked, null)
})

test("保存途中改回上次确认的阵容：先完成的旧请求不能覆盖用户撤回", async () => {
  const { pending, server, saves } = setup()
  const close = saves.watch("甲", noop, noop)
  const account = saves.forUser("甲")
  const original = server.get("甲")
  account.initialize(original)
  account.edit([2, null])
  const flushing = account.flush()
  await Promise.resolve()
  account.edit(original.slots)
  close()
  pending[0].succeed()
  await Promise.resolve()
  assert.deepEqual(pending[1].slots, original.slots)
  pending[1].succeed()
  assert.equal(await flushing, true)
  assert.deepEqual(server.get("甲").slots, original.slots)
})

test("过时请求失败后仍保存最新草稿；最后一份失败则反馈并在重开后重试", async () => {
  const { pending, server, saves } = setup()
  const errors = []
  const close = saves.watch("甲", noop, (reason) => errors.push(reason))
  const account = saves.forUser("甲")
  account.initialize(server.get("甲"))
  account.edit([2, null])
  const flushing = account.flush()
  await Promise.resolve()
  account.edit([null, 3])
  close()

  pending[0].reject(new Error("旧稿失败"))
  await Promise.resolve()
  assert.deepEqual(pending[1].slots, [null, 3])
  assert.deepEqual(errors, [])

  const failure = new Error("网络不通")
  pending[1].reject(failure)
  assert.equal(await flushing, false)
  assert.deepEqual(errors, [failure])
  assert.equal(pending.length, 2)

  const closeAgain = saves.watch("甲", noop, noop)
  assert.deepEqual(saves.read("甲").picked, [null, 3])
  assert.equal(saves.read("甲").failure.reason, failure)
  const retrying = saves.forUser("甲").flush()
  await Promise.resolve()
  assert.deepEqual(pending[2].slots, [null, 3])
  pending[2].succeed()
  assert.equal(await retrying, true)
  assert.deepEqual(server.get("甲").slots, [null, 3])
  assert.equal(saves.read("甲").failure, null)
  closeAgain()
})

test("关闭时立即写入尚在防抖中的草稿，其他账号不等待这次写入", async () => {
  const { pending, server, saves } = setup()
  const closeFirst = saves.watch("甲", noop, noop)
  const first = saves.forUser("甲")
  first.initialize(server.get("甲"))
  first.edit([null, 2])
  closeFirst()

  const closeSecond = saves.watch("乙", noop, noop)
  const second = saves.forUser("乙")
  second.initialize({ slots: [null, null], updatedAt: null })
  second.edit([3, null])
  const secondFlushing = second.flush()
  await Promise.resolve()
  assert.equal(pending[0].userId, "甲")
  assert.equal(pending[1].userId, "乙")
  const firstFlushing = first.flush()
  pending[1].succeed()
  assert.equal(await secondFlushing, true)
  pending[0].succeed()
  assert.equal(await firstFlushing, true)
  assert.deepEqual(server.get("甲").slots, [null, 2])
  assert.deepEqual(server.get("乙").slots, [3, null])
  closeSecond()
})

test("远征确认等待已有配队保存，基准改变后不再提交补卡", async () => {
  const { pending, server, saves } = setup()
  const close = saves.watch("甲", noop, noop)
  const account = saves.forUser("甲")
  const base = server.get("甲")
  account.initialize(base)
  account.edit([null, 3])
  const supplement = saves.supplement("甲", base.slots, [1, 4])
  await Promise.resolve()
  assert.deepEqual(pending.map(({ slots }) => slots), [[null, 3]])
  pending[0].succeed()
  assert.equal(await supplement, null)
  assert.deepEqual(pending.map(({ slots }) => slots), [[null, 3]])
  assert.deepEqual(server.get("甲").slots, [null, 3])
  close()
})

test("补卡中的配队面板不能从旧基准发起写入，下一次编辑保留补入的卡", async () => {
  const { pending, server, saves } = setup()
  const close = saves.watch("甲", noop, noop)
  const account = saves.forUser("甲")
  const base = server.get("甲")
  account.initialize(base)
  const supplement = saves.supplement("甲", base.slots, [1, 4])
  await Promise.resolve()
  assert.equal(account.edit([3, null]), false)
  pending[0].succeed()
  await supplement
  account.edit((slots) => [3, slots[1]])
  const saving = account.flush()
  await Promise.resolve()
  assert.deepEqual(pending[1].expectedSlots, [1, 4])
  pending[1].succeed()
  assert.equal(await saving, true)
  assert.deepEqual(server.get("甲").slots, [3, 4])
  close()
})

test("分解后保存其余草稿，不让在途旧响应带回已分解卡", async () => {
  const { pending, server, saves } = setup()
  const close = saves.watch("甲", noop, noop)
  const account = saves.forUser("甲")
  account.initialize(server.get("甲"))
  account.edit([1, 2])
  const saving = account.flush()
  await Promise.resolve()

  // 第一次写入已提交，但浏览器还没收到响应；分解成功后仍应保留后来放的第 3 张卡。
  account.edit([1, 3])
  account.remove(1)
  assert.deepEqual(account.read().picked, [null, 3])
  pending[0].succeed()
  server.set("甲", { ...server.get("甲"), slots: [null, 2] })
  await Promise.resolve()
  assert.deepEqual(pending[1].expectedSlots, [null, 2])
  assert.deepEqual(pending[1].slots, [null, 3])
  pending[1].succeed()
  assert.equal(await saving, true)
  assert.deepEqual(server.get("甲").slots, [null, 3])
  close()
})

test("分解先提交导致在途保存失败时，以清理后的基准追写有效草稿", async () => {
  const { pending, server, saves } = setup()
  const close = saves.watch("甲", noop, noop)
  const account = saves.forUser("甲")
  account.initialize(server.get("甲"))
  account.edit([1, 2])
  const saving = account.flush()
  await Promise.resolve()

  account.remove(1)
  pending[0].reject(new Error("旧槽位失效"))
  await Promise.resolve()
  assert.deepEqual(pending[1].expectedSlots, [null, null])
  assert.deepEqual(pending[1].slots, [null, 2])
  pending[1].succeed()
  assert.equal(await saving, true)
  assert.deepEqual(server.get("甲").slots, [null, 2])
  close()
})
