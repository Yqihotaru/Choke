// pnpm balance:build —— 从 content/ 和代码里的经济常量生成 Design/choke_balance.xlsx
// 默认不覆盖已有的表（里面可能有还没导出的修改）；要重新生成加 --force
import fs from "node:fs"
import path from "node:path"

import { buildBalanceWorkbook } from "./lib/balance/build"

const ROOT = path.resolve(import.meta.dirname, "../../..")
const CONTENT_DIR = path.join(ROOT, "content")
const BALANCE_XLSX = path.join(ROOT, "Design", "choke_balance.xlsx")

const force = process.argv.includes("--force")

if (fs.existsSync(BALANCE_XLSX) && !force) {
  console.error(`${path.relative(ROOT, BALANCE_XLSX)} 已存在，没有覆盖。确认要从 content/ 重新生成请加 --force（表里没导出的修改会丢）。`)
  process.exit(1)
}

const wb = buildBalanceWorkbook(CONTENT_DIR)
fs.mkdirSync(path.dirname(BALANCE_XLSX), { recursive: true })
await wb.xlsx.writeFile(BALANCE_XLSX)

console.log(`已生成 ${path.relative(ROOT, BALANCE_XLSX)}：${wb.worksheets.map((ws) => ws.name).join("、")}`)
console.log("验算页的公式要用 Excel / WPS 打开一次才会显示结果；配置页是常量，可以直接导表。")
