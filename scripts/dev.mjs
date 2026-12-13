// 开发环境三合一：在一个窗口里启动 PostgreSQL、API、Vite，日志加前缀区分；
// Ctrl+C 或直接关窗口时，一次性正常停掉全部（包括数据库），然后窗口自己关闭。
//
//   node scripts/dev.mjs [--no-browser] [--no-watchdog]
//
// 启动后有看门狗：服务退出或持续探不通会自动重启（--no-watchdog 关掉）。
//
// 入口是根目录的 start-choke.bat。数据库仍然跑在独立的隐藏进程里（见 postgres.ps1），
// 所以即使这个进程被强杀，数据库也不会跟着一起非正常退出。
import { spawn, spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import net from "node:net"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { LOGO_ROWS, LOGO_WIDTH } from "./dev-logo.mjs"
import { createHinter } from "./dev-hints.mjs"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
process.chdir(root)
process.title = "Choke! Dev"
const noBrowser = process.argv.includes("--no-browser")
const noWatchdog = process.argv.includes("--no-watchdog")

// ---------- 输出样式（品牌色见 Design/brand/README.md）----------

const out = process.stdout
out.on("error", () => {}) // 窗口被关掉后再写会 EPIPE，忽略
const depth = process.env.NO_COLOR ? 1 : out.isTTY && out.getColorDepth ? out.getColorDepth() : 1
const CYAN = [60, 186, 219]
const PINK = [217, 72, 138]

const paint = (code, text) => (depth > 1 ? `\x1b[${code}m${text}\x1b[0m` : text)
const brand = (rgb, fallback, text) => paint(depth >= 24 ? `38;2;${rgb.join(";")}` : fallback, text)
const c = {
  cyan: (text) => brand(CYAN, "36", text),
  pink: (text) => brand(PINK, "35", text),
  green: (text) => paint("32", text),
  yellow: (text) => paint("33", text),
  red: (text) => paint("31", text),
  bold: (text) => paint("1", text),
  dim: (text) => paint("2", text),
  // 反白横幅：品牌粉底白字
  banner: (text) => paint(depth >= 24 ? `1;97;48;2;${PINK.join(";")}` : "1;97;45", text),
}

/** 青 -> 粉渐变的等号分隔线；不支持真彩色就退回暗色 */
function rule(width) {
  if (depth < 24) return c.dim("=".repeat(width))
  let line = ""
  for (let i = 0; i < width; i += 1) {
    const t = width > 1 ? i / (width - 1) : 0
    const [r, g, b] = CYAN.map((from, k) => Math.round(from + (PINK[k] - from) * t))
    line += `\x1b[38;2;${r};${g};${b}m=`
  }
  return `${line}\x1b[0m`
}

const termWidth = () => out.columns || 120
const ruleWidth = () => Math.min(LOGO_WIDTH + 4, Math.max(40, termWidth() - 1))

const TAG_COLORS = { DEV: c.dim, API: c.cyan, WEB: c.pink, DB: c.yellow }
const prefix = (name) => `  ${TAG_COLORS[name](name.padEnd(3))} ${c.dim("│")}`

// 转圈提示占用最后一行：别的日志要先擦掉它，输出完再画回去
let spin = null
let spinFrame = 0
const SPIN_FRAMES = ["|", "/", "-", "\\"]
const eraseLine = () => out.isTTY && out.write("\r\x1b[2K")

function drawSpin() {
  if (!spin || !out.isTTY) return
  eraseLine()
  out.write(`${prefix(spin.name)} ${c.dim(SPIN_FRAMES[spinFrame % 4])} ${c.dim(spin.text())}`)
}

function emit(line) {
  if (spin) eraseLine()
  out.write(`${line}\n`)
  drawSpin()
}

setInterval(() => {
  spinFrame += 1
  drawSpin()
}, 120).unref()

const setSpin = (name, text) => {
  if (spin) eraseLine()
  spin = text ? { name, text } : null
  drawSpin()
}

const log = (name, text) => emit(`${prefix(name)} ${text}`)
const ok = (name, text) => log(name, `${c.green("●")} ${text}`)
const warn = (name, text) => log(name, `${c.yellow("▲")} ${text}`)
const fail = (name, text) => log(name, `${c.red("■")} ${text}`)
const info = (name, text) => log(name, `${c.dim("·")} ${c.dim(text)}`)

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const since = (t0) => ((Date.now() - t0) / 1000).toFixed(1)

function printHeader() {
  const width = ruleWidth()
  emit("")
  emit(rule(width))
  if (depth >= 24 && termWidth() >= LOGO_WIDTH + 2) {
    emit("")
    for (const row of LOGO_ROWS) emit(`  ${row}`)
    emit("")
  } else {
    emit(`  ${c.bold("Choke!")}`)
  }
  emit(c.dim("  osu! 战队养成 × 轻 JRPG 远征 · 开发环境（API + Web + 数据库）"))
  emit(rule(width))
  emit("")
}

// ---------- .env 与端口 ----------

function readEnv() {
  if (!existsSync(".env")) return null
  const env = {}
  for (const raw of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const match = raw.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/)
    if (match) env[match[1]] = match[2].trim().replace(/^["']|["']$/g, "")
  }
  return env
}

function portOf(value, fallback) {
  try {
    const port = Number(new URL(value).port)
    return port > 0 && port !== 80 && port !== 443 ? port : fallback
  } catch {
    return fallback
  }
}

function canConnect(host, port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port })
    const done = (result) => {
      socket.destroy()
      resolve(result)
    }
    socket.setTimeout(300, () => done(false))
    socket.once("connect", () => done(true))
    socket.once("error", () => done(false))
  })
}

// Vite 的 localhost 只监听 ::1，API 只监听 0.0.0.0，两个地址族都要试
async function portBusy(port) {
  return (await canConnect("127.0.0.1", port)) || (await canConnect("::1", port))
}

async function httpUp(url, accept) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1500) })
    await response.body?.cancel()
    return accept(response.status)
  } catch {
    return false
  }
}

// ---------- 进程 ----------

let shuttingDown = false
const services = {}
let pgStarting = null

/** 给 stdout / stderr 按行加前缀；子进程里的清屏序列会把整个共用窗口擦掉，一并去掉 */
const CLEAR_SEQUENCES = /\x1bc|\x1b\[[23]J|\x1b\[H|\x1b\[\?25[lh]/g

const hinters = {}
const hinterFor = (name) =>
  (hinters[name] ??= createHinter(name, (text) => log(name, `${c.yellow("*")}${c.yellow(text)}`)))

function pipeLines(stream, name) {
  let buffer = ""
  const hinter = hinterFor(name)
  const forward = (line) => {
    const clean = line.replace(CLEAR_SEQUENCES, "")
    if (!clean.trim()) return
    hinter.before(clean)
    log(name, clean)
    hinter.after(clean)
  }
  stream.setEncoding("utf8")
  stream.on("data", (chunk) => {
    const parts = (buffer + chunk).split(/\r\n|\n|\r/)
    buffer = parts.pop() ?? ""
    parts.forEach(forward)
  })
  stream.on("end", () => buffer && forward(buffer))
}

function killTree(pid) {
  spawnSync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true })
}

function startService(name, command, env) {
  const child = spawn(command, { shell: true, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env })
  const service = { name, command, env, child, exited: false, intentional: false }
  services[name] = service
  pipeLines(child.stdout, name)
  pipeLines(child.stderr, name)
  child.on("exit", (code) => {
    service.exited = true
    if (!shuttingDown && !service.intentional) fail(name, c.red(`进程已退出（code ${code}）`))
  })
  return service
}

/** 杀掉占着某个端口的进程树。外层 shell 先死、tsx / vite 孙进程还活着占端口时，只杀根进程清不干净 */
function killPortOwners(port) {
  const pids = new Set()
  for (const proto of ["TCP", "TCPv6"]) {
    const result = spawnSync("netstat.exe", ["-ano", "-p", proto], { windowsHide: true, encoding: "utf8" })
    for (const line of String(result.stdout ?? "").split(/\r?\n/)) {
      const cols = line.trim().split(/\s+/)
      // 协议 本地地址 远端地址 状态 PID；监听中的远端地址以 :0 结尾，不依赖系统语言的状态文字
      if (cols.length >= 5 && cols[1].endsWith(`:${port}`) && cols[2].endsWith(":0")) pids.add(cols[cols.length - 1])
    }
  }
  for (const pid of pids) if (Number(pid) > 0) killTree(pid)
}

function decodeOutput(buffer) {
  try {
    return new TextDecoder("gbk").decode(buffer)
  } catch {
    return buffer.toString()
  }
}

/** 通过 postgres.ps1 启停数据库。脚本内部会把 pg_ctl 放进独立的隐藏进程，所以这边窗口被强关也不影响 */
function runPostgres(action, dbPort) {
  const script = path.join(root, "scripts", "postgres.ps1")
  const args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, action, "-Port", String(dbPort), "-Quiet"]
  const child = spawn("powershell.exe", args, { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] })
  const chunks = []
  child.stderr.on("data", (chunk) => chunks.push(chunk))
  const done = new Promise((resolve) => {
    child.once("error", (error) => resolve({ code: -1, text: String(error) }))
    child.once("exit", (code) => resolve({ code, text: decodeOutput(Buffer.concat(chunks)).trim() }))
  })
  return { child, done }
}

// ---------- 关闭 ----------

let dbPortForShutdown = null

async function shutdown(reason) {
  if (shuttingDown) {
    // 关闭过程中再按一次 Ctrl+C：不等了，直接走
    if (reason === "ctrl-c") process.exit(1)
    return
  }
  shuttingDown = true
  setSpin(null)
  const closing = reason === "closed"
  const width = ruleWidth()

  emit("")
  emit(rule(width))
  emit(`  ${c.banner(" ■ 正在关闭 Choke! ")}  ${c.dim(closing ? "窗口被关闭，正在收尾" : "Ctrl+C")}`)
  emit(rule(width))

  pgStarting?.child.kill()

  for (const service of Object.values(services)) {
    if (service.exited) continue
    info(service.name, "正在停止...")
    killTree(service.child.pid)
    ok(service.name, "已停止")
  }

  if (dbPortForShutdown !== null) {
    const t0 = Date.now()
    info("DB", "正在正常关闭 PostgreSQL（避免下次启动做崩溃恢复）...")
    setSpin("DB", () => `等待数据库写完并退出... ${since(t0)}s`)
    const stop = runPostgres("stop", dbPortForShutdown)
    const result = await stop.done
    setSpin(null)
    if (result.code === 0) ok("DB", `PostgreSQL 已正常关闭（${since(t0)}s）`)
    else warn("DB", `PostgreSQL 关闭时返回 ${result.code}，详见 E:\\pgdata\\server.log`)
  }

  emit("")
  emit(`  ${c.pink("●")} ${c.bold("已全部关闭")}  ${c.dim("窗口即将自动关闭")}`)
  emit("")
  if (!closing) await sleep(1200)
  process.exit(0)
}

for (const signal of ["SIGINT", "SIGTERM", "SIGBREAK"]) process.on(signal, () => void shutdown("ctrl-c"))
process.on("SIGHUP", () => void shutdown("closed"))

// 原始模式下 Ctrl+C 不会广播给外层的 cmd，不然 cmd 会追问「终止批处理操作吗 (Y/N)？」
if (process.stdin.isTTY) {
  process.stdin.setRawMode(true)
  process.stdin.on("data", (data) => {
    if (data.includes(0x03)) void shutdown("ctrl-c")
  })
} else {
  // 被脚本驱动（没有终端）时，stdin 收到一行 q 也退出
  process.stdin.on("data", (data) => {
    if (/^\s*q\s*$/m.test(String(data))) void shutdown("ctrl-c")
  })
}
process.stdin.resume()

// ---------- 自愈（看门狗）----------
//
// 启动完成后每隔几秒探一次三个服务：进程退出了，或者连续多次探不通，就自动重启它。
// 重启有退避（3s → 10s → 30s → 60s），10 分钟内最多 5 次；再不行就放弃并提示，免得代码写坏时无限重启刷屏。

const WATCH_INTERVAL_MS = 5000
const SERVICE_COMMANDS = { API: "pnpm dev:api", WEB: "pnpm exec vite --host localhost" }
const RESTART_WINDOW_MS = 10 * 60 * 1000
const RESTART_MAX = 5
const RESTART_BACKOFF_SEC = [3, 10, 30, 60, 60]
const PG_ISREADY = "E:\\pgsql\\bin\\pg_isready.exe"

/** 用 pg_isready 探数据库：端口在监听但还在恢复、或者进程卡死时，只测端口会误判为正常 */
function dbReady(port) {
  if (!existsSync(PG_ISREADY)) return canConnect("127.0.0.1", port)
  return new Promise((resolve) => {
    const args = ["-h", "127.0.0.1", "-p", String(port), "-U", "postgres", "-q", "-t", "3"]
    const child = spawn(PG_ISREADY, args, { windowsHide: true, stdio: "ignore" })
    child.once("error", () => resolve(false))
    child.once("exit", (code) => resolve(code === 0))
  })
}

function startWatchdog({ dbPort, apiPort, webPort, childEnv }) {
  const probes = {
    API: () => httpUp(`http://127.0.0.1:${apiPort}/health`, (status) => status === 200),
    WEB: async () =>
      (await httpUp(`http://[::1]:${webPort}/`, (status) => status < 500)) ||
      (await httpUp(`http://127.0.0.1:${webPort}/`, (status) => status < 500)),
    DB: () => dbReady(dbPort),
  }

  const restartService = (name, command, port) => async () => {
    const old = services[name]
    old.intentional = true
    if (!old.exited) killTree(old.child.pid)
    killPortOwners(port)
    startService(name, command, childEnv)
  }

  const restartDb = async () => {
    await runPostgres("stop", dbPort).done
    const start = runPostgres("start", dbPort)
    pgStarting = start
    const result = await start.done
    if (pgStarting === start) pgStarting = null
    if (result.code !== 0) {
      fail("DB", `PostgreSQL 重启失败（退出码 ${result.code}），详见 E:\\pgdata\\server.log`)
      if (result.text) result.text.split(/\r?\n/).forEach((line) => line.trim() && info("DB", line.trim()))
    }
  }

  // failLimit：连续探不通几次（每次 WATCH_INTERVAL_MS）才算挂了。API 的 tsx watch 改文件时会短暂重启，要留余量
  const guards = {
    DB: { failLimit: 4, graceMs: 60_000, restart: restartDb },
    API: { failLimit: 6, graceMs: 45_000, restart: restartService("API", SERVICE_COMMANDS.API, apiPort) },
    WEB: { failLimit: 6, graceMs: 45_000, restart: restartService("WEB", SERVICE_COMMANDS.WEB, webPort) },
  }
  const state = Object.fromEntries(
    Object.keys(guards).map((name) => [name, { fails: 0, restarts: [], graceUntil: 0, busy: false, gaveUp: false, recovering: false }]),
  )

  async function recover(name, reason) {
    const s = state[name]
    const now = Date.now()
    s.restarts = s.restarts.filter((t) => now - t < RESTART_WINDOW_MS)
    if (s.restarts.length >= RESTART_MAX) {
      if (!s.gaveUp) {
        s.gaveUp = true
        fail(name, `${RESTART_WINDOW_MS / 60000} 分钟内已自动重启 ${RESTART_MAX} 次仍然不行，不再自动重试。看上面的报错，修好后它自己恢复会提示；还不行就 Ctrl+C 重新启动。`)
      }
      return
    }
    const wait = RESTART_BACKOFF_SEC[Math.min(s.restarts.length, RESTART_BACKOFF_SEC.length - 1)] * 1000
    if (s.restarts.length && now < s.restarts[s.restarts.length - 1] + wait) return

    s.restarts.push(now)
    s.busy = true
    s.recovering = true
    warn(name, `${reason}，自动重启（${RESTART_WINDOW_MS / 60000} 分钟内第 ${s.restarts.length}/${RESTART_MAX} 次）...`)
    try {
      await guards[name].restart()
    } catch (error) {
      fail(name, `自动重启出错：${error?.message ?? error}`)
    } finally {
      s.busy = false
      s.fails = 0
      s.graceUntil = Date.now() + guards[name].graceMs
    }
  }

  let ticking = false
  async function tick() {
    if (shuttingDown || ticking) return
    ticking = true
    try {
      const names = Object.keys(guards).filter((name) => !state[name].busy)
      const healthy = await Promise.all(
        names.map(async (name) => (name !== "DB" && services[name]?.exited ? false : await probes[name]())),
      )
      for (const [i, name] of names.entries()) {
        if (shuttingDown) return
        const s = state[name]
        if (healthy[i]) {
          if (s.recovering || s.gaveUp) ok(name, "已恢复正常")
          Object.assign(s, { fails: 0, gaveUp: false, recovering: false })
          continue
        }
        const exited = name !== "DB" && Boolean(services[name]?.exited)
        // 刚重启完的宽限期里启动慢是正常的，除非进程已经退出了
        if (Date.now() < s.graceUntil && !exited) continue
        s.fails += 1
        if (exited) void recover(name, "进程已退出")
        else if (s.fails >= guards[name].failLimit) {
          void recover(name, `连续 ${s.fails} 次（约 ${Math.round((s.fails * WATCH_INTERVAL_MS) / 1000)}s）没有响应`)
        }
      }
    } finally {
      ticking = false
    }
  }

  setInterval(() => void tick(), WATCH_INTERVAL_MS)
}

// ---------- 主流程 ----------

async function waitUntilUp(specs) {
  const t0 = Date.now()
  const pending = new Map(specs.map((spec) => [spec.name, spec]))
  const problems = []
  setSpin("DEV", () => `等待 ${[...pending.keys()].join(" + ")} 就绪... ${Math.floor((Date.now() - t0) / 1000)}s`)
  while (pending.size && !shuttingDown) {
    await Promise.all(
      [...pending.values()].map(async (spec) => {
        if (services[spec.name].exited) {
          pending.delete(spec.name)
          problems.push(`${spec.name} 进程已退出`)
        } else if ((Date.now() - t0) / 1000 > spec.timeoutSec) {
          pending.delete(spec.name)
          problems.push(`${spec.name} 在 ${spec.timeoutSec}s 内没有响应`)
        } else if (await spec.probe()) {
          pending.delete(spec.name)
        }
      }),
    )
    if (pending.size) await sleep(400)
  }
  setSpin(null)
  return problems
}

async function main() {
  printHeader()

  // 1. 环境
  const pnpm = spawnSync("pnpm --version", { shell: true, stdio: "ignore", windowsHide: true })
  if (pnpm.status !== 0) {
    fail("DEV", "没找到 pnpm。先安装 Node.js 和 pnpm，再重新运行。")
    process.exit(1)
  }
  ok("DEV", "pnpm")

  if (!existsSync("node_modules")) {
    info("DEV", "正在安装依赖（pnpm install）...")
    const install = spawn("pnpm install", { shell: true, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] })
    pipeLines(install.stdout, "DEV")
    pipeLines(install.stderr, "DEV")
    const code = await new Promise((resolve) => install.once("exit", resolve))
    if (code !== 0) {
      fail("DEV", "pnpm install 失败。")
      process.exit(1)
    }
  }
  ok("DEV", "依赖")

  const env = readEnv()
  if (!env) {
    warn("DEV", ".env 不存在：把 .env.example 复制成 .env，并填好 OSU_CLIENT_SECRET / SESSION_SECRET，否则 osu! 登录会失败。")
  } else if (!env.OSU_CLIENT_ID || !env.OSU_CLIENT_SECRET) {
    warn("DEV", ".env 里的 OSU_CLIENT_ID / OSU_CLIENT_SECRET 是空的：osu! 登录不可用（游客 / 邮箱登录不受影响）。")
  } else {
    ok("DEV", ".env")
  }

  const values = env ?? {}
  const dbPort = portOf(values.DATABASE_URL, 6769)
  const webPort = portOf(values.WEB_BASE_URL, 6767)
  let apiPort = portOf(values.API_BASE_URL, 6768)
  if (!values.API_BASE_URL && /^\d+$/.test(values.PORT ?? "")) apiPort = Number(values.PORT)
  const apiUrl = `http://localhost:${apiPort}`
  const webUrl = `http://localhost:${webPort}`

  // 2. 端口：被占用说明上一次启动的窗口还开着，在这里拦下来，别再起一份必然失败的
  for (const [label, port] of [["API", apiPort], ["WEB", webPort]]) {
    if (await portBusy(port)) {
      fail(label, `端口 ${port} 已被占用，可能是上一次启动的窗口还开着。`)
      info("DEV", "先运行 stop-choke.bat 全部停掉，再重新启动。")
      process.exit(1)
    }
  }

  // 3. 数据库
  info("DB", `启动 PostgreSQL（127.0.0.1:${dbPort}）...`)
  const dbStart = Date.now()
  pgStarting = runPostgres("start", dbPort)
  dbPortForShutdown = dbPort
  setSpin("DB", () => `等待 PostgreSQL 就绪（崩溃恢复可能要 30 多秒）... ${Math.floor((Date.now() - dbStart) / 1000)}s`)
  const started = await pgStarting.done
  setSpin(null)
  if (shuttingDown) return
  pgStarting = null
  if (started.code !== 0) {
    fail("DB", `PostgreSQL 启动失败（退出码 ${started.code}），详见 E:\\pgdata\\server.log`)
    if (started.text) started.text.split(/\r?\n/).forEach((line) => line.trim() && info("DB", line.trim()))
    process.exit(1)
  }
  const dbSeconds = (Date.now() - dbStart) / 1000
  ok("DB", `PostgreSQL 已就绪（${dbSeconds.toFixed(1)}s）`)

  // 4. API 和 Vite 互不依赖，同时拉起
  const childEnv = { ...process.env, LOG_FORMAT: "pretty", CHOKE_DEV_EMBEDDED: "1" }
  if (depth > 1) childEnv.FORCE_COLOR = "3"
  startService("API", SERVICE_COMMANDS.API, childEnv)
  startService("WEB", SERVICE_COMMANDS.WEB, childEnv)

  const problems = await waitUntilUp([
    {
      name: "API",
      timeoutSec: 90,
      probe: () => httpUp(`http://127.0.0.1:${apiPort}/health`, (status) => status === 200),
    },
    {
      name: "WEB",
      timeoutSec: 120,
      probe: async () =>
        (await httpUp(`http://[::1]:${webPort}/`, (status) => status < 500)) ||
        (await httpUp(`http://127.0.0.1:${webPort}/`, (status) => status < 500)),
    },
  ])
  if (shuttingDown) return
  for (const problem of problems) warn("DEV", problem)

  // 5. 小结
  const width = ruleWidth()
  const row = (label, value) => emit(`  ${c.dim(label.padEnd(6))}${value}`)
  emit("")
  emit(rule(width))
  emit(`  ${problems.length ? c.yellow("▲") : c.green("●")} ${c.bold(problems.length ? "Choke! 部分就绪" : "Choke! 已就绪")}`)
  emit("")
  row("Web", c.pink(`${webUrl}/`))
  row("API", c.cyan(`${apiUrl}/health`))
  row("DB", c.yellow(`127.0.0.1:${dbPort}`))
  emit("")
  emit(c.dim("  退出：按 Ctrl+C，或直接关掉这个窗口。都会正常关闭全部服务（包括数据库）。"))
  if (!noWatchdog) emit(c.dim("  自愈：服务挂了会自动重启（每 5 秒探一次，10 分钟内最多 5 次）。"))
  emit(rule(width))
  emit("")

  if (!noWatchdog) startWatchdog({ dbPort, apiPort, webPort, childEnv })

  if (!noBrowser && !problems.some((problem) => problem.startsWith("WEB"))) {
    spawn("cmd.exe", ["/c", "start", "", webUrl], { detached: true, stdio: "ignore", windowsHide: true }).unref()
  }
}

main().catch((error) => {
  fail("DEV", `启动器出错：${error?.message ?? error}`)
  process.exit(1)
})
