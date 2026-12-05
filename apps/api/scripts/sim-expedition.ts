// 整张远征地图的自动跑图（只读，不碰数据库）：
// 按地图节点前进，处理剧情标记、事件、休息、威胁和战斗，用固定策略的机器人打完每一场。
// 用来评估「队伍规模 / 替补数量 / 敌人难度 / 地图路线」对通关率和剩血的影响。
//
// 用法：
//   pnpm --filter @choke/api exec tsx scripts/sim-expedition.ts story-prologue
//   pnpm --filter @choke/api exec tsx scripts/sim-expedition.ts story-ch1 --team=mid --field=4 --bench=4 --seeds=10
//
// 参数：
//   --team=normal|mid|strong|e10   战斗机器人卡组，默认 normal；e10 是 E 卡平均 Lv.10 的前期门槛队
//   --field=4                  上场卡数，默认 4
//   --bench=2                  替补卡数，默认 2
//   --ap=10                    AP 上限，默认 10
//   --seeds=5                  每个路线策略跑几个种子，默认 5
//   --policy=safe|risky|first  路线/事件策略，默认三个都跑
//
// 注意：这是机器人，不是真人。它不会看意图，也不会主动留 AP，只适合看相对难度和趋势。
import { resolveEncounter } from "@choke/shared/battle/content"
import { availableNext, type MapDef, type MapNode } from "@choke/shared/expedition/content"
import { difficultyStatus, scaleEncounter } from "@choke/shared/expedition/difficulty"

import { BATTLE_CONTENT, WORLD_CONTENT } from "../src/content"
import { BENCH, DECKS, E10_BENCH, E10_DECK, face, inputs, playBot } from "./lib/battle-bot"

type Policy = "safe" | "risky" | "first"

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, value] = arg.replace(/^--/, "").split("=")
    return [key!, value ?? "true"]
  }),
)
const mapId = args.map ?? process.argv[2] ?? "story-prologue"
const teamName = args.team ?? "normal"
const fieldCount = Number(args.field ?? 4)
const benchCount = Number(args.bench ?? 2)
const apMax = Number(args.ap ?? 10)
const seeds = Number(args.seeds ?? 5)
const policies: Policy[] = args.policy ? [args.policy as Policy] : ["safe", "risky", "first"]

const map = WORLD_CONTENT.maps[mapId]
if (!map) {
  console.error(`没有地图 ${mapId}。可用：${Object.keys(WORLD_CONTENT.maps).join(", ")}`)
  process.exit(1)
}
if (!map.nodes || Object.keys(map.nodes).length === 0) {
  console.error(`地图 ${mapId} 是生成图，暂不支持自动跑图。`)
  process.exit(1)
}

/** 额外替补：用低一档的卡补足，保证 4–7 张替补都有牌 */
const EXTRA_BENCH = inputs(
  [
    face("x-war-1", "warrior", "R", 25, 1, ["berserker_zero_mid", "berserker_cleave_mid", "berserker_blood_mid"]),
    face("x-mage-1", "mage", "R", 25, 1, ["warlock_frost_mid", "warlock_starfire_mid", "binder_focus_mid"]),
    face("x-tank-1", "tank", "R", 25, 1, ["bulwark_taunt_mid", "bulwark_quake_mid", "bulwark_thorns_mid"]),
    face("x-sup-1", "support", "R", 25, 1, ["healer_heal_low", "healer_cleanse_low", "healer_plus_low"]),
    face("x-war-2", "warrior", "UC", 20, 0, ["ranger_zero_low", "ranger_volley_low", "ranger_swift_low"]),
    face("x-mage-2", "mage", "UC", 20, 0, ["warlock_frost_low", "warlock_lowhp_low", "binder_focus_low"]),
    face("x-tank-2", "tank", "UC", 20, 0, ["warden_bash_low", "warden_hold_low", "warden_spike_low"]),
  ],
  3000,
)

const baseField = teamName === "e10" ? E10_DECK : DECKS[teamName] ?? DECKS.normal!
const extraField = [...DECKS.mid!, ...DECKS.strong!, ...EXTRA_BENCH]
const field = Array.from({ length: fieldCount }, (_, i) => baseField[i] ?? extraField[i - baseField.length] ?? BENCH[i % BENCH.length]!)
const benchPool = teamName === "e10" ? [...E10_BENCH, ...EXTRA_BENCH] : [...BENCH, ...EXTRA_BENCH]
const bench = Array.from({ length: benchCount }, (_, i) => benchPool[i % benchPool.length]!)

const SECONDS = {
  perTurn: 18,
  battleOverhead: 30,
  storyLine: 4,
  storyChoice: 5,
  storyNode: 5,
  event: 15,
  eventOption: 3,
  plainNode: 6,
  branch: 12,
  mapStep: 5,
} as const

function encounterTurns(node: MapNode & { type: "battle" | "boss" }): number {
  const enc = BATTLE_CONTENT.encounters[node.encounter]
  const star = enc?.stars.find((s) => s.type === "turnsAtMost")
  return (star && star.type === "turnsAtMost" ? star.value : enc?.enemy ? (BATTLE_CONTENT.enemies[enc.enemy]?.tier === "boss" ? 10 : 7) : 5) * 1.4
}

function nodeSeconds(node: MapNode): number {
  switch (node.type) {
    case "battle":
    case "boss":
      return Math.ceil(encounterTurns(node)) * SECONDS.perTurn + SECONDS.battleOverhead
    case "story": {
      const story = WORLD_CONTENT.stories[node.story]
      const choices = story?.lines.filter((line) => "choice" in line).length ?? 0
      return (story?.lines.length ?? 0) * SECONDS.storyLine + choices * SECONDS.storyChoice + SECONDS.storyNode
    }
    case "event":
      return SECONDS.event + (WORLD_CONTENT.events[node.event]?.options.length ?? 0) * SECONDS.eventOption
    case "branch":
      return SECONDS.branch
    default:
      return SECONDS.plainNode
  }
}

/** 路线策略：safe 避开战斗/威胁，risky 主动找战斗和威胁，first 按地图顺序 */
function chooseNext(map: MapDef, from: string, flags: readonly string[], policy: Policy): string | null {
  const next = availableNext(map, from, flags)
  if (next.length === 0) return null
  if (policy === "first") return next[0]!
  const score = (id: string) => {
    const node = map.nodes[id]!
    const danger = (node.type === "battle" || node.type === "boss" ? 3 : 0) + (node.type === "event" ? 1 : 0) + (node.threat ?? 0)
    if (policy === "safe") {
      const safe = node.type === "rest" ? -4 : node.type === "treasure" ? -2 : 0
      return danger + safe
    }
    return -danger
  }
  return [...next].sort((a, b) => score(a) - score(b))[0]!
}

/** 事件策略：safe 选威胁最低/不掉血，risky 选威胁最高/奖励最大，first 选第一个 */
function chooseEvent(node: MapNode & { type: "event" }, policy: Policy): number {
  const event = WORLD_CONTENT.events[node.event]!
  if (policy === "first") return 0
  const score = (i: number) => {
    const option = event.options[i]!
    const value = (option.threat ?? 0) * 10 - (option.hpLossPct ?? 0) * 20 + (option.reward ? 1 : 0)
    return policy === "safe" ? value : -value
  }
  return event.options.map((_, i) => i).sort((a, b) => score(a) - score(b))[0]!
}

interface SimResult {
  policy: Policy
  seed: number
  result: "clear" | "defeat" | "stuck"
  path: string[]
  battles: number
  turns: number
  hpRatio: number
  tier: number
  seconds: number
  threat: number
}

function run(map: MapDef, policy: Policy, seed: number): SimResult {
  let at = map.start
  let threat = map.difficulty?.startThreat ?? 0
  let hpRatio = 1
  const flags = new Set<string>()
  const path: string[] = []
  let battles = 0
  let turns = 0
  let seconds = 0

  for (let guard = 0; guard < 200; guard++) {
    const node = map.nodes[at]
    if (!node) return { policy, seed, result: "stuck", path, battles, turns, hpRatio, tier: 0, seconds, threat }
    path.push(at)
    seconds += nodeSeconds(node) + SECONDS.mapStep
    if (node.threat) threat = Math.max(0, threat + node.threat)

    if (node.type === "story") {
      const story = WORLD_CONTENT.stories[node.story]
      for (const line of story?.lines ?? []) {
        if (!("choice" in line)) continue
        const pick = policy === "first" ? 0 : line.choice.length - 1
        for (const flag of line.choice[pick]?.set ?? []) flags.add(flag)
      }
    } else if (node.type === "event") {
      const event = WORLD_CONTENT.events[node.event]!
      const pick = chooseEvent(node, policy)
      const option = event.options[pick]!
      if (option.threat) threat = Math.max(0, threat + option.threat)
      if (option.hpLossPct) hpRatio = Math.max(0.05, hpRatio - option.hpLossPct)
      for (const flag of option.set) flags.add(flag)
    } else if (node.type === "rest") {
      hpRatio = 1
    } else if (node.type === "battle" || node.type === "boss") {
      const status = difficultyStatus(map, threat)
      const raw = resolveEncounter(BATTLE_CONTENT, node.encounter)!
      const encounter = scaleEncounter(raw, status)
      const { state } = playBot(encounter, field, `${mapId}-${policy}-${seed}-${at}`, bench, {
        apMax,
        hpRatio,
        policy: "smart",
      })
      battles += 1
      turns += state.turn
      if (state.phase !== "won") {
        return { policy, seed, result: "defeat", path, battles, turns, hpRatio, tier: status.tier, seconds, threat }
      }
      hpRatio = state.teamHp / Math.max(1, state.teamHpMax)
    }

    const next = chooseNext(map, at, [...flags], policy)
    if (!next) {
      return { policy, seed, result: "clear", path, battles, turns, hpRatio, tier: difficultyStatus(map, threat).tier, seconds, threat }
    }
    at = next
  }

  return { policy, seed, result: "stuck", path, battles, turns, hpRatio, tier: difficultyStatus(map, threat).tier, seconds, threat }
}

console.log(`\n自动跑图：${mapId} · ${teamName} 队 · 上场 ${fieldCount} · 替补 ${benchCount} · AP ${apMax}\n`)
const rows: Record<string, string | number>[] = []
for (const policy of policies) {
  for (let seed = 0; seed < seeds; seed++) {
    const result = run(map, policy, seed)
    rows.push({
      策略: policy,
      种子: seed,
      结果: result.result === "clear" ? "通关" : result.result === "defeat" ? "战败" : "卡住",
      节点: result.path.length,
      战斗: result.battles,
      回合: result.turns,
      威胁: result.threat,
      档位: result.tier,
      剩血: `${Math.round(result.hpRatio * 100)}%`,
      估算分钟: (result.seconds / 60).toFixed(1),
      终点: result.path.at(-1) ?? "—",
    })
  }
}
console.table(rows)
