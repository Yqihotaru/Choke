import fs from "node:fs"
import path from "node:path"

import { levelFactorFor } from "@choke/shared/battle/types"
import { CONSTELLATION_BONUS, RARITY_BASE } from "@choke/shared/config"
import { contentSchema } from "@choke/shared/content/schema"
import {
  CONSTELLATION_SHARD_COST,
  MARKET_LIST_TAX_RATE,
  MARKET_TAX_FREE_THRESHOLD,
  MARKET_TRADE_TAX_RATE,
  NPC_RECYCLE_DAILY_LIMIT,
  NPC_RECYCLE_EXP_DIVISOR,
  NPC_RECYCLE_OVERFLOW_RATE,
  NPC_RECYCLE_PRICES,
} from "@choke/shared/economy"
import { DIRECT_FEED_CARD_SHARD_EQUIV, SHARD_FEED_BASE_EXP, shardFeedExpPerUnit } from "@choke/shared/progression"
import { parseQuestContent } from "@choke/shared/quest-content"
import { parseSupplyContent } from "@choke/shared/supply"
import { RARITIES, type Rarity } from "@choke/shared/types"
import type ExcelJS from "exceljs"
import { prettifyError } from "zod"

import { WORLD_CONTENT } from "../../../src/content"
import { checkValue, readCfgEntries, type CfgEntry } from "./cfg-read"
import { applyPatches, numberLeaves, parseJsonAst, resolvePath, type JsonNode, type TextPatch } from "./json-locate"

export interface Change {
  file: string
  path: string
  label: string
  address: string
  from: number
  to: number
}

export interface FilePlan {
  file: string
  abs: string
  before: string
  after: string
}

export interface ExportPlan {
  errors: string[]
  warnings: string[]
  changes: Change[]
  files: FilePlan[]
  /** 参与校验的单元格数 */
  checked: number
}

// ---------- 代码里的数值：只提示，不写回 ----------

const rarity = (key: string): Rarity | undefined => (RARITIES as readonly string[]).includes(key) ? (key as Rarity) : undefined

const CODE_VALUES: Record<string, (key: string) => number | undefined> = {
  RARITIES: (k) => (rarity(k) ? RARITIES.indexOf(k as Rarity) + 1 : undefined),
  RARITY_BASE: (k) => RARITY_BASE[k as Rarity],
  CONSTELLATION_BONUS: (k) => CONSTELLATION_BONUS[k as Rarity],
  SHARD_FEED_BASE_EXP: (k) => SHARD_FEED_BASE_EXP[k as Rarity],
  NPC_RECYCLE_PRICES: (k) => NPC_RECYCLE_PRICES[k as Rarity],
  CONSTELLATION_SHARD_COST: (k) => CONSTELLATION_SHARD_COST[k as Rarity],
  DIRECT_FEED_CARD_SHARD_EQUIV: () => DIRECT_FEED_CARD_SHARD_EQUIV,
  NPC_RECYCLE_DAILY_LIMIT: () => NPC_RECYCLE_DAILY_LIMIT,
  NPC_RECYCLE_OVERFLOW_RATE: () => NPC_RECYCLE_OVERFLOW_RATE,
  NPC_RECYCLE_EXP_DIVISOR: () => NPC_RECYCLE_EXP_DIVISOR,
  MARKET_LIST_TAX_RATE: () => MARKET_LIST_TAX_RATE,
  MARKET_TRADE_TAX_RATE: () => MARKET_TRADE_TAX_RATE,
  MARKET_TAX_FREE_THRESHOLD: () => MARKET_TAX_FREE_THRESHOLD,
}

/** 代码里没有可直接对照的常量（公式写死在函数里），把表里的参数代进去，和函数的实际输出比 */
const CODE_GROUPS: Record<string, (v: Map<string, number>) => string[]> = {
  levelFactorFor: (v) => {
    const [s1, s2, s3, b1, b2] = ["slope1", "slope2", "slope3", "break1", "break2"].map((k) => v.get(k))
    if ([s1, s2, s3, b1, b2].some((x) => x === undefined)) return ["levelFactor 参数不全"]
    const bad: string[] = []
    for (const lv of [1, 2, 20, 39, 40, 41, 50, 59, 60, 61, 70, 80]) {
      const mine = 1 + s1! * Math.min(lv - 1, b1! - 1) + s2! * Math.min(Math.max(lv - b1!, 0), b2! - b1!) + s3! * Math.max(lv - b2!, 0)
      const real = levelFactorFor(lv)
      if (Math.abs(mine - real) > 1e-9) bad.push(`Lv${lv}：表算出 ${mine.toFixed(4)}，levelFactorFor 实际 ${real.toFixed(4)}`)
    }
    return bad
  },
  shardFeedExpPerUnit: (v) => {
    const bad: string[] = []
    for (const [i, src] of RARITIES.entries()) {
      for (const [j, dst] of RARITIES.entries()) {
        const mult = v.get(String(Math.max(-3, Math.min(3, i - j))))
        if (mult === undefined) return ["级差倍率表不全（需要 -3 ~ 3）"]
        const mine = Math.round(SHARD_FEED_BASE_EXP[src] * mult)
        const real = shardFeedExpPerUnit(src, dst)
        if (mine !== real) bad.push(`${src}→${dst}：表算出 ${mine}，shardFeedExpPerUnit 实际 ${real}`)
      }
    }
    return bad
  },
}

// ---------- 哪些 JSON 数值归这张表管 ----------

function managedRoots(file: string, ast: JsonNode): string[] {
  if (file === "progression.json") return ["card"]
  if (file === "supply.json") return ["boxes"]
  if (file === "quests.json") return ["signIn"]
  if (file === "packs.json") {
    const packs = resolvePath(ast, "packs")
    const ids = packs?.kind === "obj" ? packs.entries.map((e) => e.key) : []
    return ["packSize", ...ids.map((id) => `packs.${id}.weights`)]
  }
  return []
}

const TARGET = /^([\w-]+\.json):(.+)$/

// ---------- 主流程 ----------

export function planExport(wb: ExcelJS.Workbook, contentDir: string): ExportPlan {
  const plan: ExportPlan = { errors: [], warnings: [], changes: [], files: [], checked: 0 }
  const { entries, errors } = readCfgEntries(wb)
  plan.errors.push(...errors)

  const docs = new Map<string, { abs: string; text: string; ast: JsonNode }>()
  const load = (file: string) => {
    let doc = docs.get(file)
    if (!doc) {
      const abs = path.join(contentDir, file)
      if (!fs.existsSync(abs)) throw new Error(`content/${file} 不存在`)
      const text = fs.readFileSync(abs, "utf8")
      doc = { abs, text, ast: parseJsonAst(text) }
      docs.set(file, doc)
    }
    return doc
  }

  const patches = new Map<string, TextPatch[]>()
  const covered = new Map<string, Set<number>>()
  const seen = new Map<string, string>()
  const groups = new Map<string, Map<string, number>>()
  const groupAt = new Map<string, CfgEntry>()
  const where = (e: CfgEntry) => `${e.sheet}!${e.address}（${e.label}）`

  for (const e of entries) {
    const writes = TARGET.test(e.target)
    const spec = e.spec ?? (writes ? { type: "num" as const, opt: true } : null)
    let value: number | string | null
    if (spec) {
      const checked = checkValue(e.read, spec)
      plan.checked += 1
      if (checked.error) {
        plan.errors.push(`${where(e)}：${checked.error}`)
        continue
      }
      value = checked.value
    } else if (e.read.ok) value = e.read.value
    else {
      plan.errors.push(`${where(e)}：${e.read.reason}`)
      continue
    }

    if (!e.target || e.target === "sim") continue

    if (e.target.startsWith("code:")) {
      const [name, ...rest] = e.target.slice(5).split(".")
      const key = rest.join(".")
      if (CODE_GROUPS[name!]) {
        if (typeof value === "number") {
          if (!groups.has(name!)) groups.set(name!, new Map())
          groups.get(name!)!.set(key, value)
          if (!groupAt.has(name!)) groupAt.set(name!, e)
        }
        continue
      }
      const real = CODE_VALUES[name!]?.(key)
      if (real === undefined) plan.warnings.push(`${where(e)}：找不到代码常量 ${e.target.slice(5)}，没法对照`)
      else if (typeof value === "number" && Math.abs(value - real) > 1e-9) {
        plan.warnings.push(`${where(e)}：表里是 ${value}，代码里 ${name} 是 ${real}。这一项在 packages/shared 里，改表不会生效；要么改代码，要么把表改回 ${real}`)
      }
      continue
    }

    const isRef = e.target.startsWith("ref:")
    const m = TARGET.exec(isRef ? e.target.slice(4) : e.target)
    if (!m) {
      plan.errors.push(`${where(e)}：回写目标「${e.target}」格式不对，应为 文件.json:路径`)
      continue
    }
    const [, file, jsonPath] = m as unknown as [string, string, string]
    let node: JsonNode | undefined
    let doc: ReturnType<typeof load>
    try {
      doc = load(file)
      node = resolvePath(doc.ast, jsonPath)
    } catch (error) {
      plan.errors.push(`${where(e)}：${(error as Error).message}`)
      continue
    }

    if (isRef) {
      const real = node && (node.kind === "str" || node.kind === "num") ? node.value : undefined
      const mine = value ?? undefined
      if (String(real ?? "") !== String(mine ?? "")) {
        plan.warnings.push(`${where(e)}：表里是「${mine ?? "空"}」，JSON 里是「${real ?? "没有"}」。这一列只做对照，请改 JSON 后重建表`)
      }
      continue
    }

    if (!node) {
      if (value !== null) plan.errors.push(`${where(e)}：content/${file} 里没有 ${jsonPath}。表不能新增键，请直接改 JSON，再 pnpm balance:build -- --force 重建`)
      continue
    }
    if (value === null) {
      plan.errors.push(`${where(e)}：空白，但 content/${file} 里有 ${jsonPath}。表不能删键，请直接改 JSON`)
      continue
    }
    if (node.kind !== "num") {
      plan.errors.push(`${where(e)}：content/${file} 的 ${jsonPath} 不是数字，不能由表回写`)
      continue
    }
    if (typeof value !== "number") {
      plan.errors.push(`${where(e)}：应为数字`)
      continue
    }

    const dupKey = `${file}:${node.start}`
    if (seen.has(dupKey)) {
      plan.errors.push(`${where(e)}：和 ${seen.get(dupKey)} 指向同一个 JSON 位置（${file}:${jsonPath}）`)
      continue
    }
    seen.set(dupKey, where(e))
    if (!covered.has(file)) covered.set(file, new Set())
    covered.get(file)!.add(node.start)

    if (value !== node.value) {
      if (!patches.has(file)) patches.set(file, [])
      patches.get(file)!.push({ start: node.start, end: node.end, text: String(value) })
      plan.changes.push({ file, path: jsonPath, label: e.label, address: `${e.sheet}!${e.address}`, from: node.value, to: value })
    }
  }

  for (const [name, values] of groups) {
    const at = groupAt.get(name)!
    for (const msg of CODE_GROUPS[name]!(values).slice(0, 5)) {
      plan.warnings.push(`${at.sheet}：与代码 ${name} 不一致 —— ${msg}。这部分公式在代码里，改表不会生效`)
    }
  }

  for (const [file, doc] of docs) {
    const cover = covered.get(file) ?? new Set<number>()
    const missing = managedRoots(file, doc.ast).flatMap((root) => {
      const node = resolvePath(doc.ast, root)
      return node ? numberLeaves(node, root).filter((leaf) => !cover.has(leaf.node.start)).map((leaf) => leaf.path) : []
    })
    if (missing.length > 0) {
      plan.warnings.push(`content/${file} 里有 ${missing.length} 个数值表里没有（表可能过期，需要 pnpm balance:build -- --force）：${missing.slice(0, 4).join("、")}${missing.length > 4 ? " …" : ""}`)
    }
  }

  if (plan.errors.length > 0) return plan

  for (const [file, list] of patches) {
    const doc = docs.get(file)!
    plan.files.push({ file, abs: doc.abs, before: doc.text, after: applyPatches(doc.text, list) })
  }
  plan.errors.push(...validatePatched(plan.files, contentDir))
  if (plan.errors.length > 0) plan.files = []
  return plan
}

/** 写之前，用游戏自己加载 content/ 时的那套校验再过一遍改后的内容 */
function validatePatched(files: FilePlan[], contentDir: string): string[] {
  if (files.length === 0) return []
  const out: string[] = []
  const patched = new Map<string, unknown>()
  for (const f of files) {
    try {
      patched.set(f.file, JSON.parse(f.after))
    } catch (error) {
      out.push(`${f.file} 改完不是合法 JSON：${(error as Error).message}`)
    }
  }
  if (out.length > 0) return out
  const read = (file: string): unknown => patched.get(file) ?? JSON.parse(fs.readFileSync(path.join(contentDir, file), "utf8"))

  if (patched.has("progression.json") || patched.has("packs.json")) {
    const result = contentSchema.safeParse({
      progression: read("progression.json"),
      items: read("items.json"),
      economy: read("economy.json"),
      packs: read("packs.json"),
      unlocks: read("unlocks.json"),
      shop: read("shop.json"),
    })
    if (!result.success) out.push(`改后的 content/ 过不了校验：\n${prettifyError(result.error)}`)
  }
  const run = (file: string, check: (raw: unknown) => unknown) => {
    if (!patched.has(file)) return
    try {
      check(patched.get(file))
    } catch (error) {
      out.push((error as Error).message)
    }
  }
  run("supply.json", (raw) => parseSupplyContent(raw, WORLD_CONTENT))
  run("quests.json", (raw) => parseQuestContent(raw, WORLD_CONTENT))
  return out
}

export function writePlan(plan: ExportPlan): void {
  for (const f of plan.files) fs.writeFileSync(f.abs, f.after, "utf8")
}

// ---------- 控制台摘要 ----------

const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 6 })

export function summarize(plan: ExportPlan): string[] {
  if (plan.changes.length === 0) return ["表和 content/ 一致，没有任何修改。"]
  const lines: string[] = []
  const files = [...new Set(plan.changes.map((c) => c.file))]
  for (const file of files) {
    const list = plan.changes.filter((c) => c.file === file)
    lines.push(`content/${file}  ${list.length} 处修改`)
    const width = Math.max(...list.map((c) => c.path.length))
    for (const c of list) {
      const delta = c.to - c.from
      const pct = c.from === 0 ? "" : `，${delta >= 0 ? "+" : ""}${((delta / c.from) * 100).toFixed(1)}%`
      lines.push(`  ${c.path.padEnd(width)}  ${fmt(c.from)} → ${fmt(c.to)}  (${delta >= 0 ? "+" : ""}${fmt(delta)}${pct})  ← ${c.address}`)
    }
  }
  lines.push(`合计 ${plan.changes.length} 处修改，涉及 ${files.length} 个文件。`)
  return lines
}
