import type { ReactNode } from "react"

import { Link } from "@/flat/Link"

/**
 * 去完整详情页的站内链接：左键在当前页打开，Ctrl / 中键照浏览器默认开新标签。
 * onLeave 只在真的要离开当前页时调用，宿主在里面用 saveReturnView 记住自己的样子。
 */
export function CardFullPageLink({
  uuid,
  className,
  onLeave,
  onClick,
  role,
  children,
}: {
  uuid: string
  className?: string
  /** 离开当前页之前调用，用来记住当前页的筛选、位置等 */
  onLeave?: () => void
  /** 点了就调用，不管是在当前页打开还是开新标签（收起右键菜单用） */
  onClick?: () => void
  /** 放进右键菜单时传 menuitem */
  role?: string
  children: ReactNode
}): ReactNode {
  return (
    <Link
      to={`/cards/${uuid}`}
      className={className}
      role={role}
      onClick={(event) => {
        onClick?.()
        if (event.button !== 0) return
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return
        onLeave?.()
      }}
    >
      {children}
    </Link>
  )
}
