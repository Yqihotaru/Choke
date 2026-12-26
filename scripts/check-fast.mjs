// 日常快速验证：只检查 git 改动涉及的部分，改完代码跑这个。
//
//   pnpm check:fast                 工作区相对 HEAD 的改动（已暂存、未暂存、新文件）
//   pnpm check:fast --base master   再加上当前分支相对 master 的全部提交
//   pnpm check:fast --list          只列出要跑什么，不执行
//   pnpm check:fast --no-test       只做类型检查和 lint
//   pnpm check:fast --no-db         不跑数据库测试
//
// 做什么：
//   1. 类型检查：按改动位置只跑受影响的子项目（前端 / api），走 tsc 增量缓存
//   2. lint：只查改动的 .ts/.tsx，带 eslint 缓存
//   3. 测试：从改动文件沿 import 往回找，只跑会用到它们的测试；内容校验和技能总表检查很快，一律跑
//
// 提交前、合并 PR 前用 pnpm check:full（全量，含构建）。
import { spawn, spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const API = path.join(ROOT, "apps/api")
const argv = process.argv.slice(2)
const flag = (name) => argv.includes(name)
const baseRef = flag("--base") ? argv[argv.indexOf("--base") + 1] : null

// 波及的数据库测试超过这个数，说明动了公共底层（如 schema、tx），自动跳过并提示改跑 pnpm test:db
const DB_LIMIT = 12
const CHEAP_CHECKS = ["content-check", "skill-docs"]

// ---------- 1. 改动文件 ----------

const git = (...args) =>
  spawnSync("git", ["-c", "core.quotepath=false", ...args], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26 }).stdout ?? ""
const split0 = (text) => text.split("\0").filter(Boolean)

function changedFiles() {
  const set = new Set()
  if (baseRef) for (const f of split0(git("diff", "--name-only", "-z", "--diff-filter=ACMRD", `${baseRef}...HEAD`))) set.add(f)
  for (const f of split0(git("diff", "--name-only", "-z", "--diff-filter=ACMRD", "HEAD"))) set.add(f)
  for (const f of split0(git("ls-files", "--others", "--exclude-standard", "-z"))) set.add(f)
  return [...set].sort()
}

const files = changedFiles()
const abs = (f) => path.resolve(ROOT, f)
const existing = files.filter((f) => fs.existsSync(abs(f)))
const has = (re) => files.some((f) => re.test(f))

if (files.length === 0) {
  console.log("没有改动，不用验证。")
  process.exit(0)
}

// ---------- 2. 需要跑哪些检查 ----------

const rootConfig = /^(tsconfig[^/]*\.json|vite\.config\.ts|package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml)$/
const needWeb = has(/^(src|packages\/shared|content)\//) || has(rootConfig)
const needApi = has(/^(apps\/api|packages\/shared|content)\//) || has(rootConfig)

const LINT_IGNORED = /^(dist|release|apps\/api\/\.data)\//
const lintFiles = existing.filter((f) => /\.(ts|tsx)$/.test(f) && !LINT_IGNORED.test(f))
const lintAll = has(/^(eslint\.config\.js|pnpm-lock\.yaml)$/) || lintFiles.length > 150

// ---------- 3. 受影响的测试：沿 import 反查 ----------

const sharedExports = JSON.parse(fs.readFileSync(path.join(ROOT, "packages/shared/package.json"), "utf8")).exports
const CODE_EXT = new Set([".ts", ".tsx", ".mts", ".js", ".mjs"])
const TRY_EXT = ["", ".ts", ".tsx", ".mts", ".js", ".mjs", ".json"]
const isFile = (p) => {
  try {
    return fs.statSync(p).isFile()
  } catch {
    return false
  }
}

function tryFile(base) {
  for (const ext of TRY_EXT) if (isFile(base + ext)) return base + ext
  for (const ext of TRY_EXT.slice(1)) if (isFile(path.join(base, "index" + ext))) return path.join(base, "index" + ext)
  return null
}

function resolveSpec(spec, from) {
  if (spec.startsWith(".")) return tryFile(path.resolve(path.dirname(from), spec))
  if (spec.startsWith("@/")) return tryFile(path.join(ROOT, "src", spec.slice(2)))
  if (spec.startsWith("@choke/shared/")) {
    const target = sharedExports["./" + spec.slice("@choke/shared/".length)]
    return target ? path.join(ROOT, "packages/shared", target) : null
  }
  return null
}

const SPEC = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["']([^"']+)["']/g
const edgeCache = new Map()
function importsOf(file) {
  if (edgeCache.has(file)) return edgeCache.get(file)
  const out = []
  if (CODE_EXT.has(path.extname(file))) {
    const source = fs.readFileSync(file, "utf8")
    for (const m of source.matchAll(SPEC)) {
      const resolved = resolveSpec(m[1], file)
      if (resolved) out.push(resolved)
    }
  }
  edgeCache.set(file, out)
  return out
}

function closureOf(entry) {
  const seen = new Set([entry])
  const stack = [entry]
  while (stack.length > 0) for (const dep of importsOf(stack.pop())) if (!seen.has(dep)) (seen.add(dep), stack.push(dep))
  return seen
}

const changedAbs = new Set(files.map(abs))
const SCRIPTS = path.join(API, "scripts")
const tests = fs
  .readdirSync(SCRIPTS)
  .filter((f) => /^test-.+\.ts$/.test(f) && f !== "test-db.ts")
  .map((file) => {
    const name = file.slice("test-".length, -".ts".length)
    const source = fs.readFileSync(path.join(SCRIPTS, file), "utf8")
    const kind = name === "battle" ? "battle" : source.includes("setupTestDb(") ? "db" : "unit"
    return { name, kind, file: path.join(SCRIPTS, file) }
  })
const rootScripts = path.join(ROOT, "scripts")
for (const file of fs.readdirSync(rootScripts).filter((f) => /^test-.+\.mjs$/.test(f))) {
  const name = file.slice("test-".length, -".mjs".length)
  tests.push({ name, kind: "unit", file: path.join(rootScripts, file) })
}

const picked = new Map(tests.filter((t) => [...closureOf(t.file)].some((f) => changedAbs.has(f))).map((t) => [t.name, t]))
// 动态读取的内容目录，import 反查看不到，按 AGENTS.md 的联动规则补上
if (has(/^content\//)) for (const t of tests) if (t.name === "content-errors") picked.set(t.name, t)
if (has(/^content\/(encounters|enemies)\//)) for (const t of tests) if (t.name === "battle") picked.set(t.name, t)

let skippedDb = null
const dbPicked = [...picked.values()].filter((t) => t.kind === "db")
if (flag("--no-db") || dbPicked.length > DB_LIMIT) {
  for (const t of dbPicked) picked.delete(t.name)
  skippedDb = flag("--no-db") ? `按 --no-db 跳过 ${dbPicked.length} 个数据库测试` : `改动波及 ${dbPicked.length} 个数据库测试（超过 ${DB_LIMIT}），已跳过，需要时跑 pnpm test:db`
}
const testNames = flag("--no-test") ? [] : [...CHEAP_CHECKS, ...[...picked.keys()].sort()]

// ---------- 4. 计划 ----------

const tsLines = [needWeb && "前端", needApi && "api"].filter(Boolean)
console.log(`改动 ${files.length} 个文件${baseRef ? `（含相对 ${baseRef} 的提交）` : ""}`)
console.log(`  类型检查：${tsLines.length > 0 ? tsLines.join(" + ") : "跳过（没动代码）"}`)
console.log(`  lint：${lintAll ? "全仓（动了 eslint 配置、锁文件或文件过多）" : lintFiles.length > 0 ? `${lintFiles.length} 个文件` : "跳过"}`)
console.log(`  测试：${testNames.length > 0 ? testNames.join("、") : "跳过"}`)
if (skippedDb) console.log(`  注意：${skippedDb}`)
if (flag("--list")) process.exit(0)

// ---------- 5. 执行 ----------

const bin = (pkg, rel) => {
  for (const dir of [API, ROOT]) {
    const p = path.join(dir, "node_modules", pkg, rel)
    if (fs.existsSync(p)) return p
  }
  throw new Error(`找不到 ${pkg}，先跑 pnpm install`)
}

function run(cmd, args, cwd) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, env: process.env })
    let output = ""
    child.stdout.on("data", (c) => (output += c))
    child.stderr.on("data", (c) => (output += c))
    child.on("close", (code) => resolve({ code: code ?? 1, output }))
  })
}

const tsc = bin("typescript", "bin/tsc")
const node = process.execPath
const steps = []
if (needWeb) {
  steps.push({
    name: "typecheck:web",
    go: async () => {
      const app = await run(node, [tsc, "-p", "tsconfig.app.json"], ROOT)
      if (app.code !== 0) return app
      const cfg = await run(node, [tsc, "-p", "tsconfig.node.json"], ROOT)
      return { code: cfg.code, output: app.output + cfg.output }
    },
  })
}
if (needApi) steps.push({ name: "typecheck:api", go: () => run(node, [tsc, "-p", "tsconfig.json"], API) })
if (lintAll || lintFiles.length > 0) {
  const target = lintAll ? ["."] : lintFiles
  steps.push({ name: "lint", go: () => run(node, [bin("eslint", "bin/eslint.js"), "--cache", "--no-warn-ignored", ...target], ROOT) })
}
if (testNames.length > 0) {
  steps.push({
    name: `test（${testNames.length} 项）`,
    go: () => run(node, ["--import", "tsx", "scripts/run-tests.ts", "--only", testNames.join(",")], API),
  })
}

const begun = Date.now()
const results = await Promise.all(
  steps.map(async (step) => {
    const started = Date.now()
    const result = await step.go()
    const seconds = (Date.now() - started) / 1000
    console.log(`${result.code === 0 ? "✔" : "✘"} ${step.name.padEnd(16)} ${seconds.toFixed(1).padStart(5)}s`)
    return { ...step, ...result, seconds }
  }),
)

const failed = results.filter((r) => r.code !== 0)
for (const r of failed) {
  const lines = r.output.trimEnd().split(/\r?\n/)
  console.log(`\n──── ${r.name} 失败，输出末尾 ${Math.min(60, lines.length)} 行 ────`)
  console.log(lines.slice(-60).join("\n"))
}
const wall = ((Date.now() - begun) / 1000).toFixed(1)
console.log(`\n${failed.length === 0 ? "快速验证通过" : `失败 ${failed.length} 项：${failed.map((r) => r.name).join("、")}`}，用时 ${wall}s。提交前用 pnpm check:full。`)
process.exit(failed.length === 0 ? 0 : 1)
