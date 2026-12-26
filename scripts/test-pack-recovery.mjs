// 开包请求没等到回包时的核对逻辑：哪些失败要核对、库存怎么比、等几次、谁来下结论。
// 只替换当前测试进程的 fetch，不访问真实账号，也不真的等待。
import assert from "node:assert/strict"
import { ApiError, openPack, openPackBatch } from "../src/desk/session/api"
import {
  VERIFY_DELAYS_MS,
  beginOpen,
  isLatestOpen,
  isOpenUncertain,
  isVerifying,
  settleOpen,
  unsettledOpen,
  verifyOpen,
} from "../src/flat/packs/openRecovery"

const failed = () => Promise.reject(new ApiError("请求超时，请稍后再试", "timeout"))
const begin = (over = {}, request = failed()) =>
  beginOpen({ userId: "a", pool: "normal", count: 1, before: 3, ...over }, request)

/** 按顺序给出每次读到的库存；给 Error 就当作读取失败 */
async function verify(attempt, reads) {
  const waits = []
  let used = 0
  const verdict = await verifyOpen(
    attempt,
    async () => {
      const next = reads[used++]
      if (next instanceof Error) throw next
      return { normal: next }
    },
    async (ms) => void waits.push(ms)
  )
  return { verdict, waits, used }
}

const original = globalThis.fetch
try {
  // 断网、超时、网关错误页和服务端内部错误都可能发生在提交之后。
  const failure = (request) => request.then(() => assert.fail("应当失败"), (reason) => reason)
  globalThis.fetch = async () => { throw new TypeError("fetch failed") }
  assert.equal(isOpenUncertain(await failure(openPack("normal", 5))), true)
  assert.equal(isOpenUncertain(await failure(openPackBatch("normal", 5))), true)
  globalThis.fetch = async () => new Response("<html>502</html>", { status: 502 })
  assert.equal(isOpenUncertain(await failure(openPack("normal", 5))), true)
  globalThis.fetch = async () =>
    Response.json({ ok: false, error: { code: "internal", message: "服务器出错了" } }, { status: 500 })
  assert.equal(isOpenUncertain(await failure(openPackBatch("normal", 5))), true)
  globalThis.fetch = async () =>
    Response.json({ ok: false, error: { code: "no_packs", message: "没有卡包了" } }, { status: 409 })
  assert.equal(isOpenUncertain(await failure(openPack("normal", 5))), false)
  assert.equal(isOpenUncertain(new ApiError("请求超时，请稍后再试", "timeout")), true)
  assert.equal(isOpenUncertain(new Error("别的错")), false)
  console.log("  ok  只有没拿到明确答复的失败才核对")

  // 第一眼就看到扣了；或者服务端慢一步，等一会儿才扣
  let run = await verify(begin(), [2])
  assert.deepEqual(run, { verdict: { kind: "deducted", count: 1, packs: { normal: 2 } }, waits: [], used: 1 })
  run = await verify(begin({ count: 5, before: 6 }), [6, 6, 1])
  assert.equal(run.verdict.kind, "deducted")
  assert.equal(run.verdict.count, 5)
  assert.deepEqual(run.waits, VERIFY_DELAYS_MS.filter((ms) => ms > 0))
  console.log("  ok  立即扣减和延后扣减都能认出来")

  // 一直没变：看满次数也不能把这笔请求当作明确失败。
  const unchanged = begin()
  run = await verify(unchanged, [3, 3, 3])
  assert.deepEqual(run.verdict, { kind: "uncertain", changed: false, packs: { normal: 3 } })
  assert.equal(run.used, VERIFY_DELAYS_MS.length)
  assert.equal(unsettledOpen("a"), unchanged)
  assert.equal((await verify(unchanged, [2])).verdict.kind, "deducted")

  // 五连整批扣减。只少两包或者库存增加时继续核对，不认作这次结果。
  run = await verify(begin({ count: 5, before: 7 }), [5, 5, 5])
  assert.deepEqual(run.verdict, { kind: "uncertain", changed: true, packs: { normal: 5 } })
  assert.equal(run.used, VERIFY_DELAYS_MS.length)
  run = await verify(begin({ count: 5, before: 7 }), [8, 5, 2])
  assert.deepEqual(run.verdict, { kind: "deducted", count: 5, packs: { normal: 2 } })
  const lastPack = begin({ before: 1 })
  assert.deepEqual(await verifyOpen(lastPack, async () => ({})), { kind: "deducted", count: 1, packs: {} })

  // 读不到：带上原因，不算没开成；这笔账还挂着，可以重新核对
  const offline = new ApiError("网络不通，请检查连接", "network")
  const attempt = begin()
  run = await verify(attempt, [3, offline])
  assert.deepEqual(run.verdict, { kind: "unreadable", reason: offline })
  assert.equal(unsettledOpen("a"), attempt)
  run = await verify(attempt, [2])
  assert.equal(run.verdict.kind, "deducted")
  console.log("  ok  库存没变、读不到和重新核对")

  // 只有第一个下结论的算数；新的一次会顶掉旧的；账号之间互不影响
  assert.equal(settleOpen(attempt), true)
  assert.equal(settleOpen(attempt), false)
  assert.equal(unsettledOpen("a"), null)
  const older = begin()
  const newer = begin()
  const other = begin({ userId: "b" })
  assert.equal(settleOpen(older), false)
  assert.equal(unsettledOpen("a"), newer)
  assert.equal(settleOpen(newer), true)
  assert.equal(unsettledOpen("b"), other)
  assert.equal(settleOpen(other), true)
  console.log("  ok  结论只下一次，账号互不影响")

  // 请求还在路上：不能先去读库存；请求自己有了明确答复，就轮不到核对下结论
  const pending = Promise.withResolvers()
  const early = begin({}, pending.promise)
  const waiting = verifyOpen(
    early,
    () => assert.fail("请求已有结论，不该读库存"),
    () => assert.fail("请求已有结论，不该再等")
  )
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(isVerifying(early), true)
  settleOpen(early)
  pending.resolve()
  assert.deepEqual(await waiting, { kind: "void" })
  assert.equal(isVerifying(early), false)
  console.log("  ok  请求结束之前不核对，请求有结论就作废")

  // 离开开包页又回来：旧页面先发起、手里的库存回来得晚，新页面后发起。
  // 新页面不另外读库存，结论只交给它，旧页面拿不到旧库存去覆盖
  const noRead = () => assert.fail("已有核对在跑，不该再读一份")
  const slow = Promise.withResolvers()
  const left = begin()
  const reads = [slow.promise, Promise.resolve({ normal: 2 })]
  const order = []
  const oldPage = verifyOpen(left, () => reads.shift(), async () => {})
  const newPage = verifyOpen(left, noRead)
  void newPage.then(() => order.push("new"))
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(order, [])
  slow.resolve({ normal: 3 })
  assert.deepEqual(await oldPage, { kind: "void" })
  assert.deepEqual(await newPage, { kind: "deducted", count: 1, packs: { normal: 2 } })
  assert.equal(reads.length, 0)
  assert.equal(settleOpen(left), true)
  assert.equal(settleOpen(left), false)
  console.log("  ok  旧页面的库存晚到，结论仍只交给新页面")

  // 收掉旧记录后，即使新一笔也已经完成，旧库存响应仍不能接管结果或清除新一笔的提示。
  const lateStock = Promise.withResolvers()
  const retired = begin()
  const lateVerification = verifyOpen(retired, () => lateStock.promise)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(settleOpen(retired), true)
  const next = begin()
  assert.equal(unsettledOpen("a"), next)
  assert.equal(isLatestOpen(retired), false)
  assert.equal(settleOpen(next), true)
  lateStock.resolve({ normal: 2 })
  assert.deepEqual(await lateVerification, { kind: "void" })
  assert.equal(settleOpen(retired), false)
  assert.equal(isLatestOpen(retired), false)
  assert.equal(isLatestOpen(next), true)
  assert.equal(unsettledOpen("a"), null)
  console.log("  ok  旧记录收掉后，迟到结果在新一笔完成后仍无效")

  // 反过来：新页面在请求还没结束时就等着了。没变和读不到也只交给新页面；读不到之后还能重新核对
  for (const [read, kind] of [
    [async () => ({ normal: 3 }), "uncertain"],
    [async () => { throw offline }, "unreadable"],
  ]) {
    const request = Promise.withResolvers()
    const item = begin({}, request.promise)
    const first = verifyOpen(item, read, async () => {})
    const second = verifyOpen(item, noRead)
    request.reject(new ApiError("请求超时，请稍后再试", "timeout"))
    assert.equal((await second).kind, kind)
    assert.deepEqual(await first, { kind: "void" })
    assert.equal(isVerifying(item), false)
    assert.equal(unsettledOpen("a"), item)
    assert.equal((await verify(item, [2])).verdict.kind, "deducted")
    assert.equal(settleOpen(item), true)
  }
  console.log("  ok  没变和读不到只交给新页面，读不到后能重新核对")
} finally {
  globalThis.fetch = original
}
