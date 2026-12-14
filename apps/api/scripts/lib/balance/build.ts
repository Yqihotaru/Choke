import fs from "node:fs"
import path from "node:path"

import { CONSTELLATION_BONUS, RARITY_BASE } from "@choke/shared/config"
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
import { DIRECT_FEED_CARD_SHARD_EQUIV, SHARD_FEED_BASE_EXP } from "@choke/shared/progression"
import { RARITIES, type Rarity } from "@choke/shared/types"
import ExcelJS from "exceljs"

import { GRID_MARK } from "./cfg-read"

/**
 * 生成 Design/choke_balance.xlsx。
 *  - cfg_* 配置页：数值全是常量，来自 content/ 和代码里的经济常量；导表脚本只读这些页
 *  - sim_* 验算页：每个数值格都是公式，只引用 cfg_* 页，改配置页数值验算页自动重算
 * 文档口径见 Design/经济与养成战力拉表 v0.2.md。
 */

// ---------- content/ 里用到的形状 ----------

type PerRarity = Record<Rarity, number>
interface Reward {
  coins?: number
  packs?: { pool: string; count: number }[]
}
interface ProgressionCard {
  levelCap: { normal: number; hero: number }
  constellationCap: { normal: number; hero: number }
  heroConstellation: { capVsPrismatic: number }
  levelExpTotal: PerRarity
  levelCurve: { normal: [number, number][]; hero: [number, number][] }
  refundRate: number
  refundRateByRarity?: PerRarity
  shardsPerDismantle: number
  breakthroughCoins: Record<string, number>
  skillReroll: { pityInterval: number; shards: PerRarity; coins: PerRarity }
}
interface SupplyBox {
  name: string
  capHours: number
  valuePerHour: number
  focusShare: number
  resources: { id: string; kind: string; pool?: string; name: string; worth: number; share: number }[]
}
interface PackDef {
  name: string
  weights: Partial<PerRarity>
}

// ---------- 单元格小工具 ----------

const colName = (n: number): string => {
  let out = ""
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) out = String.fromCharCode(65 + ((x - 1) % 26)) + out
  return out
}
const cell = (sheet: string, r: number, c: number) => `${sheet}!$${colName(c)}$${r}`
const range = (sheet: string, r1: number, c1: number, r2: number, c2: number) =>
  `${sheet}!$${colName(c1)}$${r1}:$${colName(c2)}$${r2}`
const local = (r: number, c: number) => `${colName(c)}${r}`

type Kind = "export" | "code" | "ref" | "sim" | "info"
const FILL: Partial<Record<Kind, string>> = { export: "FFFFF2CC", code: "FFEDEDED", ref: "FFEDEDED", sim: "FFE2EFDA" }
const HEADER_FILL = "FFD9E1F2"

function kindOf(target: string | undefined): Kind {
  if (!target) return "info"
  if (target === "sim") return "sim"
  if (target.startsWith("code:")) return "code"
  if (target.startsWith("ref:")) return "ref"
  return "export"
}

function styleHeader(c: ExcelJS.Cell) {
  c.font = { bold: true }
  c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_FILL } }
  c.alignment = { vertical: "middle", wrapText: true }
}

function styleInput(c: ExcelJS.Cell, kind: Kind, fmt?: string) {
  const fill = FILL[kind]
  if (fill) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } }
  if (kind === "export" || kind === "sim") c.font = { color: { argb: "FF0000FF" } }
  if (kind === "code" || kind === "ref") c.font = { color: { argb: "FF7F7F7F" } }
  if (fmt) c.numFmt = fmt
}

interface GridCol {
  header: string
  target?: string
  spec?: string
  fmt?: string
  width?: number
}

function addGrid(wb: ExcelJS.Workbook, name: string, cols: GridCol[], rows: (string | number | null)[][]): ExcelJS.Worksheet {
  const ws = wb.addWorksheet(name)
  cols.forEach((col, i) => {
    const c = i + 1
    ws.getCell(1, c).value = col.header
    styleHeader(ws.getCell(1, c))
    if (i === 0) {
      ws.getCell(2, c).value = GRID_MARK
      ws.getCell(3, c).value = "校验"
    } else {
      if (col.target) ws.getCell(2, c).value = col.target
      if (col.spec) ws.getCell(3, c).value = col.spec
    }
    for (const r of [2, 3]) {
      ws.getCell(r, c).font = { italic: true, color: { argb: "FF7F7F7F" }, size: 9 }
      ws.getCell(r, c).alignment = { wrapText: true, vertical: "top" }
    }
    ws.getColumn(c).width = col.width ?? (i === 0 ? 16 : 14)
  })
  rows.forEach((row, ri) => {
    row.forEach((value, i) => {
      if (value === null) return
      const c = ws.getCell(4 + ri, i + 1)
      c.value = value
      if (i > 0) styleInput(c, kindOf(cols[i]!.target), cols[i]!.fmt)
    })
  })
  ws.views = [{ state: "frozen", xSplit: 1, ySplit: 3 }]
  return ws
}

type ListRow = [key: string, desc: string, value: number | string, target: string, spec: string, fmt?: string]

function addList(wb: ExcelJS.Workbook, name: string, rows: ListRow[]): { ws: ExcelJS.Worksheet; at: (key: string) => string } {
  const ws = wb.addWorksheet(name)
  ;["键", "说明", "值", "回写目标", "校验"].forEach((h, i) => {
    ws.getCell(1, i + 1).value = h
    styleHeader(ws.getCell(1, i + 1))
  })
  const rowOf = new Map<string, number>()
  rows.forEach(([key, desc, value, target, spec, fmt], i) => {
    const r = i + 2
    rowOf.set(key, r)
    ws.getCell(r, 1).value = key
    ws.getCell(r, 2).value = desc
    const v = ws.getCell(r, 3)
    v.value = value
    styleInput(v, kindOf(target), fmt)
    ws.getCell(r, 4).value = target
    ws.getCell(r, 5).value = spec
    ws.getCell(r, 4).font = ws.getCell(r, 5).font = { italic: true, color: { argb: "FF7F7F7F" }, size: 9 }
    if (spec.startsWith("enum=")) {
      v.dataValidation = { type: "list", allowBlank: false, formulae: [`"${spec.slice(5).split(" ")[0]}"`] }
    }
  })
  ;[22, 44, 14, 56, 22].forEach((w, i) => (ws.getColumn(i + 1).width = w))
  ws.views = [{ state: "frozen", ySplit: 1 }]
  return {
    ws,
    at: (key) => {
      const r = rowOf.get(key)
      if (r === undefined) throw new Error(`${name} 里没有 ${key}`)
      return cell(name, r, 3)
    },
  }
}

// 验算页写入：公式必须是 "=..." 形式；文本只能放标签
function formula(ws: ExcelJS.Worksheet, r: number, c: number, f: string, fmt?: string) {
  const target = ws.getCell(r, c)
  target.value = { formula: f.replace(/^=/, "") }
  if (fmt) target.numFmt = fmt
}
function label(ws: ExcelJS.Worksheet, r: number, c: number, text: string, bold = false) {
  const target = ws.getCell(r, c)
  target.value = text
  if (bold) target.font = { bold: true }
}
function section(ws: ExcelJS.Worksheet, r: number, text: string) {
  const target = ws.getCell(r, 1)
  target.value = text
  target.font = { bold: true, size: 12 }
}
function headerRow(ws: ExcelJS.Worksheet, r: number, c0: number, items: ({ text: string } | { f: string })[]) {
  items.forEach((item, i) => {
    const c = ws.getCell(r, c0 + i)
    c.value = "text" in item ? item.text : { formula: item.f.replace(/^=/, "") }
    styleHeader(c)
  })
}

const NUM = "#,##0"
const NUM2 = "#,##0.00"
const PCT = "0.0%"

// ---------- 主体 ----------

export function buildBalanceWorkbook(contentDir: string): ExcelJS.Workbook {
  const readJson = <T>(file: string): T => JSON.parse(fs.readFileSync(path.join(contentDir, file), "utf8")) as T
  const card = readJson<{ card: ProgressionCard }>("progression.json").card
  const supply = readJson<{ boxes: Record<string, SupplyBox> }>("supply.json").boxes
  const packsJson = readJson<{ packSize: number; packs: Record<string, PackDef> }>("packs.json")
  const signIn = readJson<{ signIn: { base: Reward; bonus: Record<string, Reward> } }>("quests.json").signIn

  const wb = new ExcelJS.Workbook()
  wb.creator = "Choke! balance tool"
  wb.calcProperties.fullCalcOnLoad = true

  const guide = wb.addWorksheet("说明")
  guide.getColumn(1).width = 110
  ;[
    "Choke! 经济与养成配表（口径：Design/经济与养成战力拉表 v0.2.md）",
    "",
    "页签约定",
    "  cfg_*  配置页：全是常量，是唯一要手改的地方。黄底蓝字 = 导表时写回 content/；灰底 = 数值在代码里（packages/shared），改表不生效，只做一致性提示；绿底蓝字 = 只给验算页用的估算假设。",
    "  sim_*  验算页：每个数值格都是公式，只引用 cfg_* 页，不要手填数字。",
    "",
    "工作流",
    "  1. 在 cfg_* 里改数值，看 sim_* 的结果是否合意",
    "  2. 保存（务必用 Excel / WPS 保存一次，让公式有缓存值）",
    "  3. pnpm export:balance            校验并写回 content/，打印修改前后差异",
    "     pnpm export:balance --dry-run  只看差异，不写文件",
    "  4. pnpm content:check，再按 AGENTS.md 的联动清单跑相关测试",
    "",
    "注意",
    "  - 表格版配置页：第 2 行是回写目标，第 3 行是校验规则，不要改。行/列的数量要和 JSON 一致，不能在表里增删键；新增键请改 JSON，然后 pnpm balance:build -- --force 重建。",
    "  - 空白格 = JSON 里没有这个键。",
    "  - pnpm balance:build 默认不覆盖已有表（防止冲掉未导出的修改）；需要从 content/ 重新生成时加 --force。",
    "  - 配置页里允许写公式，但必须是 Excel 算过并保存过的；没有缓存值的公式会被导表拒绝。",
  ].forEach((line, i) => {
    guide.getCell(i + 1, 1).value = line
    if (i === 0 || line === "页签约定" || line === "工作流" || line === "注意") guide.getCell(i + 1, 1).font = { bold: true }
    guide.getCell(i + 1, 1).alignment = { wrapText: true, vertical: "top" }
  })

  // ===== cfg_rarity =====
  const RAR = "cfg_rarity"
  const RAR0 = 4
  const rarRow = (i: number) => RAR0 + i
  const RC = { id: 1, rank: 2, base: 3, bonus: 4, exp: 5, refund: 6, shard: 7, price: 8, conShard: 9, rrShards: 10, rrCoins: 11 }
  addGrid(
    wb,
    RAR,
    [
      { header: "品质" },
      { header: "序号", target: "code:RARITIES.{A}", spec: "int min=1" },
      { header: "品质基础值 BP", target: "code:RARITY_BASE.{A}", spec: "int min=1", fmt: NUM },
      { header: "命座单颗系数", target: "code:CONSTELLATION_BONUS.{A}", spec: "num min=0 max=1", fmt: PCT },
      { header: "满级累计经验", target: "progression.json:card.levelExpTotal.{A}", spec: "int min=1", fmt: NUM },
      { header: "分解/喂卡经验返还率", target: "progression.json:card.refundRateByRarity.{A}", spec: "num min=0 max=1", fmt: PCT },
      { header: "单片碎片经验（同阶）", target: "code:SHARD_FEED_BASE_EXP.{A}", spec: "int min=1", fmt: NUM },
      { header: "NPC 回收单价（金币）", target: "code:NPC_RECYCLE_PRICES.{A}", spec: "int min=0", fmt: NUM },
      { header: "升命座碎片数", target: "code:CONSTELLATION_SHARD_COST.{A}", spec: "int min=1", fmt: NUM },
      { header: "洗技能碎片", target: "progression.json:card.skillReroll.shards.{A}", spec: "int min=1", fmt: NUM },
      { header: "洗技能金币", target: "progression.json:card.skillReroll.coins.{A}", spec: "int min=0", fmt: NUM },
    ],
    RARITIES.map((r, i) => [
      r,
      i + 1,
      RARITY_BASE[r],
      CONSTELLATION_BONUS[r],
      card.levelExpTotal[r],
      card.refundRateByRarity?.[r] ?? card.refundRate,
      SHARD_FEED_BASE_EXP[r],
      NPC_RECYCLE_PRICES[r],
      CONSTELLATION_SHARD_COST[r],
      card.skillReroll.shards[r],
      card.skillReroll.coins[r],
    ]),
  )
  const N_RAR = RARITIES.length
  const rar = (i: number, col: keyof typeof RC) => cell(RAR, rarRow(i), RC[col])
  const rarCol = (col: keyof typeof RC) => range(RAR, RAR0, RC[col], RAR0 + N_RAR - 1, RC[col])
  const byRarity = (col: keyof typeof RC, idRef: string) => `INDEX(${rarCol(col)},MATCH(${idRef},${rarCol("id")},0))`

  // ===== cfg_global =====
  const globalRows: ListRow[] = [
    ["levelCap.normal", "普通卡等级上限", card.levelCap.normal, "progression.json:card.levelCap.normal", "int min=1"],
    ["levelCap.hero", "本体卡等级上限", card.levelCap.hero, "progression.json:card.levelCap.hero", "int min=1"],
    ["constellationCap.normal", "普通卡命座上限", card.constellationCap.normal, "progression.json:card.constellationCap.normal", "int min=1"],
    ["constellationCap.hero", "本体卡命座上限", card.constellationCap.hero, "progression.json:card.constellationCap.hero", "int min=1"],
    ["heroConstellation.capVsPrismatic", "本体满命相对 Prismatic 普通卡满命的倍率", card.heroConstellation.capVsPrismatic, "progression.json:card.heroConstellation.capVsPrismatic", "num min=1"],
    ["refundRate", "经验返还率回退值（无品质分档时）", card.refundRate, "progression.json:card.refundRate", "num min=0 max=1", PCT],
    ["shardsPerDismantle", "分解一张卡得到的同品质碎片数", card.shardsPerDismantle, "progression.json:card.shardsPerDismantle", "int min=1"],
    ["skillReroll.pityInterval", "洗技能逢 N 自选", card.skillReroll.pityInterval, "progression.json:card.skillReroll.pityInterval", "int min=2"],
    ["packSize", "每包张数", packsJson.packSize, "packs.json:packSize", "int min=1"],
    ["feed.directEquiv", "直接喂 1 张卡等效的同品质碎片数", DIRECT_FEED_CARD_SHARD_EQUIV, "code:DIRECT_FEED_CARD_SHARD_EQUIV", "int min=1"],
    ["recycle.dailyLimit", "NPC 回收每日全价张数", NPC_RECYCLE_DAILY_LIMIT, "code:NPC_RECYCLE_DAILY_LIMIT", "int min=1"],
    ["recycle.overflowRate", "超出全价额度后的回收折价率", NPC_RECYCLE_OVERFLOW_RATE, "code:NPC_RECYCLE_OVERFLOW_RATE", "num min=0 max=1", PCT],
    ["recycle.expDivisor", "回收时返还经验每多少点 +1 金币", NPC_RECYCLE_EXP_DIVISOR, "code:NPC_RECYCLE_EXP_DIVISOR", "int min=1"],
    ["market.listTaxRate", "市场挂牌税率", MARKET_LIST_TAX_RATE, "code:MARKET_LIST_TAX_RATE", "num min=0 max=1", PCT],
    ["market.tradeTaxRate", "市场成交税率", MARKET_TRADE_TAX_RATE, "code:MARKET_TRADE_TAX_RATE", "num min=0 max=1", PCT],
    ["market.taxFreeThreshold", "市场免税价格阈值（金币）", MARKET_TAX_FREE_THRESHOLD, "code:MARKET_TAX_FREE_THRESHOLD", "int min=0"],
    ["lf.slope1", "levelFactor：1~break1 级每级增量", 0.06, "code:levelFactorFor.slope1", "num min=0"],
    ["lf.slope2", "levelFactor：break1~break2 级每级增量", 0.08, "code:levelFactorFor.slope2", "num min=0"],
    ["lf.slope3", "levelFactor：break2 级之后每级增量", 0.12, "code:levelFactorFor.slope3", "num min=0"],
    ["lf.break1", "levelFactor 第一个分段点（等级）", 40, "code:levelFactorFor.break1", "int min=2"],
    ["lf.break2", "levelFactor 第二个分段点（等级）", 60, "code:levelFactorFor.break2", "int min=3"],
  ]
  const G = addList(wb, "cfg_global", globalRows)
  const g = G.at

  // ===== cfg_level_curve =====
  const CUR = "cfg_level_curve"
  const nCurve = card.levelCurve.normal.length
  addGrid(
    wb,
    CUR,
    [
      { header: "点序号（从 0 起）", width: 16 },
      { header: "等级（普通卡）", target: "progression.json:card.levelCurve.normal[{A}][0]", spec: "int min=1" },
      { header: "累计经验占比（普通卡）", target: "progression.json:card.levelCurve.normal[{A}][1]", spec: "num min=0 max=1", fmt: "0.0%", width: 20 },
      { header: "等级（本体卡）", target: "progression.json:card.levelCurve.hero[{A}][0]", spec: "int min=1" },
      { header: "累计经验占比（本体卡）", target: "progression.json:card.levelCurve.hero[{A}][1]", spec: "num min=0 max=1", fmt: "0.0%", width: 20 },
    ],
    card.levelCurve.normal.map((p, i) => [i, p[0], p[1], card.levelCurve.hero[i]?.[0] ?? null, card.levelCurve.hero[i]?.[1] ?? null]),
  )
  const curLv = range(CUR, 4, 2, 3 + nCurve, 2)
  const curFr = range(CUR, 4, 3, 3 + nCurve, 3)

  // ===== cfg_breakthrough =====
  const BT = "cfg_breakthrough"
  const btEntries = Object.entries(card.breakthroughCoins)
  addGrid(
    wb,
    BT,
    [
      { header: "突破等级（从该级升到下一级时付费）", width: 24 },
      { header: "金币", target: "progression.json:card.breakthroughCoins.{A}", spec: "int min=1", fmt: NUM },
    ],
    btEntries.map(([lv, coins]) => [Number(lv), coins]),
  )
  const btLv = range(BT, 4, 1, 3 + btEntries.length, 1)
  const btCoins = range(BT, 4, 2, 3 + btEntries.length, 2)

  // ===== cfg_tier_mult =====
  const TM = "cfg_tier_mult"
  const tierRows: [number, number][] = [[-3, 0.5], [-2, 0.65], [-1, 0.8], [0, 1], [1, 1.2], [2, 1.5], [3, 1.8]]
  addGrid(
    wb,
    TM,
    [
      { header: "级差 Δ（碎片/狗粮品质 − 目标卡品质，≤-3 与 ≥3 并档）", width: 34 },
      { header: "经验倍率", target: "code:shardFeedExpPerUnit.{A}", spec: "num gt=0", fmt: "0.00" },
    ],
    tierRows,
  )
  const tmDelta = range(TM, 4, 1, 10, 1)
  const tmMult = range(TM, 4, 2, 10, 2)
  const tier = (deltaExpr: string) => `INDEX(${tmMult},MATCH(MAX(-3,MIN(3,${deltaExpr})),${tmDelta},0))`

  // ===== cfg_supply_box / cfg_supply_res =====
  const SB = "cfg_supply_box"
  const boxIds = Object.keys(supply)
  addGrid(
    wb,
    SB,
    [
      { header: "箱子 id", width: 18 },
      { header: "名称" },
      { header: "离线封顶小时", target: "supply.json:boxes.{A}.capHours", spec: "int min=1 max=336" },
      { header: "每小时价值", target: "supply.json:boxes.{A}.valuePerHour", spec: "num gt=0", fmt: NUM2 },
      { header: "倾向占比 %", target: "supply.json:boxes.{A}.focusShare", spec: "int min=51 max=95" },
    ],
    boxIds.map((id) => [id, supply[id]!.name, supply[id]!.capHours, supply[id]!.valuePerHour, supply[id]!.focusShare]),
  )
  const sbId = range(SB, 4, 1, 3 + boxIds.length, 1)
  const sbValue = range(SB, 4, 4, 3 + boxIds.length, 4)

  const SR = "cfg_supply_res"
  const resRows = boxIds.flatMap((b) => supply[b]!.resources.map((r) => [b, r] as const))
  addGrid(
    wb,
    SR,
    [
      { header: "箱子 id", width: 18 },
      { header: "资源 id", width: 16 },
      { header: "名称" },
      { header: "类型", target: "ref:supply.json:boxes.{A}.resources[id={B}].kind" },
      { header: "卡包池", target: "ref:supply.json:boxes.{A}.resources[id={B}].pool" },
      { header: "折算价（1 个 = 多少价值）", target: "supply.json:boxes.{A}.resources[id={B}].worth", spec: "num gt=0", width: 22 },
      { header: "价值占比（权重）", target: "supply.json:boxes.{A}.resources[id={B}].share", spec: "num gt=0", width: 18 },
    ],
    resRows.map(([b, r]) => [b, r.id, r.name, r.kind, r.pool ?? null, r.worth, r.share]),
  )
  const srLast = 3 + resRows.length

  // ===== cfg_packs =====
  const PK = "cfg_packs"
  const poolIds = Object.keys(packsJson.packs)
  addGrid(
    wb,
    PK,
    [
      { header: "卡包 id", width: 14 },
      { header: "名称" },
      ...RARITIES.map((r) => ({
        header: r,
        target: `packs.json:packs.{A}.weights.${r}`,
        spec: "num gt=0 opt",
      })),
    ],
    poolIds.map((id) => [id, packsJson.packs[id]!.name, ...RARITIES.map((r) => packsJson.packs[id]!.weights[r] ?? null)]),
  )
  const pkW = (i: number, j: number) => cell(PK, 4 + i, 3 + j)
  const pkWRow = (i: number) => range(PK, 4 + i, 3, 4 + i, 2 + N_RAR)

  // ===== cfg_signin =====
  const SI = "cfg_signin"
  const signRows: [string, number | null, Reward][] = [
    ["base", null, signIn.base],
    ...Object.entries(signIn.bonus)
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([day, reward]): [string, number | null, Reward] => [`bonus.${day}`, Number(day), reward]),
  ]
  const signPools = [...new Set(signRows.flatMap(([, , r]) => (r.packs ?? []).map((p) => p.pool)))]
  addGrid(
    wb,
    SI,
    [
      { header: "奖励（base = 普通日）", width: 20 },
      { header: "本月第几天" },
      { header: "金币", target: "quests.json:signIn.{A}.coins", spec: "int min=1 opt", fmt: NUM },
      ...signPools.map((p) => ({
        header: p,
        target: `quests.json:signIn.{A}.packs[pool=${p}].count`,
        spec: "int min=1 opt",
      })),
    ],
    signRows.map(([key, day, reward]) => [
      key,
      day,
      reward.coins ?? null,
      ...signPools.map((p) => reward.packs?.find((x) => x.pool === p)?.count ?? null),
    ]),
  )
  const siLast = 3 + signRows.length
  const siDays = range(SI, 5, 2, siLast, 2)

  // ===== cfg_assumptions =====
  const seg = [1, 15, 25, 40, 50, 60, 70, 80]
  const assumptionRows: ListRow[] = [
    ["days.month", "一个月按多少天算", 30, "sim", "int min=1 max=31"],
    ["signin.days", "月内签到天数（文档口径 28）", 28, "sim", "int min=1 max=31"],
    ...seg.map((lv, i): ListRow => [`seg.${i}`, i === 0 ? "每 1000 经验 BP 分段：起点" : `分段终点 ${i}`, lv, "sim", "int min=1"]),
    ["feed.keepShare", "每月产出的卡里保留不喂的比例", 0.3, "sim", "num min=0 max=1", PCT],
    ["feed.maxRank", "拿来直接喂卡的最高品质序号（4 = C~E）", 4, "sim", "int min=1 max=7"],
    ["recycle.coins.low", "NPC 回收月金币收入（低）", 5000, "sim", "int min=0"],
    ["recycle.coins.high", "NPC 回收月金币收入（高）", 10000, "sim", "int min=0"],
    ["sink.shardShop.low", "碎片商店月消耗金币（低）", 5800, "sim", "int min=0"],
    ["sink.shardShop.high", "碎片商店月消耗金币（高）", 5800, "sim", "int min=0"],
    ["sink.rerolls.low", "月洗技能次数（低）", 20, "sim", "int min=0"],
    ["sink.rerolls.high", "月洗技能次数（高）", 47, "sim", "int min=0"],
    ["sink.chip.low", "强化 MOD 芯片月消耗金币（低）", 8000, "sim", "int min=0"],
    ["sink.chip.high", "强化 MOD 芯片月消耗金币（高）", 12000, "sim", "int min=0"],
    ["sink.marketTax.low", "市场交易税月消耗金币（低）", 1500, "sim", "int min=0"],
    ["sink.marketTax.high", "市场交易税月消耗金币（高）", 4000, "sim", "int min=0"],
    ["team.size", "成型目标：队伍人数", 7, "sim", "int min=1 max=14"],
    ["team.rarity", "成型目标：品质（也是洗技能、喂卡的目标品质）", "L", `sim`, `enum=${RARITIES.join(",")}`],
    ["team.level", "成型目标：等级", 80, "sim", "int min=1"],
    ["team.constellation", "成型目标：命座", 0, "sim", "int min=0 max=12"],
    ["sample.rarity", "回收损耗样本卡品质", "L", "sim", `enum=${RARITIES.join(",")}`],
    ["sample.levelA", "回收损耗样本卡等级 A", 40, "sim", "int min=1"],
    ["sample.levelB", "回收损耗样本卡等级 B", 80, "sim", "int min=1"],
  ]
  const A = addList(wb, "cfg_assumptions", assumptionRows)
  const a = A.at

  // ---------- 公共公式片段 ----------
  const levelFactor = (lv: string) => {
    const x = `MAX(${lv},1)`
    return `(1+${g("lf.slope1")}*MIN(${x}-1,${g("lf.break1")}-1)+${g("lf.slope2")}*MIN(MAX(${x}-${g("lf.break1")},0),${g("lf.break2")}-${g("lf.break1")})+${g("lf.slope3")}*MAX(${x}-${g("lf.break2")},0))`
  }
  const curveIdx = (lv: string) => `MATCH(MAX(${lv},INDEX(${curLv},1)),${curLv},1)`
  const curveFrac = (lv: string, idx: string) => {
    const next = `MIN(${idx}+1,${nCurve})`
    return `INDEX(${curFr},${idx})+(INDEX(${curFr},${next})-INDEX(${curFr},${idx}))*IF(INDEX(${curLv},${next})=INDEX(${curLv},${idx}),0,(${lv}-INDEX(${curLv},${idx}))/(INDEX(${curLv},${next})-INDEX(${curLv},${idx})))`
  }

  // ===== sim_feed_matrix =====
  const FM = "sim_feed_matrix"
  const fm = wb.addWorksheet(FM)
  fm.getColumn(1).width = 30
  for (let c = 2; c <= 9; c += 1) fm.getColumn(c).width = 13
  label(fm, 1, 1, "7×7 碎片 / 直接喂卡经验换算（验算页，全部公式，引用 cfg_rarity / cfg_tier_mult / cfg_global）", true)
  const FM_B1 = { title: 3, head: 4, first: 5 }
  const FM_B2 = { title: 14, head: 15, first: 16 }
  const FM_B3 = { title: 25, head: 26, first: 27 }
  const fmBlock = (b: { title: number; head: number; first: number }, text: string, cellFormula: (i: number, j: number) => string, fmt: string) => {
    section(fm, b.title, text)
    headerRow(fm, b.head, 1, [{ text: "碎片品质 ↓ / 目标卡 →" }, ...RARITIES.map((_, j) => ({ f: `=${rar(j, "id")}` }))])
    for (let i = 0; i < N_RAR; i += 1) {
      const head = fm.getCell(b.first + i, 1)
      head.value = { formula: rar(i, "id") }
      head.font = { bold: true }
      for (let j = 0; j < N_RAR; j += 1) formula(fm, b.first + i, 2 + j, cellFormula(i, j), fmt)
    }
  }
  fmBlock(
    FM_B1,
    "单片碎片喂给目标卡的经验 = ROUND(单片基础经验 × 级差倍率)",
    (i, j) => `ROUND(${rar(i, "shard")}*${tier(`${rar(i, "rank")}-${rar(j, "rank")}`)},0)`,
    NUM,
  )
  fmBlock(
    FM_B2,
    "直接喂 1 张白板卡的经验 = 等效碎片数 × 单片经验",
    (i, j) => `${g("feed.directEquiv")}*${local(FM_B1.first + i, 2 + j)}`,
    NUM,
  )
  fmBlock(
    FM_B3,
    "把一张目标卡喂满需要的同品质白板卡张数（满级累计经验 ÷ 直接喂经验，向上取整）",
    (i, j) => `ROUNDUP(${rar(j, "exp")}/${local(FM_B2.first + i, 2 + j)},0)`,
    NUM,
  )
  const feedDirect = (i: number, targetRef: string) =>
    `INDEX(${FM}!$B$${FM_B2.first + i}:$${colName(1 + N_RAR)}$${FM_B2.first + i},1,MATCH(${targetRef},${FM}!$B$${FM_B2.head}:$${colName(1 + N_RAR)}$${FM_B2.head},0))`

  // ===== sim_bp_per_exp =====
  const BP = "sim_bp_per_exp"
  const bp = wb.addWorksheet(BP)
  bp.getColumn(1).width = 26
  for (let c = 2; c <= 10; c += 1) bp.getColumn(c).width = 13
  label(bp, 1, 1, "每 1000 经验换多少 BP（验算页，全部公式；分段起止等级在 cfg_assumptions 的 seg.*）", true)
  const nSeg = seg.length - 1
  const P = { head: 3, from: 4, to: 5, idxFrom: 6, idxTo: 7, fracFrom: 8, fracTo: 9, lfFrom: 10, lfTo: 11, coins: 12 }
  headerRow(bp, P.head, 1, [
    { text: "分段参数" },
    ...Array.from({ length: nSeg }, (_, s) => ({ f: `="Lv"&${colName(2 + s)}${P.from}&"→"&${colName(2 + s)}${P.to}` })),
  ])
  const paramRows: [number, string][] = [
    [P.from, "起始等级"],
    [P.to, "结束等级"],
    [P.idxFrom, "起始所在曲线区间"],
    [P.idxTo, "结束所在曲线区间"],
    [P.fracFrom, "起始累计经验占比"],
    [P.fracTo, "结束累计经验占比"],
    [P.lfFrom, "起始 levelFactor"],
    [P.lfTo, "结束 levelFactor"],
    [P.coins, "本段突破金币"],
  ]
  for (const [r, text] of paramRows) label(bp, r, 1, text)
  for (let s = 0; s < nSeg; s += 1) {
    const c = 2 + s
    const at = (r: number) => local(r, c)
    formula(bp, P.from, c, `=${a(`seg.${s}`)}`)
    formula(bp, P.to, c, `=${a(`seg.${s + 1}`)}`)
    formula(bp, P.idxFrom, c, `=${curveIdx(at(P.from))}`)
    formula(bp, P.idxTo, c, `=${curveIdx(at(P.to))}`)
    formula(bp, P.fracFrom, c, `=${curveFrac(at(P.from), at(P.idxFrom))}`, "0.0000")
    formula(bp, P.fracTo, c, `=${curveFrac(at(P.to), at(P.idxTo))}`, "0.0000")
    formula(bp, P.lfFrom, c, `=${levelFactor(at(P.from))}`, "0.00")
    formula(bp, P.lfTo, c, `=${levelFactor(at(P.to))}`, "0.00")
    formula(bp, P.coins, c, `=IFERROR(INDEX(${btCoins},MATCH(${at(P.from)},${btLv},0)),0)`, NUM)
  }
  const bpBlock = (
    title: number,
    text: string,
    cellFormula: (i: number, c: number) => string,
    fmt: string,
    total?: (i: number, first: number, last: number, c: number) => string,
  ) => {
    section(bp, title, text)
    headerRow(bp, title + 1, 1, [
      { text: "品质" },
      ...Array.from({ length: nSeg }, (_, s) => ({ f: `=${colName(2 + s)}$${P.head}` })),
      ...(total ? [{ text: "全程" }] : []),
    ])
    for (let i = 0; i < N_RAR; i += 1) {
      const r = title + 2 + i
      const head = bp.getCell(r, 1)
      head.value = { formula: rar(i, "id") }
      head.font = { bold: true }
      for (let s = 0; s < nSeg; s += 1) formula(bp, r, 2 + s, cellFormula(i, 2 + s), fmt)
      if (total) formula(bp, r, 2 + nSeg, total(i, 2, 1 + nSeg, 2 + nSeg), fmt)
    }
  }
  const B_EXP = 14
  const B_NET = B_EXP + N_RAR + 3
  const B_END = B_NET + N_RAR + 3
  const B_PER = B_END + N_RAR + 3
  const B_SUM = B_PER + N_RAR + 3
  const expAt = (i: number, c: number) => local(B_EXP + 2 + i, c)
  const netAt = (i: number, c: number) => local(B_NET + 2 + i, c)
  bpBlock(
    B_EXP,
    "各段所需经验 = ROUND(满级累计经验×结束占比) − ROUND(满级累计经验×起始占比)",
    (i, c) => `ROUND(${rar(i, "exp")}*${local(P.fracTo, c)},0)-ROUND(${rar(i, "exp")}*${local(P.fracFrom, c)},0)`,
    NUM,
    (i, first, last) => `SUM(${expAt(i, first)}:${expAt(i, last)})`,
  )
  bpBlock(
    B_NET,
    "各段净增 BP（0 命）= 品质基础值 × (结束 levelFactor − 起始 levelFactor)",
    (i, c) => `${rar(i, "base")}*(${local(P.lfTo, c)}-${local(P.lfFrom, c)})`,
    NUM,
    (i, first, last) => `SUM(${netAt(i, first)}:${netAt(i, last)})`,
  )
  bpBlock(B_END, "各段结束时的 BP（0 命）", (i, c) => `${rar(i, "base")}*${local(P.lfTo, c)}`, NUM)
  bpBlock(
    B_PER,
    "每 1,000 经验换多少 BP",
    (i, c) => `IF(${expAt(i, c)}=0,0,${netAt(i, c)}/${expAt(i, c)}*1000)`,
    NUM2,
    (i, _first, _last, c) => `IF(${expAt(i, c)}=0,0,${netAt(i, c)}/${expAt(i, c)}*1000)`,
  )
  section(bp, B_SUM, "全品质 1→满级 与 0→满命汇总")
  headerRow(bp, B_SUM + 1, 1, ["品质", "基础值", "满级 0 命 BP", "1→满级经验", "均每 1k 经验 BP", "单命座系数", "满命 BP", "升 1 命碎片"].map((text) => ({ text })))
  for (let i = 0; i < N_RAR; i += 1) {
    const r = B_SUM + 2 + i
    bp.getCell(r, 1).value = { formula: rar(i, "id") }
    bp.getCell(r, 1).font = { bold: true }
    formula(bp, r, 2, `=${rar(i, "base")}`, NUM)
    formula(bp, r, 3, `=${rar(i, "base")}*${levelFactor(g("levelCap.normal"))}`, NUM)
    formula(bp, r, 4, `=${rar(i, "exp")}`, NUM)
    formula(bp, r, 5, `=(${local(r, 3)}-${local(r, 2)})/${local(r, 4)}*1000`, NUM2)
    formula(bp, r, 6, `=${rar(i, "bonus")}`, PCT)
    formula(bp, r, 7, `=${local(r, 3)}*(1+${local(r, 6)}*${g("constellationCap.normal")})`, NUM)
    formula(bp, r, 8, `=${rar(i, "conShard")}`, NUM)
  }

  // ===== sim_recycle =====
  const RC2 = "sim_recycle"
  const rc = wb.addWorksheet(RC2)
  rc.getColumn(1).width = 30
  for (let c = 2; c <= 9; c += 1) rc.getColumn(c).width = 15
  label(rc, 1, 1, "回收 / 分解 / 市场的返还与损耗（验算页，全部公式）", true)
  label(rc, 3, 1, "1 金币 = 多少经验")
  const coinToExp = "$B$3"
  formula(
    rc,
    3,
    2,
    `=INDEX(${range(SR, 4, 6, srLast, 6)},MATCH("coins",${range(SR, 4, 2, srLast, 2)},0))/INDEX(${range(SR, 4, 6, srLast, 6)},MATCH("expPool",${range(SR, 4, 2, srLast, 2)},0))`,
    "0.0",
  )
  section(rc, 5, "1 级白板燃料卡：回收 vs 分解（分解 = 分解碎片数 × 同阶单片经验）")
  headerRow(rc, 6, 1, ["品质", "分解产出（经验）", "回收全价（金币）", "回收等价经验", "回收/分解返还比", "损耗率", "超额回收单价（金币）", "超额等价经验", "超额返还比"].map((text) => ({ text })))
  for (let i = 0; i < N_RAR; i += 1) {
    const r = 7 + i
    rc.getCell(r, 1).value = { formula: rar(i, "id") }
    rc.getCell(r, 1).font = { bold: true }
    formula(rc, r, 2, `=${g("shardsPerDismantle")}*ROUND(${rar(i, "shard")}*INDEX(${tmMult},MATCH(0,${tmDelta},0)),0)`, NUM)
    formula(rc, r, 3, `=${rar(i, "price")}`, NUM)
    formula(rc, r, 4, `=${local(r, 3)}*${coinToExp}`, NUM)
    formula(rc, r, 5, `=${local(r, 4)}/${local(r, 2)}`, PCT)
    formula(rc, r, 6, `=1-${local(r, 5)}`, PCT)
    formula(rc, r, 7, `=MAX(1,FLOOR(${local(r, 3)}*${g("recycle.overflowRate")},1))`, NUM)
    formula(rc, r, 8, `=${local(r, 7)}*${coinToExp}`, NUM)
    formula(rc, r, 9, `=${local(r, 8)}/${local(r, 2)}`, PCT)
  }
  section(rc, 16, "培养过的卡：分解 vs 回收 vs 玩家市场（样本品质与等级见 cfg_assumptions 的 sample.*）")
  label(rc, 17, 1, "样本品质")
  formula(rc, 17, 2, `=${a("sample.rarity")}`)
  headerRow(rc, 18, 1, [{ text: "指标" }, { f: `="Lv"&B19` }, { f: `="Lv"&C19` }])
  const sample = (c: number, levelKey: string) => {
    const col = colName(c)
    const at = (r: number) => `${col}${r}`
    const T = "$B$17"
    formula(rc, 19, c, `=${a(levelKey)}`)
    formula(rc, 20, c, `=${curveIdx(at(19))}`)
    formula(rc, 21, c, `=ROUND(${byRarity("exp", T)}*(${curveFrac(at(19), at(20))}),0)`, NUM)
    formula(rc, 22, c, `=SUMIF(${btLv},"<"&${at(19)},${btCoins})`, NUM)
    formula(rc, 23, c, `=${at(21)}+${at(22)}*${coinToExp}`, NUM)
    formula(rc, 24, c, `=FLOOR(${at(21)}*${byRarity("refund", T)},1)`, NUM)
    formula(rc, 25, c, `=${g("shardsPerDismantle")}*ROUND(${byRarity("shard", T)}*INDEX(${tmMult},MATCH(0,${tmDelta},0)),0)`, NUM)
    formula(rc, 26, c, `=(${at(24)}+${at(25)})/${at(23)}`, PCT)
    formula(rc, 27, c, `=1-${at(26)}`, PCT)
    formula(rc, 28, c, `=${byRarity("price", T)}+FLOOR(${at(24)}/${g("recycle.expDivisor")},1)`, NUM)
    formula(rc, 29, c, `=${at(28)}*${coinToExp}`, NUM)
    formula(rc, 30, c, `=${at(29)}/${at(23)}`, PCT)
    formula(rc, 31, c, `=1-${at(30)}`, PCT)
    formula(rc, 32, c, `=${g("market.listTaxRate")}+${g("market.tradeTaxRate")}`, PCT)
    formula(rc, 33, c, `=1-${at(32)}`, PCT)
    formula(rc, 34, c, `=${at(32)}`, PCT)
  }
  sample(2, "sample.levelA")
  sample(3, "sample.levelB")
  ;[
    [19, "等级"],
    [20, "所在曲线区间"],
    [21, "累计投入经验"],
    [22, "已付突破金币"],
    [23, "投入合计（等价经验）"],
    [24, "分解：返还经验"],
    [25, "分解：碎片折合经验"],
    [26, "分解：返还占比"],
    [27, "分解：损耗率"],
    [28, "回收（全价）：金币"],
    [29, "回收：等价经验"],
    [30, "回收：返还占比"],
    [31, "回收：损耗率"],
    [32, "市场：税率（挂牌 + 成交）"],
    [33, "市场：返还占比"],
    [34, "市场：损耗率"],
  ].forEach(([r, text]) => label(rc, r as number, 1, text as string))

  // ===== sim_monthly =====
  const MO = "sim_monthly"
  const mo = wb.addWorksheet(MO)
  mo.getColumn(1).width = 34
  for (let c = 2; c <= 14; c += 1) mo.getColumn(c).width = 14
  label(mo, 1, 1, "月产出 / 消耗汇总（验算页，全部公式；补给箱按每天领取、不浪费封顶计算）", true)

  // A. 补给箱
  section(mo, 3, "A. 补给箱月产出 = 天数 × 24 × 每小时价值 × 占比 ÷ 同箱占比合计 ÷ 折算价")
  headerRow(mo, 4, 1, ["箱子", "资源", "类型", "卡包池", "月产出量"].map((text) => ({ text })))
  const sa0 = 5
  const saLast = sa0 + resRows.length - 1
  resRows.forEach((_, k) => {
    const r = sa0 + k
    const s = 4 + k
    formula(mo, r, 1, `=${cell(SR, s, 1)}`)
    formula(mo, r, 2, `=${cell(SR, s, 2)}`)
    formula(mo, r, 3, `=${cell(SR, s, 4)}`)
    formula(mo, r, 4, `=${cell(SR, s, 5)}&""`)
    formula(
      mo,
      r,
      5,
      `=${a("days.month")}*24*INDEX(${sbValue},MATCH(${local(r, 1)},${sbId},0))*${cell(SR, s, 7)}/SUMIF(${range(SR, 4, 1, srLast, 1)},${local(r, 1)},${range(SR, 4, 7, srLast, 7)})/${cell(SR, s, 6)}`,
      NUM,
    )
  })
  const saKind = `$C$${sa0}:$C$${saLast}`
  const saPool = `$D$${sa0}:$D$${saLast}`
  const saQty = `$E$${sa0}:$E$${saLast}`
  const supplyCoinsRow = saLast + 2
  label(mo, supplyCoinsRow, 1, "补给箱 · 金币合计")
  formula(mo, supplyCoinsRow, 5, `=SUMIFS(${saQty},${saKind},"coins")`, NUM)
  label(mo, supplyCoinsRow + 1, 1, "补给箱 · 经验池合计")
  formula(mo, supplyCoinsRow + 1, 5, `=SUMIFS(${saQty},${saKind},"expPool")`, NUM)
  const supplyCoins = `$E$${supplyCoinsRow}`
  const supplyExpPool = `$E$${supplyCoinsRow + 1}`

  // B. 签到
  const sbTitle = supplyCoinsRow + 3
  section(mo, sbTitle, "B. 签到月产出 = 普通日数 × 普通奖励 + 当月已到的特别奖励")
  label(mo, sbTitle + 1, 1, "当月签到天数")
  formula(mo, sbTitle + 1, 2, `=${a("signin.days")}`)
  label(mo, sbTitle + 2, 1, "其中特别奖励日数")
  formula(mo, sbTitle + 2, 2, `=COUNTIFS(${siDays},">0",${siDays},"<="&B${sbTitle + 1})`)
  label(mo, sbTitle + 3, 1, "普通日数")
  formula(mo, sbTitle + 3, 2, `=B${sbTitle + 1}-B${sbTitle + 2}`)
  const normalDays = `$B$${sbTitle + 3}`
  headerRow(mo, sbTitle + 4, 1, ["项目", "类型", "月产出量"].map((text) => ({ text })))
  const signCoinsRow = sbTitle + 5
  label(mo, signCoinsRow, 1, "金币")
  label(mo, signCoinsRow, 2, "coins")
  const signAmount = (col: number) =>
    `=${cell(SI, 4, col)}*${normalDays}+SUMIFS(${range(SI, 5, col, siLast, col)},${siDays},">0",${siDays},"<="&$B$${sbTitle + 1})`
  formula(mo, signCoinsRow, 3, signAmount(3), NUM)
  signPools.forEach((_, k) => {
    const r = signCoinsRow + 1 + k
    formula(mo, r, 1, `=${cell(SI, 1, 4 + k)}`)
    label(mo, r, 2, "pack")
    formula(mo, r, 3, signAmount(4 + k), NUM)
  })
  const signPackFirst = signCoinsRow + 1
  const signPackLast = signCoinsRow + signPools.length
  const signCoins = `$C$${signCoinsRow}`

  // C. 卡包与卡牌
  const cTitle = signPackLast + 2
  section(mo, cTitle, "C. 卡包与卡牌月产出（各品质张数 = 包数 × 每包张数 × 该品质权重 ÷ 权重合计）")
  headerRow(mo, cTitle + 1, 1, [
    { text: "卡包池" },
    { text: "签到包数" },
    { text: "补给箱包数" },
    { text: "合计包数" },
    { text: "合计张数" },
    ...RARITIES.map((_, j) => ({ f: `=${rar(j, "id")}` })),
  ])
  const c0 = cTitle + 2
  poolIds.forEach((_, i) => {
    const r = c0 + i
    formula(mo, r, 1, `=${cell(PK, 4 + i, 1)}`)
    formula(mo, r, 2, `=SUMIF($A$${signPackFirst}:$A$${signPackLast},${local(r, 1)},$C$${signPackFirst}:$C$${signPackLast})`, NUM)
    formula(mo, r, 3, `=SUMIFS(${saQty},${saKind},"pack",${saPool},${local(r, 1)})`, NUM)
    formula(mo, r, 4, `=${local(r, 2)}+${local(r, 3)}`, NUM)
    formula(mo, r, 5, `=${local(r, 4)}*${g("packSize")}`, NUM)
    RARITIES.forEach((_, j) => {
      formula(mo, r, 6 + j, `=IF(SUM(${pkWRow(i)})=0,0,${local(r, 5)}*${pkW(i, j)}/SUM(${pkWRow(i)}))`, NUM)
    })
  })
  const cLast = c0 + poolIds.length - 1
  const cTotal = cLast + 1
  label(mo, cTotal, 1, "合计", true)
  for (let c = 2; c <= 5 + N_RAR; c += 1) formula(mo, cTotal, c, `=SUM(${local(c0, c)}:${local(cLast, c)})`, NUM)
  const totalPacks = `$D$${cTotal}`
  const totalCards = `$E$${cTotal}`
  const cardsOf = (j: number) => local(cTotal, 6 + j)
  const cardHeader = `$F$${cTitle + 1}:$${colName(5 + N_RAR)}$${cTitle + 1}`
  const cardTotals = `$F$${cTotal}:$${colName(5 + N_RAR)}$${cTotal}`

  // D. 直接喂卡
  const dTitle = cTotal + 2
  section(mo, dTitle, "D. 直接喂卡折算经验（可喂卡 = 月产出 ×(1−保留比例)，只喂序号 ≤ 上限的品质，喂给目标品质卡）")
  label(mo, dTitle + 1, 1, "目标品质")
  formula(mo, dTitle + 1, 2, `=${a("team.rarity")}`)
  const T = `$B$${dTitle + 1}`
  headerRow(mo, dTitle + 2, 1, ["品质", "月产出张数", "可喂张数", "单张等效经验", "月折算经验"].map((text) => ({ text })))
  const d0 = dTitle + 3
  for (let i = 0; i < N_RAR; i += 1) {
    const r = d0 + i
    formula(mo, r, 1, `=${rar(i, "id")}`)
    formula(mo, r, 2, `=${cardsOf(i)}`, NUM)
    formula(mo, r, 3, `=IF(${rar(i, "rank")}<=${a("feed.maxRank")},${local(r, 2)}*(1-${a("feed.keepShare")}),0)`, NUM)
    formula(mo, r, 4, `=${feedDirect(i, T)}`, NUM)
    formula(mo, r, 5, `=${local(r, 3)}*${local(r, 4)}`, NUM)
  }
  const dLast = d0 + N_RAR - 1
  const feedTotalRow = dLast + 1
  label(mo, feedTotalRow, 1, "直接喂卡折算经验合计", true)
  formula(mo, feedTotalRow, 5, `=SUM(${local(d0, 5)}:${local(dLast, 5)})`, NUM)
  label(mo, feedTotalRow + 1, 1, "目标品质卡月产出张数")
  formula(mo, feedTotalRow + 1, 5, `=INDEX(${cardTotals},1,MATCH(${T},${cardHeader},0))`, NUM)
  label(mo, feedTotalRow + 2, 1, "可拆多余卡 → 目标品质碎片/月")
  formula(mo, feedTotalRow + 2, 5, `=${local(feedTotalRow + 1, 5)}*(1-${a("feed.keepShare")})*${g("shardsPerDismantle")}`, NUM)
  const feedExp = `$E$${feedTotalRow}`
  const shardsPerMonth = `$E$${feedTotalRow + 2}`

  // E. 汇总
  const eTitle = feedTotalRow + 4
  section(mo, eTitle, "E. 月度汇总（保守 = 产出取低、消耗取高；乐观相反）")
  headerRow(mo, eTitle + 1, 1, ["项目", "保守", "乐观"].map((text) => ({ text })))
  const eRows: [string, string, string, string?][] = [
    ["金币产出：签到", `=${signCoins}`, `=${signCoins}`],
    ["金币产出：补给箱", `=${supplyCoins}`, `=${supplyCoins}`],
    ["金币产出：NPC 回收（估算）", `=${a("recycle.coins.low")}`, `=${a("recycle.coins.high")}`],
  ]
  const e0 = eTitle + 2
  eRows.forEach(([text, lo, hi], k) => {
    label(mo, e0 + k, 1, text)
    formula(mo, e0 + k, 2, lo, NUM)
    formula(mo, e0 + k, 3, hi, NUM)
  })
  const prodRow = e0 + eRows.length
  label(mo, prodRow, 1, "金币产出合计", true)
  formula(mo, prodRow, 2, `=SUM(B${e0}:B${prodRow - 1})`, NUM)
  formula(mo, prodRow, 3, `=SUM(C${e0}:C${prodRow - 1})`, NUM)
  const sinkDefs: [string, string, string][] = [
    ["金币消耗：碎片商店", `=${a("sink.shardShop.high")}`, `=${a("sink.shardShop.low")}`],
    ["金币消耗：洗技能", `=${a("sink.rerolls.high")}*${byRarity("rrCoins", T)}`, `=${a("sink.rerolls.low")}*${byRarity("rrCoins", T)}`],
    ["金币消耗：强化 MOD 芯片", `=${a("sink.chip.high")}`, `=${a("sink.chip.low")}`],
    ["金币消耗：市场交易税", `=${a("sink.marketTax.high")}`, `=${a("sink.marketTax.low")}`],
  ]
  const s0 = prodRow + 1
  sinkDefs.forEach(([text, hi, lo], k) => {
    label(mo, s0 + k, 1, text)
    formula(mo, s0 + k, 2, hi, NUM)
    formula(mo, s0 + k, 3, lo, NUM)
  })
  const sinkRow = s0 + sinkDefs.length
  label(mo, sinkRow, 1, "金币消耗合计（不含突破）", true)
  formula(mo, sinkRow, 2, `=SUM(B${s0}:B${sinkRow - 1})`, NUM)
  formula(mo, sinkRow, 3, `=SUM(C${s0}:C${sinkRow - 1})`, NUM)
  const netRow = sinkRow + 1
  label(mo, netRow, 1, "金币结余（可用于突破）", true)
  formula(mo, netRow, 2, `=B${prodRow}-B${sinkRow}`, NUM)
  formula(mo, netRow, 3, `=C${prodRow}-C${sinkRow}`, NUM)
  label(mo, netRow + 1, 1, "单卡 40→80 突破金币合计")
  formula(mo, netRow + 1, 2, `=SUM(${btCoins})`, NUM)
  formula(mo, netRow + 1, 3, `=SUM(${btCoins})`, NUM)
  label(mo, netRow + 2, 1, "结余可突破满级卡张数")
  formula(mo, netRow + 2, 2, `=B${netRow}/B${netRow + 1}`, "0.0")
  formula(mo, netRow + 2, 3, `=C${netRow}/C${netRow + 1}`, "0.0")
  label(mo, netRow + 4, 1, "经验池月产出（补给箱）")
  formula(mo, netRow + 4, 2, `=${supplyExpPool}`, NUM)
  formula(mo, netRow + 4, 3, `=${supplyExpPool}`, NUM)
  label(mo, netRow + 5, 1, "直接喂卡折算经验")
  formula(mo, netRow + 5, 2, `=${feedExp}`, NUM)
  formula(mo, netRow + 5, 3, `=${feedExp}`, NUM)
  label(mo, netRow + 6, 1, "月经验合计", true)
  formula(mo, netRow + 6, 2, `=B${netRow + 4}+B${netRow + 5}`, NUM)
  formula(mo, netRow + 6, 3, `=C${netRow + 4}+C${netRow + 5}`, NUM)
  label(mo, netRow + 7, 1, "卡包月产出 / 卡牌月产出")
  formula(mo, netRow + 7, 2, `=${totalPacks}`, NUM)
  formula(mo, netRow + 7, 3, `=${totalCards}`, NUM)
  const moNet = netRow
  const moExp = netRow + 6

  // ===== sim_formation =====
  const FO = "sim_formation"
  const fo = wb.addWorksheet(FO)
  fo.getColumn(1).width = 36
  fo.getColumn(2).width = 16
  fo.getColumn(3).width = 16
  label(fo, 1, 1, "成型天数（验算页，全部公式）：队伍养成到目标所需的经验 / 金币 / 碎片，各自按月供给折算天数，取最慢的一项", true)
  headerRow(fo, 3, 1, ["项目", "保守", "乐观"].map((text) => ({ text })))
  const both = (r: number, text: string, f: string, fmt?: string, f2?: string) => {
    label(fo, r, 1, text)
    formula(fo, r, 2, f, fmt)
    formula(fo, r, 3, f2 ?? f, fmt)
  }
  both(4, "队伍人数", `=${a("team.size")}`)
  both(5, "目标品质", `=${a("team.rarity")}`)
  both(6, "目标等级", `=${a("team.level")}`)
  both(7, "目标命座", `=${a("team.constellation")}`)
  both(8, "目标等级所在曲线区间", `=${curveIdx("B6")}`)
  both(9, "单卡所需经验", `=ROUND(${byRarity("exp", "B5")}*(${curveFrac("B6", "B8")}),0)`, NUM)
  both(10, "单卡突破金币", `=SUMIF(${btLv},"<"&B6,${btCoins})`, NUM)
  both(11, "单卡命座碎片", `=B7*${byRarity("conShard", "B5")}`, NUM)
  both(12, "全队所需经验", `=B4*B9`, NUM)
  both(13, "全队所需突破金币", `=B4*B10`, NUM)
  both(14, "全队所需命座碎片", `=B4*B11`, NUM)
  both(16, "月经验供给", `=${MO}!B${moExp}`, NUM, `=${MO}!C${moExp}`)
  both(17, "月金币结余（突破用）", `=${MO}!B${moNet}`, NUM, `=${MO}!C${moNet}`)
  both(18, "月命座碎片供给", `=${MO}!${shardsPerMonth}`, NUM)
  const days = (need: string, have: string) => `=IF(${need}=0,0,IF(${have}<=0,9999,${need}/${have}*${a("days.month")}))`
  fo.getCell(20, 1).value = "天数（9999 = 该资源月供给 ≤ 0，永远凑不齐）"
  fo.getCell(20, 1).font = { bold: true }
  both(21, "经验瓶颈天数", days("B12", "B16"), "0.0", days("C12", "C16"))
  both(22, "金币瓶颈天数", days("B13", "B17"), "0.0", days("C13", "C17"))
  both(23, "碎片瓶颈天数", days("B14", "B18"), "0.0", days("C14", "C18"))
  both(24, "成型天数", `=MAX(B21:B23)`, "0.0", `=MAX(C21:C23)`)
  both(25, "折合月数", `=B24/${a("days.month")}`, "0.00", `=C24/${a("days.month")}`)
  both(26, "目标每多 1 命，碎片瓶颈多出的天数", `=IF(B18<=0,9999,B4*${byRarity("conShard", "B5")}/B18*${a("days.month")})`, "0.0")
  fo.getCell(24, 1).font = { bold: true }

  return wb
}
