import type ExcelJS from "exceljs"

/**
 * 配置页（cfg_*）的读取与格式校验。构建脚本和导表脚本共用这里的约定，布局不会各写各的。
 *
 * 两种版式，用 A2 区分：
 *   表格版（A2 = "回写目标"）  第 1 行列名、第 2 行每列的回写目标、第 3 行每列的校验，第 4 行起是数据，A 列是行键
 *   列表版（其余）            第 1 行表头；之后每行一个参数：A 键 / B 说明 / C 值 / D 回写目标 / E 校验
 *
 * 回写目标：
 *   file.json:路径     导表时写回 content/ 里这个数字
 *   ref:file.json:路径  只做对照（JSON 里的字符串或数字必须和表一致），不写回
 *   code:NAME[.键]     数值在代码里（packages/shared），改表不生效，只提示表和代码是否一致
 *   sim                只给验算页用的假设，不写回
 * 路径里的 {A} {B} … 换成同一行对应列的内容。
 */

export const CFG_PREFIX = "cfg_"
export const SIM_PREFIX = "sim_"
export const GRID_MARK = "回写目标"

export type CellRead = { ok: true; value: number | string | null } | { ok: false; reason: string }

export function readCell(cell: ExcelJS.Cell): CellRead {
  let v: ExcelJS.CellValue = cell.value
  if (v !== null && typeof v === "object" && !(v instanceof Date)) {
    if ("formula" in v || "sharedFormula" in v) {
      // 公式必须带 Excel 算好的缓存值；脚本生成或第三方写入的公式没有缓存，读出来是 undefined
      const result = (v as { result?: unknown }).result
      if (result === undefined || result === null) {
        return { ok: false, reason: "公式没有缓存值（请用 Excel / WPS 打开并保存一次后再导表，不会把公式文本写进 JSON）" }
      }
      if (typeof result === "object" && result && "error" in result) {
        return { ok: false, reason: `公式计算结果是错误 ${(result as { error: string }).error}` }
      }
      v = result as ExcelJS.CellValue
    } else if ("error" in v) return { ok: false, reason: `单元格是错误值 ${v.error}` }
    else if ("richText" in v) v = v.richText.map((part) => part.text).join("")
    else if ("text" in v) v = String((v as { text: unknown }).text)
  }
  if (v === null || v === undefined) return { ok: true, value: null }
  if (typeof v === "number") return Number.isFinite(v) ? { ok: true, value: v } : { ok: false, reason: "不是有限数字" }
  if (typeof v === "string") return { ok: true, value: v.trim() === "" ? null : v.trim() }
  if (typeof v === "boolean") return { ok: false, reason: "是布尔值，应为数字或文本" }
  if (v instanceof Date) return { ok: false, reason: "是日期，应为数字或文本" }
  return { ok: false, reason: "无法识别的单元格内容" }
}

function textOf(cell: ExcelJS.Cell): string {
  const read = readCell(cell)
  return read.ok && read.value !== null ? String(read.value) : ""
}

export interface Spec {
  type: "int" | "num" | "enum"
  min?: number
  max?: number
  gt?: number
  opt: boolean
  options?: string[]
}

/** "int min=1 max=100 opt" / "num gt=0" / "enum=C,UC,R" */
export function parseSpec(text: string): Spec {
  const [head, ...rest] = text.trim().split(/\s+/)
  const spec: Spec = { type: "num", opt: false }
  if (head === "int" || head === "num") spec.type = head
  else if (head?.startsWith("enum=")) {
    spec.type = "enum"
    spec.options = head.slice(5).split(",")
  } else throw new Error(`看不懂的校验写法「${text}」`)
  for (const token of rest) {
    if (token === "opt") spec.opt = true
    else {
      const m = /^(min|max|gt)=(-?\d+(?:\.\d+)?)$/.exec(token)
      if (!m) throw new Error(`看不懂的校验写法「${text}」里的 ${token}`)
      spec[m[1] as "min" | "max" | "gt"] = Number(m[2])
    }
  }
  return spec
}

/** 去掉公式带来的浮点尾巴（0.30000000000000004 → 0.3），整数和普通小数不受影响 */
export const tidy = (n: number): number => Number(n.toPrecision(12))

export function checkValue(read: CellRead, spec: Spec): { value: number | string | null; error?: string } {
  if (!read.ok) return { value: null, error: read.reason }
  if (read.value === null) return spec.opt ? { value: null } : { value: null, error: "不能留空" }
  if (spec.type === "enum") {
    const text = String(read.value)
    return spec.options!.includes(text) ? { value: text } : { value: null, error: `必须是 ${spec.options!.join(" / ")} 之一，现在是「${text}」` }
  }
  if (typeof read.value !== "number") return { value: null, error: `应为数字，现在是文本「${read.value}」` }
  const n = tidy(read.value)
  if (spec.type === "int" && !Number.isInteger(n)) return { value: null, error: `应为整数，现在是 ${n}` }
  if (spec.min !== undefined && n < spec.min) return { value: null, error: `不能小于 ${spec.min}，现在是 ${n}` }
  if (spec.max !== undefined && n > spec.max) return { value: null, error: `不能大于 ${spec.max}，现在是 ${n}` }
  if (spec.gt !== undefined && n <= spec.gt) return { value: null, error: `必须大于 ${spec.gt}，现在是 ${n}` }
  return { value: n }
}

export interface CfgEntry {
  sheet: string
  address: string
  /** 给人看的定位：行键 + 列名 */
  label: string
  target: string
  spec: Spec | null
  read: CellRead
}

function colLetter(col: number): string {
  let out = ""
  for (let n = col; n > 0; n = Math.floor((n - 1) / 26)) out = String.fromCharCode(65 + ((n - 1) % 26)) + out
  return out
}

export function readCfgEntries(wb: ExcelJS.Workbook): { entries: CfgEntry[]; errors: string[] } {
  const entries: CfgEntry[] = []
  const errors: string[] = []
  const specOf = (sheet: string, address: string, text: string): Spec | null => {
    if (!text) return null
    try {
      return parseSpec(text)
    } catch (error) {
      errors.push(`${sheet}!${address}：${(error as Error).message}`)
      return null
    }
  }

  for (const ws of wb.worksheets) {
    if (!ws.name.startsWith(CFG_PREFIX)) continue
    if (textOf(ws.getCell("A2")) === GRID_MARK) {
      for (let r = 4; r <= ws.rowCount; r += 1) {
        if (!textOf(ws.getCell(r, 1))) continue
        const tokens = new Map<string, string>()
        for (let c = 1; c <= ws.columnCount; c += 1) tokens.set(colLetter(c), textOf(ws.getCell(r, c)))
        for (let c = 2; c <= ws.columnCount; c += 1) {
          const rawTarget = textOf(ws.getCell(2, c))
          const specText = textOf(ws.getCell(3, c))
          if (!rawTarget && !specText) continue
          const cell = ws.getCell(r, c)
          entries.push({
            sheet: ws.name,
            address: cell.address,
            label: `${tokens.get("A")} · ${textOf(ws.getCell(1, c))}`,
            target: rawTarget.replace(/\{([A-Z]+)\}/g, (_, col: string) => tokens.get(col) ?? ""),
            spec: specOf(ws.name, ws.getCell(3, c).address, specText),
            read: readCell(cell),
          })
        }
      }
    } else {
      for (let r = 2; r <= ws.rowCount; r += 1) {
        const key = textOf(ws.getCell(r, 1))
        if (!key) continue
        const cell = ws.getCell(r, 3)
        entries.push({
          sheet: ws.name,
          address: cell.address,
          label: key,
          target: textOf(ws.getCell(r, 4)),
          spec: specOf(ws.name, ws.getCell(r, 5).address, textOf(ws.getCell(r, 5))),
          read: readCell(cell),
        })
      }
    }
  }
  return { entries, errors }
}
