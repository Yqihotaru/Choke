import { LuMoon, LuSun } from "react-icons/lu"

import { useTheme } from "@/components/theme-provider"
import { useT } from "@/i18n/messages"

/** 欢迎页和登录页共用的顶栏 / 页脚小件：品牌字标、亮暗切换 */
export function Brand({ className, decorative }: { className?: string; decorative?: boolean }) {
  const { resolvedTheme } = useTheme()
  return (
    <img
      className={className}
      src={resolvedTheme === "light" ? "/brand/choke-lockup-horizontal.svg" : "/brand/choke-lockup-horizontal-light.svg"}
      alt={decorative ? "" : "Choke!"}
      draggable={false}
    />
  )
}

export function ThemeToggle() {
  const t = useT()
  const { resolvedTheme, setTheme } = useTheme()
  const light = resolvedTheme === "light"
  const label = light ? t("chrome.toDark") : t("chrome.toLight")
  return (
    <button
      type="button"
      className="wl-theme"
      aria-label={label}
      title={label}
      onClick={() => setTheme(light ? "dark" : "light")}
    >
      {light ? <LuMoon aria-hidden /> : <LuSun aria-hidden />}
    </button>
  )
}
