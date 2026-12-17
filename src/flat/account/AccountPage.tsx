import { useMemo, type MouseEvent } from "react"

import { PanelContext, type PanelApi } from "@/desk/hud/HudPanel"
import { AccountPanel } from "@/desk/panels/player/AccountPanel"
import { markFlatBind } from "@/desk/panels/player/bind-return"
import { useFlat } from "@/flat/context"
import { FLAT_ROUTES, navigate } from "@/flat/router"
import { refreshProgress } from "@/tutorial/store"

import "./account-page.css"

/** 账号面板里的「绑定 osu!」按钮去的地址（AccountPanel.tsx） */
const OSU_BIND_HREF = "/auth/osu/bind"

/**
 * 扁平的账号页：直接复用桌面的账号面板（工作证、登录与绑定、设置、关于）。
 * 面板要的外壳接口在这里补一份：关闭回首页，「去背包」走扁平背包页。
 * 从这里发起 osu! 绑定前记一个标记，授权回来时 App.tsx 据此把人留在扁平（服务端固定回 /home?bind=…）。
 */
export function AccountPage() {
  const { user, progress, logout } = useFlat()
  const panel = useMemo<PanelApi>(
    () => ({
      id: "account",
      close: () => navigate(FLAT_ROUTES.home),
      open: (id) =>
        navigate(id === "backpack" ? FLAT_ROUTES.backpack : FLAT_ROUTES.home),
      revision: 0,
      invalidate: () => undefined,
      whenIdle: () => Promise.resolve(),
    }),
    []
  )

  const rememberBind = (event: MouseEvent<HTMLElement>) => {
    const target = event.target instanceof Element ? event.target : null
    if (target?.closest(`a[href="${OSU_BIND_HREF}"]`)) markFlatBind()
  }

  return (
    <section className="arc-page fl-account" aria-label="账号">
      {/* .hud：桌面面板的变量和控件外观只在这一层生效，不外溢到扁平页面 */}
      <div className="fl-account__stage hud" onClickCapture={rememberBind}>
        <PanelContext.Provider value={panel}>
          <AccountPanel
            userId={user.id}
            username={user.username}
            publicId={user.publicId}
            avatarUrl={user.avatarUrl}
            level={progress.level}
            hero={user.hero}
            onLogout={logout}
            onOpenBackpack={() => navigate(FLAT_ROUTES.backpack)}
            // 「保留当前账号」时账号 ID 不变，教程进度不会自己重拉：主动刷新，
            // 市场、聊天的绑定锁和「已绑定 osu! · 功能解锁」通知才跟得上
            onBindResolved={(kept) => {
              if (kept === "keep-current") void refreshProgress(user.id)
            }}
          />
        </PanelContext.Provider>
      </div>
    </section>
  )
}
