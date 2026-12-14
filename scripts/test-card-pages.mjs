// 在跑测试的独立进程里拦截 fetch。复用前端分页器和配队逻辑，不连接开发服务器。
import assert from "node:assert/strict"
import { autoLineup } from "@choke/shared/auto-lineup"
import { loadAllCards, loadCardPages } from "../src/desk/expedition/cards"
import { createCardPool } from "../src/flat/expedition/cards"
import { toExpeditionRow, toPoolRow } from "../src/desk/expedition/poolRows"

function team(rows) {
  return autoLineup(rows.map(({ row, skillIds, power }) => ({
    key: row.userCardId, job: row.job, rarity: row.rarity, power, skillIds,
  })), 8).map((pick) => pick.key)
}

const originalFetch = globalThis.fetch
try {
  // 远征不保留原始技能和装备数组，卡组详情仍能拿到原行。
  const fields = {
    userCardId: 10, name: "测试卡", job: "mage", rarity: "C", level: 1, pp: "125",
    country: "JP", foil: true, cardType: "mirror", listed: true, locked: true,
  }
  const card = { ...fields, id: "mirror-10", no: 1, total: 1, constellation: 1, chips: [], skillRefs: [] }
  const full = toPoolRow(card)
  const compact = toExpeditionRow(card)
  assert.equal(full.row, card)
  assert.deepEqual(compact, { ...full, row: fields })

  for (const total of [0, 60, 241, 481, 12001]) {
    const cards = Array.from({ length: total }, (_, i) => ({
      userCardId: i + 1, id: "test-" + i, name: "测试卡", no: i + 1, total,
      rarity: "C", job: "warrior", skillRefs: [], level: i % 10 + 1, constellation: 0,
    }))
    const expected = cards.slice(0, 12000)
    const reference = team(expected.map(toPoolRow))
    for (const mode of ["legacy", "batch", "mixed"]) {
      let calls = 0
      let offset = 0
      globalThis.fetch = async (input) => {
        const query = new URL(input, "http://localhost").searchParams
        assert.equal(query.get("sort"), "rarity")
        assert.equal(Number(query.get("offset")), offset)
        const pages = Number(query.get("pages"))
        assert.equal(pages, Math.min(4, (12000 - offset) / 60))
        const batch = mode === "batch" || (mode === "mixed" && calls % 2 === 1)
        assert.equal(query.get("limit"), "60")
        const limit = 60 * (batch ? pages : 1)
        calls++
        const rows = cards.slice(offset, offset + limit)
        offset += rows.length
        return Response.json({ ok: true, data: { rows, total } })
      }
      const result = await loadCardPages("qa", toExpeditionRow)
      assert.deepEqual(result.rows.map((r) => r.row.userCardId), expected.map((r) => r.userCardId))
      assert.equal(result.total, total)
      assert.equal(result.truncated, total > 12000)
      assert.deepEqual(team(result.rows), reference)
      if (mode === "batch") assert.equal(calls, Math.max(1, Math.ceil(expected.length / 240)))
    }
  }
  console.log("  ok  新旧及混合分页的顺序、截断和配队一致")

  // 翻页时新增卡牌可能让上一批末张重复出现，不能将重复实例算作已读完整。
  const first = Array.from({ length: 240 }, (_, userCardId) => ({ userCardId }))
  globalThis.fetch = async (url) => Response.json({
    ok: true, data: { total: 241, rows: url.includes("offset=0") ? first : [first.at(-1)] },
  })
  const shifted = await loadAllCards("qa")
  assert.deepEqual(shifted.rows, first)
  assert.equal(shifted.truncated, true)

  // 喂卡需要完整底卡集合，不能沿用远征的 200 页截断。
  const materials = () => loadAllCards("qa", undefined, { order: "asc", complete: true })
  for (const total of [1200, 12001]) {
    let calls = 0
    globalThis.fetch = async (url) => {
      const q = new URL(url, "http://localhost").searchParams
      assert.equal(q.get("order"), "asc")
      const offset = Number(q.get("offset"))
      assert.equal(offset, 240 * calls++)
      const length = Math.min(total - offset, Number(q.get("pages")) * 60)
      const rows = Array.from({ length }, (_, i) => ({ userCardId: offset + i }))
      return Response.json({ ok: true, data: { rows, total } })
    }
    const result = await materials()
    assert.equal(result.rows.length, total)
    assert.equal(result.rows.at(-1).userCardId, total - 1)
    assert.equal(calls, Math.ceil(total / 240))
  }
  for (const last of [
    { rows: [], total: 61 },
    { rows: [{ userCardId: 0 }], total: 61 },
    { rows: [{ userCardId: 60 }], total: 62 },
  ]) {
    const rows = Array.from({ length: 60 }, (_, userCardId) => ({ userCardId }))
    globalThis.fetch = async (url) => Response.json({
      ok: true, data: url.includes("offset=0") ? { rows, total: 61 } : last,
    })
    await assert.rejects(materials(), /卡册/)
  }
  console.log("  ok  喂卡整本升序读取，拒绝缺页、重复实例与总数变化")

  const late = Promise.withResolvers()
  const old = createCardPool("old")
  const current = createCardPool("new")
  const empty = () => Response.json({ ok: true, data: { rows: [], total: 0 } })
  globalThis.fetch = (url) => url.includes("/old/") ? late.promise : Promise.resolve(empty())
  const pending = old.load()
  assert.equal(old.load(), pending)
  old.clear()
  const next = await current.load()
  late.resolve(empty())
  await assert.rejects(pending, { name: "AbortError" })
  assert.equal(old.current(), null)
  assert.equal(current.current(), next)
  console.log("  ok  切号时清理卡池，迟到的旧响应不会恢复缓存")
} finally {
  globalThis.fetch = originalFetch
}
