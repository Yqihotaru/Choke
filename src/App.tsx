import { lazy, Suspense } from "react"

import { PLANTATION_ENABLED } from "@choke/shared/feature-flags"

import { installUiSfx } from "@/audio/ui-sfx"
import { BackToDesk } from "@/components/BackToDesk"
import { PageLoading } from "@/components/PageLoading"
import { hasBindReturn, takeFlatBindMark } from "@/desk/panels/player/bind-return"
import { matchFlatRoute } from "@/flat/router"
import { getLocale } from "@/i18n/locale"
import { translate } from "@/i18n/messages"
import "@/ui/motion.css"
import "@/flat/tokens.css"

// 任何按钮被点到都至少有一声反馈；各面板自己的专属音效优先
installUiSfx()

// 游戏里按 Ctrl+S 不弹浏览器的"保存网页"，也不当成别的操作
window.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") event.preventDefault()
})

// 拟物桌面：单独的 chunk，扁平界面的玩家（首页 /）不会下载
const DeskPage = lazy(() =>
  import("@/desk/DeskPage").then((m) => ({ default: m.DeskPage }))
)
const BattlePage = lazy(() =>
  import("@/battle/BattlePage").then((m) => ({ default: m.BattlePage }))
)

const CardEditor = lazy(() =>
  import("@/lab/CardEditor").then((m) => ({ default: m.CardEditor }))
)
const CardLab = lazy(() =>
  import("@/lab/CardLab").then((m) => ({ default: m.CardLab }))
)
const PoolLab = lazy(() =>
  import("@/pool/PoolLab").then((m) => ({ default: m.PoolLab }))
)
const HoloLab = lazy(() =>
  import("@/lab/HoloLab").then((m) => ({ default: m.HoloLab }))
)
// 仅开发模式：正式版打包时这一行整个被摘掉，不会生成 chunk
const SfxLab = import.meta.env.DEV
  ? lazy(() => import("@/lab/SfxLab").then((m) => ({ default: m.SfxLab })))
  : null
// 仅开发模式：战斗预览（战斗测试模式常开）
const BattleLab = import.meta.env.DEV
  ? lazy(() => import("@/lab/BattleLab").then((m) => ({ default: m.BattleLab })))
  : null
const FlatLoginPage = lazy(() =>
  import("@/flat/login/FlatLoginPage").then((m) => ({ default: m.FlatLoginPage }))
)
// 管理后台：单独的 chunk，普通玩家不会下载；权限在服务端校验
const AdminPage = lazy(() =>
  import("@/admin/AdminPage").then((m) => ({ default: m.AdminPage }))
)
// 种植园：单独的 chunk；页面自己带「回到桌面」按钮
const PlantationPage = lazy(() =>
  import("@/plantation/PlantationPage").then((m) => ({ default: m.PlantationPage }))
)
// 扁平界面：单独的 chunk，留在桌面上的玩家不会下载
const FlatApp = lazy(() =>
  import("@/flat/FlatApp").then((m) => ({ default: m.FlatApp }))
)

const FALLBACK = <PageLoading />

// 在挂载前收拢旧入口，保留深链参数与锚点；绑定结果已由 bind-return 捕获。
function normalizeEntry() {
  const url = new URL(window.location.href)
  const path = url.pathname.replace(/\/+$/, "")
  // 从扁平账号页发起的 osu! 绑定：服务端固定回 /home?bind=…，这里换回扁平账号页。
  // bind-return 在模块加载时已经把结果记下、把 bind 参数从地址里抹掉，所以只换路径，不用整页重载
  if ((path === "/home" || path === "") && hasBindReturn() && takeFlatBindMark()) {
    url.pathname = "/account"
    window.history.replaceState(null, "", url)
    return
  }
  if (
    path === "/desk" ||
    path === "/intro" ||
    path === "/gacha" ||
    (path === "" && (hasBindReturn() || url.searchParams.has("panel")))
  ) {
    url.pathname = "/home"
    if (path === "/gacha") url.searchParams.set("panel", "packs")
    window.history.replaceState(null, "", url)
  }
}
normalizeEntry()
// 扁平界面的色板写在 <html> 上（弹层挂在 body 上，要读得到）；/login 与扁平路由共用同一套浅色/深色色板
const initialPath = window.location.pathname.replace(/\/+$/, "")
document.documentElement.classList.toggle(
  "flat-ui",
  initialPath === "/login" || matchFlatRoute(initialPath) !== null
)

export function App() {
  const path = window.location.pathname.replace(/\/+$/, "")
  if (path === "/login") {
    return (
      <Suspense fallback={FALLBACK}>
        <FlatLoginPage />
      </Suspense>
    )
  }
  if (path === "/admin") {
    return (
      <Suspense fallback={FALLBACK}>
        <AdminPage />
      </Suspense>
    )
  }
  if (path === "/battle") {
    // 战斗舞台自己带「桌面」按钮，不再叠一个悬浮的返回键（会压住左下角的战报）
    return (
      <Suspense fallback={FALLBACK}>
        <BattlePage />
      </Suspense>
    )
  }
  if (path === "/card-editor") {
    return (
      <>
        <Suspense fallback={FALLBACK}>
          <CardEditor />
        </Suspense>
        <BackToDesk />
      </>
    )
  }
  if (path === "/pool-lab") {
    return (
      <>
        <Suspense fallback={FALLBACK}>
          <PoolLab />
        </Suspense>
        <BackToDesk />
      </>
    )
  }
  if (SfxLab && path === "/sfx-lab") {
    return (
      <>
        <Suspense fallback={FALLBACK}>
          <SfxLab />
        </Suspense>
        <BackToDesk />
      </>
    )
  }
  if (BattleLab && path === "/battle-lab") {
    return (
      <>
        <Suspense fallback={FALLBACK}>
          <BattleLab />
        </Suspense>
        <BackToDesk />
      </>
    )
  }
  if (path === "/holo-lab") {
    return (
      <>
        <Suspense fallback={FALLBACK}>
          <HoloLab />
        </Suspense>
        <BackToDesk />
      </>
    )
  }
  if (path === "/card-lab") {
    return (
      <>
        <Suspense fallback={FALLBACK}>
          <CardLab />
        </Suspense>
        <BackToDesk />
      </>
    )
  }
  if (path === "/plantation") {
    if (!PLANTATION_ENABLED) {
      const name = translate(getLocale(), "nav.plantation")
      return (
        <main className="grid min-h-screen place-items-center bg-[var(--color-choke)] p-6 text-center text-[#f5f2f7]">
          <div className="max-w-sm space-y-3">
            <h1 className="text-xl font-semibold">{name}</h1>
            <p className="text-sm text-[#cfc9da]">{translate(getLocale(), "lock.closed", { name })}</p>
          </div>
          <BackToDesk />
        </main>
      )
    }
    // 页面内部已渲染 <BackToDesk />，这里不再叠一个
    return (
      <Suspense fallback={FALLBACK}>
        <PlantationPage />
      </Suspense>
    )
  }
  if (matchFlatRoute(path) !== null) {
    return (
      <Suspense fallback={FALLBACK}>
        <FlatApp />
      </Suspense>
    )
  }
  return (
    <Suspense fallback={FALLBACK}>
      <DeskPage />
    </Suspense>
  )
}

export default App
