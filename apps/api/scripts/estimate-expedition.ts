// 估算每张远征地图的单次游玩时长（只读，不碰数据库）。
// 目的：改地图/剧情/战斗后，快速看有没有偏离 25–30 分钟的目标。
// 用法：pnpm content:time           所有地图
//       pnpm content:time story-ch1  只看指定地图
//
// 估算口径（写死在这里，方便横向比较）：
// - 战斗：遭遇三星条件里的 turnsAtMost × 1.5 当作平均回合，每回合 18 秒，另加 30 秒进出/选阵容。
// - 剧情：每行 4 秒，每组选项 5 秒，节点本身 5 秒。
// - 事件：15 秒 + 每个选项 3 秒。
// - 空地/休息/宝箱/分叉：各 6 秒，分叉多算 6 秒做选择。
// - 每个格子点开、看详情、点前进：5 秒。
// 这是「正常读字、不挂机」的估算，不是速通时间。
import { BATTLE_CONTENT } from "../src/content"
import { WORLD_CONTENT } from "../src/content"
import type { MapDef, MapNode } from "@choke/shared/expedition/content"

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

/** 遭遇三星条件里的速通线；没有就按档位给个默认值 */
function targetTurns(node: MapNode & { type: "battle" | "boss" }): number {
  const encounter = BATTLE_CONTENT.encounters[node.encounter]
  const turns = encounter?.stars.find((star) => star.type === "turnsAtMost")
  if (turns && turns.type === "turnsAtMost") return turns.value
  const enemy = encounter ? BATTLE_CONTENT.enemies[encounter.enemy] : undefined
  return enemy?.tier === "boss" ? 10 : enemy?.tier === "elite" ? 7 : 5
}

function nodeSeconds(node: MapNode): number {
  switch (node.type) {
    case "battle":
    case "boss": {
      const turns = Math.ceil(targetTurns(node) * 1.5)
      return turns * SECONDS.perTurn + SECONDS.battleOverhead
    }
    case "story": {
      const story = WORLD_CONTENT.stories[node.story]
      if (!story) return SECONDS.plainNode
      const choices = story.lines.filter((line) => "choice" in line).length
      return story.lines.length * SECONDS.storyLine + choices * SECONDS.storyChoice + SECONDS.storyNode
    }
    case "event": {
      const event = WORLD_CONTENT.events[node.event]
      return SECONDS.event + (event?.options.length ?? 0) * SECONDS.eventOption
    }
    case "branch":
      return SECONDS.branch
    default:
      return SECONDS.plainNode
  }
}

/** 从起点枚举所有能走到底的路线；路线太多时截断，避免生成图爆炸 */
function pathsOf(map: MapDef, cap = 400): string[][] {
  if (!map.start) return []
  const out: string[][] = []
  const walk = (at: string, path: string[]) => {
    if (out.length >= cap) return
    const node = map.nodes[at]
    if (!node) return
    const next = path.concat(at)
    if (node.next.length === 0) {
      out.push(next)
      return
    }
    for (const to of node.next) {
      if (next.includes(to)) continue
      walk(to, next)
    }
  }
  walk(map.start, [])
  return out
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

function minutes(seconds: number): string {
  return (seconds / 60).toFixed(1)
}

const only = process.argv[2]
const rows: Record<string, string>[] = []

for (const [id, map] of Object.entries(WORLD_CONTENT.maps)) {
  if (only && id !== only) continue
  if (!map.nodes || Object.keys(map.nodes).length === 0) {
    rows.push({ 地图: id, 类型: map.kind, 节点: "生成图", 战斗: "—", 剧情: "—", 事件: "—", 最短: "—", 中位: "—", 最长: "—" })
    continue
  }
  const paths = pathsOf(map)
  const times = paths.map((path) => path.reduce((sum, nodeId) => sum + nodeSeconds(map.nodes[nodeId]!), path.length * SECONDS.mapStep))
  const nodes = Object.values(map.nodes)
  const count = (type: MapNode["type"]) => nodes.filter((node) => node.type === type).length
  const battles = count("battle") + count("boss")
  const storyNodes = count("story")
  const eventNodes = count("event")
  const storyLines = nodes.reduce((sum, node) => sum + (node.type === "story" ? (WORLD_CONTENT.stories[node.story]?.lines.length ?? 0) : 0), 0)
  rows.push({
    地图: id,
    类型: map.kind,
    节点: String(nodes.length),
    战斗: String(battles),
    剧情: `${storyNodes} 段 / ${storyLines} 行`,
    事件: String(eventNodes),
    最短: paths.length ? minutes(Math.min(...times)) : "—",
    中位: paths.length ? minutes(median(times)) : "—",
    最长: paths.length ? minutes(Math.max(...times)) : "—",
  })
}

console.log("\n单次远征时长估算（分钟，正常读字、不挂机）\n")
console.table(rows)
