import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify"

import { readSessionUser } from "./auth/guard"

/**
 * 每个请求只写一行（Fastify 默认“收到”和“完成”各一行，还带 host、远端端口这些用不上的字段）。
 * 多了 userId，查某个玩家的问题时能直接按它过滤；状态码 ≥ 400 升级为 warn，≥ 500 为 error。
 * 要配合 Fastify 的 LogController({ disableRequestLogging: true }) 使用。
 */
export function registerRequestLog(app: FastifyInstance) {
  const base = (request: FastifyRequest) => ({
    method: request.method,
    url: request.url,
    userId: readSessionUser(request) ?? undefined,
    ip: request.ip,
  })

  app.addHook("onResponse", async (request: FastifyRequest, reply: FastifyReply) => {
    const status = reply.statusCode
    const level = status >= 500 ? "error" : status >= 400 ? "warn" : "info"
    request.log[level]({ ...base(request), status, ms: Math.round(reply.elapsedTime * 10) / 10 }, "request")
  })

  // 客户端中途断开不会触发 onResponse，单独记一行，免得日志里凭空少请求
  app.addHook("onRequestAbort", async (request: FastifyRequest) => {
    request.log.warn({ ...base(request), aborted: true }, "request aborted")
  })
}
