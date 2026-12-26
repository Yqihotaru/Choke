import type { PackPool } from "@/desk/lib/types"
import { ApiError } from "@/desk/session/api"

/**
 * 开包请求没等到回包时怎么收场。
 * 超时、断网只说明回包没到，服务端可能已经扣了库存、发了卡，也可能还在处理。
 * 所以先记一笔底账，失败后拿最新库存和底账比对。库存差额只能提供线索。
 */

type PackCounts = Record<string, number>

export interface OpenAttempt {
  userId: string
  pool: PackPool
  /** 这次要开几包 */
  count: number
  /** 点下去那一刻的库存 */
  before: number
  /** 请求有了结果（不管成败）就兑现，不会抛错 */
  ended: Promise<void>
}

export type OpenVerdict =
  /** 库存正好减少了本次要开的数量 */
  | { kind: "deducted"; count: number; packs: PackCounts }
  /** 没有与本次数量相符的扣减，可能还在处理或库存有其他变动 */
  | { kind: "uncertain"; changed: boolean; packs: PackCounts }
  /** 库存也读不到：说不准，不能放行 */
  | { kind: "unreadable"; reason: unknown }
  /** 轮不到这次核对下结论：请求自己有了明确答复，或者后来的页面接手了。什么都别改 */
  | { kind: "void" }

/**
 * 每个账号最近一次开包。未结算时，回到页面可以接着核对；结算后仍保留身份，方便拦下更早的回包。
 */
const latest = new Map<string, { attempt: OpenAttempt; settled: boolean }>()

/** 请求一发出就记账 */
export function beginOpen(
  base: Omit<OpenAttempt, "ended">,
  request: Promise<unknown>
): OpenAttempt {
  const done = () => {}
  const attempt = { ...base, ended: request.then(done, done) }
  latest.set(base.userId, { attempt, settled: false })
  return attempt
}

export function unsettledOpen(userId: string): OpenAttempt | null {
  const entry = latest.get(userId)
  return entry && !entry.settled ? entry.attempt : null
}

export function isLatestOpen(attempt: OpenAttempt): boolean {
  return latest.get(attempt.userId)?.attempt === attempt
}

/** 结束这笔记录。只有第一个来的得到 true；得到 false 的不能再写库存、改提示或记引导。 */
export function settleOpen(attempt: OpenAttempt): boolean {
  const entry = latest.get(attempt.userId)
  if (!entry || entry.attempt !== attempt || entry.settled) return false
  entry.settled = true
  return true
}

/** 服务端可能已提交，包括提交后读取库存又遇到 internal 错误。 */
export function isOpenUncertain(reason: unknown): boolean {
  return (
    reason instanceof ApiError &&
    (reason.code === "timeout" ||
      reason.code === "network" ||
      reason.code === "bad_response" ||
      reason.code === "internal")
  )
}

/** 每次核对之前等多久：先马上看一眼，再给还在处理的请求两次机会。 */
export const VERIFY_DELAYS_MS: readonly number[] = [0, 3000, 5000]

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms))

type ReadPacks = () => Promise<PackCounts>
type Wait = (ms: number) => Promise<void>

/** 反复读库存直到能下结论。只读不写 */
async function pollStock(
  attempt: OpenAttempt,
  readPacks: ReadPacks,
  wait: Wait
): Promise<OpenVerdict> {
  await attempt.ended
  let packs: PackCounts = {}
  let changed = false
  for (const delay of VERIFY_DELAYS_MS) {
    if (delay > 0) await wait(delay)
    if (unsettledOpen(attempt.userId) !== attempt) return { kind: "void" }
    try {
      packs = await readPacks()
    } catch (reason) {
      return { kind: "unreadable", reason }
    }
    const difference = attempt.before - (packs[attempt.pool] ?? 0)
    // 五连整批提交，只少几包时不能当作这次开出了部分卡包。
    if (difference === attempt.count) return { kind: "deducted", count: attempt.count, packs }
    if (difference !== 0) changed = true
  }
  return { kind: "uncertain", changed, packs }
}

/** 进行中的核对。holder 是最后来等结果的那一方，结论只交给它 */
const running = new Map<
  OpenAttempt,
  { verdict: Promise<OpenVerdict>; holder: symbol }
>()

export function isVerifying(attempt: OpenAttempt): boolean {
  return running.has(attempt)
}

/**
 * 核对这次开包。同一次开包同时只读一份库存：离开开包页再回来，新页面接着等同一个结果，
 * 并从旧页面手里接过结论，旧页面得到 void。不会抛错。
 */
export async function verifyOpen(
  attempt: OpenAttempt,
  readPacks: ReadPacks,
  wait: Wait = sleep
): Promise<OpenVerdict> {
  const me = Symbol()
  let run = running.get(attempt)
  if (run) run.holder = me
  else {
    const verdict = pollStock(attempt, readPacks, wait).finally(() =>
      running.delete(attempt)
    )
    run = { verdict, holder: me }
    running.set(attempt, run)
  }
  const verdict = await run.verdict
  return run.holder === me && unsettledOpen(attempt.userId) === attempt ? verdict : { kind: "void" }
}
