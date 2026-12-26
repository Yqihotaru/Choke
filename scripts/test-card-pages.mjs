// 在跑测试的独立进程里拦截 fetch。复用前端分页器和配队逻辑，不连接开发服务器。
import assert from "node:assert/strict"
import { autoLineup } from "@choke/shared/auto-lineup"
import { breakthroughCoinCost, totalExpAtLevel } from "@choke/shared/progression"
import { loadAllCards, loadCardPages } from "../src/desk/expedition/cards"
import { createCardPool } from "../src/flat/expedition/cards"
import { fillStarterSlots, retainAvailableLineup } from "../src/flat/expedition/prepareLineup"
import { findConstellationMaterial } from "../src/flat/cards/constellation-materials"
import { cardsOf, createDeckSaver, idsOf } from "../src/flat/cards/deckSave"
import { maxShardCount, workbenchTargetLevel } from "../src/flat/cards/workbench-level"
import { toExpeditionRow, toPoolRow } from "../src/desk/expedition/poolRows"
import { layerDepth, layersToClose, planLayerMove, stepsToPrevious } from "../src/flat/ui/backLayerPlan"

function team(rows) {
  return autoLineup(rows.map(({ row, skillIds, power }) => ({
    key: row.userCardId, job: row.job, rarity: row.rarity, power, skillIds,
  })), 8).map((pick) => pick.key)
}

const originalFetch = globalThis.fetch
const originalWindow = globalThis.window
try {
  const storedExpCard = { level: 1, exp: 2000, rarity: "C" }
  assert.equal(workbenchTargetLevel(storedExpCard, false, 0, 9), 9)
  console.log("  ok  置物台只用已存经验也能升级")

  const firstBreakthrough = breakthroughCoinCost(40)
  const secondBreakthrough = breakthroughCoinCost(50)
  const expTo51 = totalExpAtLevel(51, "C", false) - totalExpAtLevel(40, "C", false)
  const breakthroughCard = { level: 40, exp: expTo51, rarity: "C" }
  assert.equal(workbenchTargetLevel(breakthroughCard, false, firstBreakthrough, 51), 50)
  console.log("  ok  金币只够第一道突破时停在 Lv.50")

  assert.equal(workbenchTargetLevel(breakthroughCard, false, firstBreakthrough + secondBreakthrough, 50), 50)
  console.log("  ok  经验和金币都足够时仍以提交预览等级为上限")

  assert.equal(maxShardCount(100, 30, 10, false), 4)
  console.log("  ok  没选喂卡时最后一片碎片允许溢出")
  assert.equal(maxShardCount(100, 30, 10, true), 3)
  console.log("  ok  选了喂卡时碎片不溢出")
  assert.equal(maxShardCount(0, 30, 10, false), 0)
  assert.equal(maxShardCount(-20, 30, 10, true), 0)
  console.log("  ok  剩余空间为 0 时不能再选碎片")
  assert.equal(maxShardCount(100, 30, 2, false), 2)
  console.log("  ok  碎片库存更少时按库存")
  assert.equal(maxShardCount(1_000_000, 30, 20_000, false), 10_000)
  console.log("  ok  碎片不超过服务端单次上限")

  // 手机返回层的纯函数契约。这里覆盖普通页、异常标记、逐层返回、正忙回退和聊天抽屉叠层。
  assert.equal(layerDepth(null), 0)
  assert.equal(layerDepth({}), 0)
  assert.equal(layerDepth({ backLayer: -1 }), 0)
  assert.equal(layerDepth({ backLayer: 1.5 }), 0)
  assert.equal(layerDepth({ backLayer: "2" }), 0)
  assert.equal(layerDepth({ backLayer: 2 }), 2)
  assert.equal(layersToClose(3, 2), 1)
  assert.equal(layersToClose(4, 2), 2)
  assert.deepEqual(planLayerMove(1, 2, 1), { kind: "go", delta: 1 })
  assert.deepEqual(planLayerMove(1, 1), { kind: "none" })
  assert.deepEqual(planLayerMove(2, 4), { kind: "push", count: 2 })
  assert.equal(stepsToPrevious({ chatDrawer: true, backLayer: 2 }), 4)
  console.log("  ok  返回层普通页、异常标记、逐层关闭、正忙回退与聊天叠层")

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

  const target = { id: "target", name: "同名卡", userCardId: 1, rarity: "C", cardType: "pool" }
  const otherCards = Array.from({ length: 60 }, (_, i) => ({ ...target, id: "other", userCardId: 100 + i }))
  const listed = { ...target, userCardId: 2, listed: true }
  const usable = { ...target, userCardId: 3 }
  let materialReads = 0
  globalThis.fetch = async (url) => {
    const query = new URL(url, "http://localhost").searchParams
    assert.equal(query.get("offset"), String(60 * materialReads++))
    assert.equal(query.get("q"), target.name)
    assert.equal(query.get("order"), "asc")
    const rows = materialReads === 1 ? [target, ...otherCards.slice(1)] : [listed, usable, ...otherCards.slice(2)]
    return Response.json({ ok: true, data: { rows, total: 181 } })
  }
  assert.deepEqual(await findConstellationMaterial("qa", target), { material: usable, exhausted: false })
  assert.equal(materialReads, 2)

  globalThis.fetch = async () => Response.json({ ok: true, data: { rows: [listed], total: 1 } })
  assert.deepEqual(await findConstellationMaterial("qa", target), { material: null, exhausted: true })
  materialReads = 0
  globalThis.fetch = async () => {
    materialReads++
    return Response.json({ ok: true, data: { rows: otherCards, total: 1000 } })
  }
  assert.deepEqual(await findConstellationMaterial("qa", target), { material: null, exhausted: false })
  assert.equal(materialReads, 12)
  console.log("  ok  命座材料跨页筛选，找到即停，区分读完和安全上限")

  const favorite = { ...target, userCardId: 4, level: 1, isFavorite: true }
  const foil = { ...target, userCardId: 5, level: 1, foil: true }
  const plain = { ...target, userCardId: 6, level: 1 }
  const leveled = { ...target, userCardId: 7, level: 2 }
  for (const [rows, expected] of [
    [[favorite, foil, plain, leveled], plain],
    [[favorite, foil, leveled], favorite],
  ]) {
    materialReads = 0
    globalThis.fetch = async () => {
      materialReads++
      return Response.json({ ok: true, data: { rows, total: 120 } })
    }
    assert.deepEqual(await findConstellationMaterial("qa", target), { material: expected, exhausted: false })
    assert.equal(materialReads, 1)
  }
  console.log("  ok  命座材料在最低等级内优先选未收藏的普通卡，不多翻页")

  const filled = fillStarterSlots([11, null, 13, null], [21, 22, 23])
  assert.deepEqual(filled, { starters: [11, 21, 13, 22], bench: [23] })
  assert.deepEqual(fillStarterSlots([11, null], []), { starters: [11, null], bench: [] })
  assert.deepEqual(retainAvailableLineup(filled.starters, [23, 24], new Set([11, 13, 22, 24])), {
    starters: [11, null, 13, 22], bench: [24], removed: [21, 23],
  })
  console.log("  ok  确认前按顺序补首发，卡池失效只移除已不可用的选卡")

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

  globalThis.window = { setTimeout, clearTimeout }
  const deckWith = (userCardId) => ({
    name: "测试卡组", slots: [{ slot: 1, card: { userCardId } }], updatedAt: null,
  })
  const baseline = deckWith(11)
  const attempted = deckWith(12)
  const changedElsewhere = deckWith(13)
  const nextEdit = deckWith(14)
  for (const code of ["network", "deck_conflict"]) {
    const calls = []
    globalThis.fetch = async (_, init) => {
      calls.push({ method: init.method ?? "GET", body: init.body && JSON.parse(init.body) })
      if (calls.length === 1) {
        if (code === "network") throw new TypeError("断网")
        return Response.json({ ok: false, error: { code, message: "卡组已变更" } }, { status: 409 })
      }
      return Response.json({ ok: true, data: calls.length === 2 ? changedElsewhere : nextEdit })
    }
    const saver = createDeckSaver("qa", baseline)
    const errors = []
    saver.handleErrors((error) => errors.push(error))
    saver.change(cardsOf(attempted))
    assert.equal(await saver.whenSaved(), false)
    assert.equal(errors.length, 1)
    assert.equal(errors[0].reason.code, "deck_conflict")
    assert.deepEqual(errors[0].cards, cardsOf(attempted))
    assert.deepEqual(saver.snapshot(), { deck: changedElsewhere, cards: cardsOf(changedElsewhere), saving: false })
    saver.change(cardsOf(nextEdit))
    assert.equal(await saver.whenSaved(), true)
    assert.deepEqual(calls.map(({ method }) => method), ["PUT", "GET", "PUT"])
    assert.deepEqual(calls[2].body.expectedSlots, idsOf(cardsOf(changedElsewhere)))
  }
  console.log("  ok  网络错误读到别处的改动时报冲突，普通冲突和后续保存都使用读回的基准")
} finally {
  globalThis.fetch = originalFetch
  globalThis.window = originalWindow
}
