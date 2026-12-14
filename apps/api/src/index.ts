// 只负责打印 Logo，要排在最前面（开发时进程一启动就先出 Logo）
import "./banner"
// 必须在连数据库之前加载：内容校验失败时直接退出
import { CONTENT_VERSION } from "./content"

import cors from "@fastify/cors"
import compress from "@fastify/compress"
import cookie from "@fastify/cookie"
import websocket from "@fastify/websocket"
import Fastify, { LogController } from "fastify"

import { authRoutes } from "./routes/auth"
import { accountRoutes } from "./routes/account"
import { rejectSealedSession } from "./account-binding"
import { CORS_ORIGINS } from "./auth/env"
import { handleError, notFoundHandler } from "./error-handler"
import { registerRequestLog } from "./request-log"
import { battleRoutes } from "./routes/battle"
import { cardRoutes } from "./routes/cards"
import { deckRoutes } from "./routes/decks"
import { expeditionRoutes } from "./routes/expeditions"
import { adminRoutes } from "./routes/admin"
import { mailRoutes } from "./routes/mails"
import { ledgerRoutes } from "./routes/ledger"
import { marketRoutes } from "./routes/market"
import { privateTradeRoutes } from "./routes/private-trades"
import { modChipRoutes } from "./routes/mod-chips"
import { packRoutes } from "./routes/packs"
import { presenceRoutes } from "./routes/presence"
import { progressionRoutes } from "./routes/progression"
import { progressRoutes } from "./routes/progress"
import { shopRoutes } from "./routes/shop"
import { plantationRoutes } from "./routes/plantation"
import { plantationSocialRoutes } from "./routes/plantation-social"
import { chatRoutes } from "./routes/chat"
import { chatAdminRoutes } from "./routes/chat-admin"
import { socialRoutes } from "./routes/social"
import { chatHub } from "./chat/hub"
import { supplyRoutes } from "./routes/supply"
import { questRoutes } from "./routes/quests"
import { client, sql } from "./db/client"
import { createPrettyStream, prettyEnabled, printReady } from "./dev-console"

/**
 * 反向代理（Nginx / Cloudflare 等）后面的部署要显式开 TRUST_PROXY，
 * 否则 request.ip 全是代理地址，限流会退化成全局共享一个桶。
 * 支持 `1` / `true`，也支持逗号分隔的 IP / CIDR 列表。
 */
function trustProxySetting(): boolean | string[] {
  const raw = process.env.TRUST_PROXY?.trim()
  if (!raw) return false
  if (raw === "1" || raw.toLowerCase() === "true") return true
  return raw.split(",").map((item) => item.trim()).filter(Boolean)
}

const app = Fastify({
  // 开发时在终端里看彩色的一行一条；生产和重定向到文件时保持 JSON
  logger: prettyEnabled ? { stream: createPrettyStream() } : true,
  // 请求日志改由 request-log.ts 每个请求写一行
  logController: new LogController({ disableRequestLogging: true }),
  trustProxy: trustProxySetting(),
})
registerRequestLog(app)
app.log.info({ contentVersion: CONTENT_VERSION }, "content loaded")

app.setErrorHandler(handleError)
app.setNotFoundHandler(notFoundHandler)

// 白名单见 auth/env.ts：CORS_ORIGINS > 开发环境本地端口 > 生产默认同源（不发 CORS 头）
await app.register(cors, { origin: CORS_ORIGINS, credentials: true })
await app.register(cookie)
// 聊天的实时推送；要在注册带 websocket 选项的路由之前
await app.register(websocket, { options: { maxPayload: 1024 } })
// JSON 响应压缩（卡牌列表、进度、远征存档都不小）；小于 1KB 不压，省 CPU
await app.register(compress, { threshold: 1024, encodings: ["br", "gzip"] })
// 封存账号的登录态当作未登录处理（要在所有路由之前）
app.addHook("onRequest", rejectSealedSession)
await app.register(authRoutes)
await app.register(accountRoutes)
await app.register(packRoutes)
await app.register(presenceRoutes)
await app.register(battleRoutes)
await app.register(cardRoutes)
await app.register(deckRoutes)
await app.register(marketRoutes)
await app.register(privateTradeRoutes)
await app.register(modChipRoutes)
await app.register(mailRoutes)
await app.register(ledgerRoutes)
await app.register(adminRoutes)
await app.register(progressionRoutes)
await app.register(expeditionRoutes)
await app.register(questRoutes)
await app.register(progressRoutes)
await app.register(shopRoutes)
await app.register(supplyRoutes)
await app.register(plantationRoutes)
await app.register(plantationSocialRoutes)
await app.register(socialRoutes)
await app.register(chatRoutes)
await app.register(chatAdminRoutes)

app.get("/health", async () => ({ ok: true, data: { status: "up", contentVersion: CONTENT_VERSION } }))

const port = Number(process.env.PORT ?? 6768)
await app.listen({ port, host: "0.0.0.0" })
printReady({ port, contentVersion: CONTENT_VERSION })

// 正常关闭连接池，避免重启时留下半开连接（测试用的临时 PGlite 也要关）。
let closing = false
async function shutdown(signal: string) {
  if (closing) return
  closing = true
  app.log.info({ signal }, "shutting down")
  try {
    chatHub.closeAll()
    await app.close()
  } finally {
    if (client) {
      await client.close().catch((error) => app.log.warn({ err: error }, "close database failed"))
    }
    if (sql) {
      await sql.end({ timeout: 5 }).catch((error) => app.log.warn({ err: error }, "close database failed"))
    }
  }
  process.exit(0)
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"] as const) {
  process.once(signal, () => void shutdown(signal))
}
