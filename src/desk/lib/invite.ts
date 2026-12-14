/**
 * 邀请函：召唤事件 + 本地记忆（拆过没有、放在哪、收没收进抽屉、扔没扔过）。
 * 「扔不掉的邀请函」成就由服务端记账（隐藏成就 ach-hidden-2），这里只存「扔过」的本机标记，
 * 用来显示回信文案，以及把旧版只记在本机的成就补报给服务端。
 */

/** 背包等处请求把邀请函从桌面底边重新弹出来 */
export const INVITE_OPEN_EVENT = "choke:invite-open"

const OPENED_KEY = "choke.invite.opened"
const POS_KEY = "choke.invite.pos"
const STOWED_KEY = "choke.invite.stowed"
const TOSSED_KEY = "choke.invite.tossed"
const TOSS_SYNCED_KEY = "choke.invite.toss-synced"
/** 旧版把成就存在这里（一个 id 数组），只读来兼容已经扔过的玩家 */
const LEGACY_ACHIEVEMENTS_KEY = "choke.achievements"

export function readInviteOpened() {
  return localStorage.getItem(OPENED_KEY) === "1"
}

export function markInviteOpened() {
  localStorage.setItem(OPENED_KEY, "1")
}

/** 信封左上角在桌面里的位置，按桌面宽高的比例存 */
export function readInvitePos(): { x: number; y: number } | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(POS_KEY) ?? "null")
    if (
      value &&
      typeof value === "object" &&
      "x" in value &&
      "y" in value &&
      typeof value.x === "number" &&
      typeof value.y === "number" &&
      Number.isFinite(value.x) &&
      Number.isFinite(value.y)
    ) {
      return { x: value.x, y: value.y }
    }
  } catch {
    // 坏数据当没存过
  }
  return null
}

export function saveInvitePos(pos: { x: number; y: number } | null) {
  if (pos) localStorage.setItem(POS_KEY, JSON.stringify(pos))
  else localStorage.removeItem(POS_KEY)
}

/** 信收在桌沿的抽屉里：收着时不再从底边自动弹出 */
export function readInviteStowed() {
  return localStorage.getItem(STOWED_KEY) === "1"
}

export function saveInviteStowed(stowed: boolean) {
  if (stowed) localStorage.setItem(STOWED_KEY, "1")
  else localStorage.removeItem(STOWED_KEY)
}

function legacyTossed(): boolean {
  try {
    const value = JSON.parse(localStorage.getItem(LEGACY_ACHIEVEMENTS_KEY) ?? "[]") as unknown
    return Array.isArray(value) && value.includes("invite-toss")
  } catch {
    return false
  }
}

/** 这台设备上登录着的玩家扔过邀请函没有 */
export function hasTossed() {
  return localStorage.getItem(TOSSED_KEY) === "1" || legacyTossed()
}

export function markTossed() {
  localStorage.setItem(TOSSED_KEY, "1")
}

/** 这个账号的「扔过」已经报给服务端了 */
export function isTossSynced(userId: string) {
  return localStorage.getItem(TOSS_SYNCED_KEY) === userId
}

export function markTossSynced(userId: string) {
  localStorage.setItem(TOSS_SYNCED_KEY, userId)
}
