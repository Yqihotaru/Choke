import fs from "node:fs"
import path from "node:path"

/** 先按本文件位置找仓库根的 .env，找不到再从当前目录往上最多找 4 �?*/
function findEnv(): string | null {
  const root = path.resolve(import.meta.dirname, "../../../.env")
  if (fs.existsSync(root)) return root
  let dir = process.cwd()
  for (let i = 0; i < 4; i += 1) {
    const file = path.join(dir, ".env")
    if (fs.existsSync(file)) return file
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return null
}

/** �?.env 读进 process.env；已经设置过的变量不覆盖。可重复调用�?*/
export function loadDotEnv() {
  const file = findEnv()
  if (!file) return
  for (const line of fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (!match) continue
    const key = match[1]!
    if (key in process.env) continue
    process.env[key] = match[2]!.replace(/^["']|["']$/g, "")
  }
}

loadDotEnv()
