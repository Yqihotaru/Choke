import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import "./index.css"
import "./quality.css"
import App from "./App.tsx"
import { AchievementToastHost } from "@/components/achievement-toast/AchievementToastHost"
import { ThemeProvider } from "@/components/theme-provider.tsx"
import { startHeartbeat } from "@/presence/heartbeat"
import { applyLocale } from "@/i18n/locale"
import { applyQuality } from "@/quality"

applyQuality()
applyLocale()
startHeartbeat()

// 中文字体的 @font-face 有 100 多条（约 46KB gzip），不放进首屏必须等的 CSS：
// 先用系统中文字体出字，声明到了再按 unicode-range 取字形（本来就是 swap）
void import("@fontsource-variable/noto-sans-sc")

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <App />
      <AchievementToastHost />
    </ThemeProvider>
  </StrictMode>
)
