/**
 * 本人认领特质的测试：本体卡（osu_id）和镜像卡（origin_osu_id）一起覆写；30 天冷却内不能改；
 * 卡池里没有这个账号的卡时只记日志、返回 no_cards，不抛错。用临时 PGlite 数据库，不碰开发库。
 *
 *   pnpm --filter @choke/api exec tsx scripts/test-trait-claim.ts
 */
import assert from "node:assert/strict"

import { setupTestDb } from "./test-db"

const dropTestDb = await setupTestDb("trait-claim")

const { eq } = await import("drizzle-orm")
const { db } = await import("../src/db/client")
const { cards } = await import("../src/db/schema")
const { claimTrait } = await import("../src/traits/claim")
const { TRAIT_CLAIM_COOLDOWN_MS } = await import("@choke/shared/traits")

let passed = 0
async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn()
    passed += 1
    console.log(`  ok  ${name}`)
  } catch (error) {
    console.error(`FAIL  ${name}`)
    throw error
  }
}

const OSU = 4242
await db.insert(cards).values([
  { id: `hero-${OSU}`, osuId: OSU, name: "本体", rarity: "Prismatic", job: "mage", no: 1, total: 1, cardType: "hero" },
  { id: `mirror-${OSU}-a`, name: "镜像", rarity: "R", job: "mage", no: 1, total: 1, cardType: "mirror", originOsuId: OSU },
  { id: "pool-other", osuId: 9999, name: "别人的", rarity: "R", job: "tank", no: 1, total: 1, cardType: "pool" },
])

const claim = (osuId: number, traitId: Parameters<typeof claimTrait>[2], now?: Date) =>
  db.transaction((tx) => claimTrait(tx, osuId, traitId, now))

const verifiedOf = async (id: string) =>
  (await db.select({ v: cards.verifiedTraitId }).from(cards).where(eq(cards.id, id)))[0]?.v

await test("认领同时覆写本体卡和镜像卡，不碰别人的卡", async () => {
  assert.equal(await claim(OSU, "pp_farmer", new Date("2026-01-01T00:00:00Z")), "claimed")
  assert.equal(await verifiedOf(`hero-${OSU}`), "pp_farmer")
  assert.equal(await verifiedOf(`mirror-${OSU}-a`), "pp_farmer")
  assert.equal(await verifiedOf("pool-other"), null)
})

await test("冷却期内不能改认领", async () => {
  const soon = new Date(new Date("2026-01-01T00:00:00Z").getTime() + 24 * 60 * 60 * 1000)
  assert.equal(await claim(OSU, "group_chatter", soon), "cooldown")
  assert.equal(await verifiedOf(`hero-${OSU}`), "pp_farmer")
})

await test("冷却过后可以改认领", async () => {
  const later = new Date(new Date("2026-01-01T00:00:00Z").getTime() + TRAIT_CLAIM_COOLDOWN_MS + 1)
  assert.equal(await claim(OSU, "group_chatter", later), "claimed")
  assert.equal(await verifiedOf(`mirror-${OSU}-a`), "group_chatter")
})

await test("卡池里没有这个账号的卡：返回 no_cards，不抛错", async () => {
  assert.equal(await claim(77777, "mash_master"), "no_cards")
})

console.log(`\n${passed} trait-claim tests passed`)
await dropTestDb()
process.exit(0)
