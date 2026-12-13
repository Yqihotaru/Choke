import type { Locale } from "./locale"
import { POOL_NAME_EN } from "./pools"

/**
 * 补给箱的英文版。箱子名、摘要、资源名来自 content/supply.json 和服务端（只有中文），
 * 这里按 id 对照；没有对照的 id 原样显示服务端给的文字。
 */
const BOX_EN: Record<string, { name: string; summary: string }> = {
  prologue: {
    name: "Coins & Standard Packs",
    summary: "Accrues offline too, up to 3 days. Claim everything at once when you're back. Lean toward coins or packs over the next few days.",
  },
  "daily-packs": {
    name: "Pack Supply Crate",
    summary: "Starts accruing after onboarding, up to 3 days offline. Steady daily Normal Packs plus a few Golden Packs.",
  },
  "daily-supply": {
    name: "Bulk Supply Crate",
    summary: "Starts accruing after onboarding, up to 3 days offline. Guaranteed about 60 Supply Packs per day, mostly C / UC / R.",
  },
  "exp-pool": {
    name: "EXP Pool Crate",
    summary: "Starts accruing after onboarding, up to 3 days offline. Steady EXP pool plus some coins; can be focused toward EXP pool.",
  },
}

const RESOURCE_POOL: Record<string, keyof typeof POOL_NAME_EN> = {
  "normal-pack": "normal",
  "golden-pack": "golden",
  "bulk-pack": "bulk",
}

/** 服务端在默认锁定原因上写死的中文，英文版按原文对照 */
const LOCK_ONBOARD_ZH = "完成新手引导后解锁"

export function supplyBoxName(id: string, zh: string, locale: Locale): string {
  return locale === "en" && BOX_EN[id] ? BOX_EN[id].name : zh
}

export function supplyBoxSummary(id: string, zh: string, locale: Locale): string {
  return locale === "en" && BOX_EN[id] ? BOX_EN[id].summary : zh
}

export function supplyResourceLabel(id: string, zh: string, locale: Locale): string {
  if (locale !== "en") return zh
  if (id === "coins") return "Coins"
  if (id === "expPool") return "EXP pool"
  const pool = RESOURCE_POOL[id]
  return pool ? POOL_NAME_EN[pool] : zh
}

export function supplyLockReason(reason: string, locale: Locale): string {
  return locale === "en" && reason === LOCK_ONBOARD_ZH ? "Unlocks after completing onboarding" : reason
}
