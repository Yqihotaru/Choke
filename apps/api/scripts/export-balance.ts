// pnpm export:balance —— 读 Design/choke_balance.xlsx 的 cfg_* 页，校验后写回 content/，并打印修改前后的差异
//   --dry-run   只校验、只打印差异，不写文件
//   --file P    指定 xlsx 路径（默认 Design/choke_balance.xlsx）
// 校验不过（有错误）一律不写任何文件；只有警告（如表和代码里的常量不一致）不拦截。
import fs from "node:fs"
import path from "node:path"

import ExcelJS from "exceljs"

import { planExport, summarize, writePlan } from "./lib/balance/export"

const ROOT = path.resolve(import.meta.dirname, "../../..")
const CONTENT_DIR = path.join(ROOT, "content")

const args = process.argv.slice(2)
const dryRun = args.includes("--dry-run")
const fileIdx = args.indexOf("--file")
const xlsxPath = fileIdx >= 0 && args[fileIdx + 1] ? path.resolve(args[fileIdx + 1]!) : path.join(ROOT, "Design", "choke_balance.xlsx")

if (!fs.existsSync(xlsxPath)) {
  console.error(`找不到 ${xlsxPath}，先跑 pnpm balance:build 生成。`)
  process.exit(1)
}

const wb = new ExcelJS.Workbook()
await wb.xlsx.readFile(xlsxPath)

const plan = planExport(wb, CONTENT_DIR)

if (plan.warnings.length > 0) {
  console.warn(`警告 ${plan.warnings.length} 条：`)
  for (const w of plan.warnings) console.warn(`  ! ${w}`)
}

if (plan.errors.length > 0) {
  console.error(`导表失败，${plan.errors.length} 个问题，content/ 没有被修改：`)
  for (const e of plan.errors.slice(0, 40)) console.error(`  ✗ ${e}`)
  if (plan.errors.length > 40) console.error(`  … 还有 ${plan.errors.length - 40} 条`)
  process.exit(1)
}

console.log(`校验通过：检查了 ${plan.checked} 个配置格。`)
for (const line of summarize(plan)) console.log(line)

if (plan.files.length === 0) process.exit(0)
if (dryRun) {
  console.log("--dry-run：没有写文件。")
  process.exit(0)
}

writePlan(plan)
console.log(`已写回 ${plan.files.map((f) => `content/${f.file}`).join("、")}。接着跑 pnpm content:check。`)
