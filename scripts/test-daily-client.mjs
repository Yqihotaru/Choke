// 客户端的在途请求共用与失效。只替换当前测试进程的 fetch，不访问真实账号。
import assert from "node:assert/strict"
import { fetchOsuDaily, checkOsuDaily } from "../src/desk/session/api"

const original = globalThis.fetch
const delayed = Promise.withResolvers()
const ok = () => Response.json({ ok: true, data: {} })
try {
  let reads = 0
  globalThis.fetch = async (_, init) => {
    if (init.method === "POST") return ok()
    if (++reads === 1) return delayed.promise
    init.signal.throwIfAborted()
    return ok()
  }
  const first = fetchOsuDaily("a")
  assert.equal(fetchOsuDaily("a"), first)
  const other = fetchOsuDaily("b")
  const cancelled = fetchOsuDaily("a", AbortSignal.abort())
  assert.equal(reads, 3)
  await assert.rejects(cancelled, { name: "AbortError" })
  await other

  await checkOsuDaily("a")
  const fresh = fetchOsuDaily("a")
  assert.notEqual(fresh, first)
  delayed.resolve(ok())
  await Promise.all([first, fresh])

  globalThis.fetch = async () => Response.json({ ok: false, error: { message: "失败" } })
  await assert.rejects(fetchOsuDaily("a"), /失败/)
  globalThis.fetch = async () => ok()
  await fetchOsuDaily("a")
  console.log("  ok  今日谱面并发读取、切号、独立取消、检查后刷新和失败重试")
} finally {
  globalThis.fetch = original
}
