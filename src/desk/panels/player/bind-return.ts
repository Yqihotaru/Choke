/**
 * 绑定 osu! 走完授权后，服务端把浏览器带回 `/home?bind=linked|choose|error&reason=…`。
 * 页面一加载就把结果记下来并从地址栏抹掉（刷新不会重复提示），账号面板打开时取一次。
 * 结果存在模块里，和地址无关：从扁平发起的绑定被 App.tsx 改到 /account 后，扁平账号页照样取得到。
 */
export interface BindReturn {
  result: "linked" | "choose" | "error"
  reason: string | null
}

function capture(): BindReturn | null {
  if (typeof window === "undefined") return null
  const url = new URL(window.location.href)
  const result = url.searchParams.get("bind")
  if (result !== "linked" && result !== "choose" && result !== "error") return null
  const reason = url.searchParams.get("reason")
  url.searchParams.delete("bind")
  url.searchParams.delete("reason")
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`)
  return { result, reason }
}

const captured = capture()
let consumed = false

/** 这次页面加载是不是从绑定授权回来的（桌面据此直接翻开账号面板） */
export function hasBindReturn(): boolean {
  return captured !== null
}

/** 账号面板读一次；之后不再返回 */
export function peekBindReturn(): BindReturn | null {
  return consumed ? null : captured
}

export function markBindReturnConsumed() {
  consumed = true
}

/** 这次授权回来的结果（不管账号面板读没读过）；解锁提示据此判断是不是刚绑上 osu! */
export function bindReturnResult(): BindReturn["result"] | null {
  return captured?.result ?? null
}

/**
 * 绑定从扁平界面发起的标记：授权回来时据此留在扁平账号页，而不是落到拟物桌面。
 * 标记会过期，免得「扁平里点了绑定、授权中途放弃，之后从桌面再绑」回来被错带到 /account：
 * - 写入时带时间戳，超过 FLAT_BIND_TTL 作废；
 * - 不是授权回跳的页面加载（放弃后刷新、从扁平整页切去桌面等）直接清掉。
 */
const FLAT_BIND_KEY = "choke.bind.from"
/** 走一趟 osu! 授权足够用的时间 */
const FLAT_BIND_TTL = 10 * 60 * 1000

function clearFlatBind() {
  try {
    sessionStorage.removeItem(FLAT_BIND_KEY)
  } catch {
    // 存储不可用：本来也写不进去
  }
}

// 只有紧接着的那次授权回跳用得到标记；其余页面加载一律作废
if (typeof window !== "undefined" && captured === null) clearFlatBind()

export function markFlatBind() {
  try {
    sessionStorage.setItem(
      FLAT_BIND_KEY,
      JSON.stringify({ from: "flat", at: Date.now() })
    )
  } catch {
    // 存储不可用：回来时落到桌面，账号面板照样会显示结果
  }
}

/** 读一次就清掉：只认紧接着的这一次、且没过期的授权回跳 */
export function takeFlatBindMark(): boolean {
  let raw: string | null
  try {
    raw = sessionStorage.getItem(FLAT_BIND_KEY)
  } catch {
    return false
  }
  clearFlatBind()
  if (!raw) return false
  try {
    const mark = JSON.parse(raw) as { from?: unknown; at?: unknown }
    if (mark.from !== "flat" || typeof mark.at !== "number") return false
    const age = Date.now() - mark.at
    return age >= 0 && age <= FLAT_BIND_TTL
  } catch {
    // 不是合法的 JSON：按无效处理
    return false
  }
}

const ERROR_REASONS: Record<string, string> = {
  already_linked: "这个账号已经绑定过 osu! 了",
  session_changed: "授权回来时登录的账号变了，为了安全这次绑定已取消，请重新绑定",
  unknown_user: "找不到当前账号，请重新登录后再试",
  unauthorized: "请先登录，再绑定 osu!",
  denied: "你在 osu! 授权页取消了授权，账号没有绑定",
}

export function bindErrorText(reason: string | null): string {
  return (reason && ERROR_REASONS[reason]) || "绑定没有成功，请稍后再试"
}
