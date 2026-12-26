// pnpm test --only battle-tally —— 结算界面的伤害统计：换人后算到本人头上、持续伤害归到「其他」、胜负两种结局。
import assert from "node:assert/strict"

import { replayBattle, type BattleAction, type ReplayInput } from "@choke/shared/battle/actions"
import { resolveEncounter, type EncounterSpec } from "@choke/shared/battle/content"
import { SKILLS, cardSkillOf } from "@choke/shared/skills"
import type { CardFaceData } from "@choke/shared/types"
import { tallyBattle, type BattleTally } from "@/battle/result/tally"

import { BATTLE_CONTENT } from "../src/content"
import { BENCH, DECKS, playBot, testApMax } from "./lib/battle-bot"

let count = 0
function check(name: string, fn: () => void) {
  fn()
  count += 1
  console.log(`✔ ${name}`)
}

const face = (id: string, skillIds: string[]): CardFaceData => ({
  id,
  name: `测试卡-${id}`,
  rarity: "E",
  job: "warrior",
  mods: [],
  no: 1,
  total: 100,
  globalRank: 1000,
  pp: 5000,
  level: 40,
  constellation: 0,
  rollBp: 1000,
  skills: skillIds.map((sid) => cardSkillOf(SKILLS[sid]!)),
})
const card = (uid: number) => ({ uid, cardId: `w${uid}`, face: face(`w${uid}`, ["war_fire_slash"]) })

function input(stats: Partial<EncounterSpec["enemy"]["stats"]> = {}, power = 0.5): ReplayInput {
  return {
    encounter: {
      id: "test-tally",
      summary: "test",
      background: "test",
      healSoftCap: 0.5,
      recommend: { elements: ["fire"], skills: [] },
      stars: [{ type: "noDown" }],
      enemy: {
        id: "test-enemy",
        name: "测试怪",
        title: "TEST",
        tier: "elite",
        element: "earth",
        weaknesses: ["fire"],
        hiddenWeaknesses: [],
        weaknessWindows: [],
        shieldMax: 3,
        traits: [],
        stats: { hp: 10_000_000, atk: 200, int: 200, def: 3000, ...stats },
        ai: {
          moves: { hit: { kind: "attack", label: "普攻", element: "physical", power, hits: 1, desc: "" } },
          script: [{ always: "hit" }],
        },
      },
      supports: [],
    },
    cards: [card(1), card(2)],
    bench: [card(3)],
    seed: "tally",
    apMax: 6,
  }
}

const slash = (slot: number): BattleAction => ({ type: "skill", card: slot, skill: "war_fire_slash" })
const end: BattleAction = { type: "endTurn" }
const damageOf = (tally: BattleTally, uid: number) => tally.cards.find((row) => row.uid === uid)?.damage
const sum = (tally: BattleTally) => tally.cards.reduce((n, row) => n + row.damage, 0) + tally.other

check("换人：下场的卡保留自己的伤害，之后的伤害算到换上来的卡头上", () => {
  const before: BattleAction[] = [slash(0), end]
  const after: BattleAction[] = [...before, { type: "swap", slot: 0, benchUid: 3 }, end, slash(0)]
  assert.equal(replayBattle(input(), after).invalidAt, null)
  const first = tallyBattle(input(), before)
  const last = tallyBattle(input(), after)
  assert.ok(damageOf(first, 1)! > 0)
  assert.equal(damageOf(first, 3), undefined, "没上过场的替补不进榜")
  assert.equal(damageOf(last, 1), damageOf(first, 1))
  assert.ok(damageOf(last, 3)! > 0)
  assert.equal(damageOf(last, 2), 0, "上了场没出手的卡是 0")
  assert.equal(sum(last), last.total)
})

check("持续伤害归到「其他」，不算进任何一张卡", () => {
  const hit = tallyBattle(input(), [slash(0)])
  assert.equal(hit.other, 0)
  assert.equal(hit.weakShare, 1, "火打火弱点，全部算弱点伤害")

  // 打几个回合，直到点着燃烧；燃烧只在回合结束时跳，那一步没有任何卡出手
  const actions: BattleAction[] = []
  for (let round = 0; round < 8; round += 1) {
    const beforeEnd = tallyBattle(input(), [...actions, slash(0)])
    actions.push(slash(0), end)
    const afterEnd = tallyBattle(input(), actions)
    if (afterEnd.other === beforeEnd.other) continue
    assert.equal(damageOf(afterEnd, 1), damageOf(beforeEnd, 1))
    assert.equal(afterEnd.total, sum(afterEnd))
    assert.ok(afterEnd.weakShare < 1)
    return
  }
  assert.fail("8 个回合都没有出现持续伤害")
})

check("胜利：总伤害不少于敌人血量，最高一击不超过本人总伤害", () => {
  const args = input({ hp: 100, def: 1 })
  const { state } = replayBattle(args, [slash(0)])
  assert.equal(state.phase, "won")
  const tally = tallyBattle(args, [slash(0)])
  assert.ok(tally.total >= 100)
  assert.equal(tally.cards[0]!.uid, 1)
  assert.ok(tally.cards[0]!.best > 0 && tally.cards[0]!.best <= tally.cards[0]!.damage)
})

check("失败：承受伤害盖过队伍血量，没出手时总伤害和占比都是 0", () => {
  const args = input({ atk: 9_000_000 }, 5)
  const { state } = replayBattle(args, [end])
  assert.equal(state.phase, "lost")
  const tally = tallyBattle(args, [end])
  assert.ok(tally.taken >= state.teamHpMax)
  assert.equal(tally.total, 0)
  assert.equal(tally.weakShare, 0)
})

check("不合法的操作之后不再累计，也不会把上一步算两遍", () => {
  const once = tallyBattle(input(), [slash(0)])
  assert.deepEqual(tallyBattle(input(), [slash(0), slash(9), end]), once)
})

check("真实遭遇：每张卡加上其他等于总伤害", () => {
  const encounter = resolveEncounter(BATTLE_CONTENT, "ghost")!
  for (const [name, deck] of Object.entries(DECKS)) {
    const { actions } = playBot(encounter, deck, name)
    const tally = tallyBattle({ encounter, cards: deck, bench: BENCH, seed: name, apMax: testApMax(deck) }, actions)
    assert.ok(tally.total > 0)
    assert.equal(sum(tally), tally.total)
  }
})

console.log(`\n${count} 项通过`)
