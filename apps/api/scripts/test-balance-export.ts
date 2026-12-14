// 配表导表的测试：不碰真实的 content/ 和 xlsx，复制一份 content/ 到临时目录，改内存里的表再走导表流程。
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import type ExcelJS from "exceljs"

import { buildBalanceWorkbook } from "./lib/balance/build"
import { planExport } from "./lib/balance/export"

const REAL_CONTENT = path.resolve(import.meta.dirname, "../../../content")
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "choke-balance-"))
fs.cpSync(REAL_CONTENT, tmp, { recursive: true })

let failed = 0
function test(name: string, fn: () => void) {
  try {
    fn()
    console.log(`  ok  ${name}`)
  } catch (error) {
    failed += 1
    console.error(`  FAIL ${name}\n${(error as Error).message}`)
  }
}

/** 在配置页里找「行键 + 列名」对应的格子 */
function cellOf(wb: ExcelJS.Workbook, sheet: string, rowKey: string, header: string): ExcelJS.Cell {
  const ws = wb.getWorksheet(sheet)!
  let col = 0
  ws.getRow(1).eachCell((c, n) => {
    if (c.value === header) col = n
  })
  assert.ok(col > 0, `${sheet} 里没有列 ${header}`)
  for (let r = 2; r <= ws.rowCount; r += 1) if (ws.getCell(r, 1).value === rowKey) return ws.getCell(r, col)
  throw new Error(`${sheet} 里没有行 ${rowKey}`)
}

const fresh = () => buildBalanceWorkbook(tmp)

console.log("balance export tests")

test("刚生成的表导出，和 content/ 完全一致", () => {
  const plan = planExport(fresh(), tmp)
  assert.deepEqual(plan.errors, [])
  assert.deepEqual(plan.warnings, [])
  assert.equal(plan.changes.length, 0)
})

test("验算页的数值格全是公式", () => {
  const wb = fresh()
  for (const ws of wb.worksheets.filter((s) => s.name.startsWith("sim_"))) {
    let formulas = 0
    ws.eachRow((row) =>
      row.eachCell((c) => {
        if (typeof c.value === "number") throw new Error(`${ws.name}!${c.address} 是写死的数字 ${c.value}`)
        if (c.value && typeof c.value === "object" && "formula" in c.value) formulas += 1
      }),
    )
    assert.ok(formulas > 0, `${ws.name} 没有公式`)
  }
})

test("改一个数，只改那一处，别的字节不动", () => {
  const wb = fresh()
  cellOf(wb, "cfg_rarity", "L", "满级累计经验").value = 123456
  const plan = planExport(wb, tmp)
  assert.deepEqual(plan.errors, [])
  assert.equal(plan.changes.length, 1)
  assert.equal(plan.changes[0]!.path, "card.levelExpTotal.L")
  assert.equal(plan.changes[0]!.to, 123456)
  const [file] = plan.files
  const a = file!.before.split("\n")
  const b = file!.after.split("\n")
  assert.equal(a.length, b.length)
  assert.equal(a.filter((line, i) => line !== b[i]).length, 1)
})

test("公式有缓存值就取缓存值；没缓存就报错，不会把公式写进去", () => {
  const wb = fresh()
  cellOf(wb, "cfg_rarity", "L", "满级累计经验").value = { formula: "1000*120", result: 120000 }
  const ok = planExport(wb, tmp)
  assert.deepEqual(ok.errors, [])
  assert.equal(ok.changes[0]?.to, 120000)

  const bad = fresh()
  cellOf(bad, "cfg_rarity", "L", "满级累计经验").value = { formula: "1000*120" }
  const plan = planExport(bad, tmp)
  assert.equal(plan.files.length, 0)
  assert.ok(plan.errors.some((e) => e.includes("缓存")), plan.errors.join("\n"))
})

test("非法数值：越界、非整数、文本、空白、非有限数都拦下", () => {
  const cases: [string, string, string, ExcelJS.CellValue, string][] = [
    ["cfg_global", "refundRate", "值", 1.5, "不能大于"],
    ["cfg_global", "levelCap.normal", "值", 80.5, "整数"],
    ["cfg_rarity", "L", "满级累计经验", "很多", "数字"],
    ["cfg_rarity", "L", "满级累计经验", null, "不能留空"],
    ["cfg_rarity", "L", "满级累计经验", Infinity, "有限"],
    ["cfg_packs", "normal", "C", 0, "必须大于"],
  ]
  for (const [sheet, rowKey, header, value, expected] of cases) {
    const wb = fresh()
    const cell = sheet === "cfg_global" ? cellOfList(wb, sheet, rowKey) : cellOf(wb, sheet, rowKey, header)
    cell.value = value
    const plan = planExport(wb, tmp)
    assert.ok(plan.errors.some((e) => e.includes(expected)), `${sheet}/${rowKey}/${header}=${String(value)} 应报「${expected}」，实际：${plan.errors.join("；") || "没报错"}`)
    assert.equal(plan.files.length, 0)
  }
})

test("改后过不了游戏自己的校验：曲线终点不是满级", () => {
  const wb = fresh()
  const ws = wb.getWorksheet("cfg_level_curve")!
  const last = ws.rowCount
  ws.getCell(last, 2).value = 79
  const plan = planExport(wb, tmp)
  assert.ok(plan.errors.length > 0)
  assert.equal(plan.files.length, 0)
})

test("代码里的常量和表不一致：只给警告，不写回", () => {
  const wb = fresh()
  cellOf(wb, "cfg_rarity", "L", "品质基础值 BP").value = 1
  const plan = planExport(wb, tmp)
  assert.deepEqual(plan.errors, [])
  assert.ok(plan.warnings.some((w) => w.includes("RARITY_BASE")))
  assert.equal(plan.changes.length, 0)
})

function cellOfList(wb: ExcelJS.Workbook, sheet: string, key: string): ExcelJS.Cell {
  const ws = wb.getWorksheet(sheet)!
  for (let r = 2; r <= ws.rowCount; r += 1) if (ws.getCell(r, 1).value === key) return ws.getCell(r, 3)
  throw new Error(`${sheet} 里没有 ${key}`)
}

fs.rmSync(tmp, { recursive: true, force: true })
if (failed > 0) {
  console.error(`${failed} 项失败`)
  process.exit(1)
}
