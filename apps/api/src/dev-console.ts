import { Writable } from "node:stream"

/**
 * 开发时的控制台美化：Logo、启动信息、一行一条的彩色日志。
 *
 * 只在「非生产 + 输出是终端」时启用；生产、被重定向到文件、或设了 LOG_FORMAT=json 时，
 * 日志保持 Fastify 默认的 JSON。LOG_FORMAT=pretty 可强制启用（测试这个文件时用）。
 * 颜色遵循 NO_COLOR / FORCE_COLOR，品牌色取自 Design/brand/README.md。
 */
export const prettyEnabled =
  process.env.LOG_FORMAT !== "json" &&
  (process.env.LOG_FORMAT === "pretty" || (process.env.NODE_ENV !== "production" && Boolean(process.stdout.isTTY)))

function colorDepth(): number {
  if (process.env.NO_COLOR) return 1
  if (process.env.FORCE_COLOR && process.env.FORCE_COLOR !== "0") return 24
  const stdout = process.stdout as { isTTY?: boolean; getColorDepth?: () => number }
  return stdout.isTTY && stdout.getColorDepth ? stdout.getColorDepth() : 1
}

const depth = colorDepth()

function paint(code: string, text: string): string {
  return depth > 1 ? `\x1b[${code}m${text}\x1b[0m` : text
}

/** 终端支持真彩色就用品牌色，否则退回最接近的 16 色 */
function brand(rgb: string, fallback: string, text: string): string {
  return paint(depth >= 24 ? `38;2;${rgb}` : fallback, text)
}

const c = {
  cyan: (text: string) => brand("60;186;219", "36", text),
  pink: (text: string) => brand("217;72;138", "35", text),
  green: (text: string) => paint("32", text),
  yellow: (text: string) => paint("33", text),
  red: (text: string) => paint("31", text),
  bold: (text: string) => paint("1", text),
  dim: (text: string) => paint("2", text),
}

const LOGO_LETTERS: string[][] = [
  ["  ____ ", " / ___|", "| |    ", "| |___ ", " \\____|"],
  [" _     ", "| |__  ", "| '_ \\ ", "| | | |", "|_| |_|"],
  ["       ", "  ___  ", " / _ \\ ", "| (_) |", " \\___/ "],
  [" _    ", "| | __", "| |/ /", "|   < ", "|_|\\_\\"],
  ["      ", "  ___ ", " / _ \\", "|  __/", " \\___|"],
]
const LOGO_BANG = [" _ ", "| |", "| |", "|_|", "(_)"]

/** scripts/dev.mjs 把 API 嵌在自己的窗口里，Logo 和启动信息由它统一打印，设了这个变量就不再重复 */
const embedded = Boolean(process.env.CHOKE_DEV_EMBEDDED)

export function printLogo() {
  if (!prettyEnabled || embedded) return
  console.log("")
  for (let row = 0; row < LOGO_BANG.length; row += 1) {
    const word = LOGO_LETTERS.map((letter) => letter[row]).join("")
    console.log(`  ${c.cyan(word)}${c.pink(LOGO_BANG[row]!)}`)
  }
  console.log(c.dim("  API server · dev"))
  console.log("")
}

/** 连接信息只给主机、端口和库名，不带账号密码 */
function databaseLabel(): string {
  const url = process.env.DATABASE_URL?.trim()
  if (url) {
    try {
      const parsed = new URL(url)
      return `${parsed.hostname}:${parsed.port || "5432"}${parsed.pathname}`
    } catch {
      return "DATABASE_URL"
    }
  }
  return process.env.PG_DATA_DIR ? "PGlite（临时库）" : "-"
}

export function printReady(info: { port: number; contentVersion: string }) {
  if (!prettyEnabled) return
  if (embedded) {
    console.log(`${c.green("●")} ${c.bold("Ready")} ${c.dim(`in ${process.uptime().toFixed(1)}s`)}  ${c.dim(`content ${info.contentVersion}`)}`)
    return
  }
  const row = (label: string, value: string) => console.log(`  ${c.dim(label.padEnd(9))}${value}`)
  console.log(`  ${c.green("●")} ${c.bold("Ready")} ${c.dim(`in ${process.uptime().toFixed(1)}s`)}`)
  console.log("")
  row("Local", c.cyan(`http://localhost:${info.port}`))
  row("Health", c.cyan(`http://localhost:${info.port}/health`))
  row("Database", databaseLabel())
  row("Content", info.contentVersion)
  console.log("")
}

const pad2 = (value: number) => String(value).padStart(2, "0")

function clock(time: unknown): string {
  const date = typeof time === "number" ? new Date(time) : new Date()
  return c.dim(`${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`)
}

const LEVELS: Record<number, [string, (text: string) => string]> = {
  10: ["TRACE", c.dim],
  20: ["DEBUG", c.dim],
  30: ["INFO ", c.cyan],
  40: ["WARN ", c.yellow],
  50: ["ERROR", c.red],
  60: ["FATAL", (text) => c.bold(c.red(text))],
}

const METHOD_COLORS: Record<string, (text: string) => string> = {
  GET: c.green,
  POST: c.cyan,
  PUT: c.yellow,
  PATCH: c.yellow,
  DELETE: c.red,
}

function statusColor(status: number): (text: string) => string {
  if (status >= 500) return (text) => c.bold(c.red(text))
  if (status >= 400) return c.yellow
  if (status >= 300) return c.cyan
  return c.green
}

function msColor(ms: number): (text: string) => string {
  if (ms >= 1000) return c.red
  if (ms >= 300) return c.yellow
  return c.dim
}

/** 这些字段要么已经单独展示，要么对看日志没用 */
const HIDDEN_KEYS = new Set(["level", "time", "pid", "hostname", "msg", "reqId", "err", "req", "res", "responseTime"])

function formatRequest(rec: Record<string, unknown>): string | null {
  const aborted = rec.aborted === true
  if (typeof rec.method !== "string" || typeof rec.url !== "string") return null
  if (!aborted && typeof rec.status !== "number") return null

  const method = (METHOD_COLORS[rec.method] ?? c.dim)(rec.method.padEnd(6))
  const result = aborted ? c.yellow("ABORT") : statusColor(rec.status as number)(String(rec.status))
  const ms = typeof rec.ms === "number" ? `  ${msColor(rec.ms)(`${rec.ms}ms`)}` : ""
  const user = typeof rec.userId === "string" ? `  ${c.dim(`u:${rec.userId.slice(0, 8)}`)}` : ""
  return `${clock(rec.time)}  ${method}${result}  ${rec.url}${ms}${user}`
}

function formatRecord(rec: Record<string, unknown>): string | null {
  const msg = typeof rec.msg === "string" ? rec.msg : ""
  // 横幅已经显示了地址，Fastify 每个网卡地址各打一行很吵
  if (msg.startsWith("Server listening at")) return null

  const request = formatRequest(rec)
  if (request) return request

  const [label, color] = LEVELS[rec.level as number] ?? ["LOG  ", c.dim]
  const extras = Object.entries(rec)
    .filter(([key]) => !HIDDEN_KEYS.has(key))
    .map(([key, value]) => `${key}=${typeof value === "string" ? value : JSON.stringify(value)}`)
    .join(" ")
  let line = `${clock(rec.time)}  ${color(label)}  ${msg}${extras ? `  ${c.dim(extras)}` : ""}`

  const err = rec.err as { message?: string; stack?: string } | undefined
  if (err) {
    const stack = (err.stack ?? err.message ?? "").split("\n")
    line += `\n${c.red(`    ${stack[0]}`)}`
    for (const frame of stack.slice(1, 8)) line += `\n${c.dim(frame.replace(/^\s*/, "      "))}`
  }
  return line
}

function formatLine(raw: string): string | null {
  try {
    return formatRecord(JSON.parse(raw) as Record<string, unknown>)
  } catch {
    return raw
  }
}

/** 给 Fastify 的 `logger.stream`：把 pino 的 JSON 行换成上面的可读格式 */
export function createPrettyStream(): Writable {
  let buffer = ""
  return new Writable({
    write(chunk: Buffer | string, _encoding, callback) {
      buffer += chunk.toString()
      let newline = buffer.indexOf("\n")
      while (newline >= 0) {
        const raw = buffer.slice(0, newline)
        buffer = buffer.slice(newline + 1)
        const line = raw ? formatLine(raw) : null
        if (line !== null) process.stdout.write(`${line}\n`)
        newline = buffer.indexOf("\n")
      }
      callback()
    },
  })
}
