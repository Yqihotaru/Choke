import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, loadEnv } from "vite"

import { sfxLibraryPlugin } from "./tools/sfx-library-plugin.ts"

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "")
  const apiTarget = env.API_BASE_URL || "http://localhost:6768"
  const webBase = env.WEB_BASE_URL || "http://localhost:6767"

  let webPort: number
  try {
    webPort = Number(new URL(webBase).port) || 6767
  } catch {
    webPort = 6767
  }

  /** 关于页显示的版本号，取 package.json */
  const { version } = JSON.parse(
    readFileSync(resolve(import.meta.dirname, "package.json"), "utf8")
  ) as { version: string }

  return {
    plugins: [react(), tailwindcss(), sfxLibraryPlugin()],
    define: {
      "import.meta.env.VITE_APP_VERSION": JSON.stringify(version),
    },
    resolve: {
      alias: {
        "@": resolve(import.meta.dirname, "./src"),
        "@choke/shared": resolve(import.meta.dirname, "./packages/shared/src"),
      },
    },
    server: {
      port: webPort,
      strictPort: true,
      proxy: {
        "/api": {
          target: apiTarget,
          changeOrigin: true,
          // 聊天的实时推送走 WebSocket（/api/chat/ws）
          ws: true,
          rewrite: (path) => path.replace(/^\/api/, ""),
        },
        "/auth": {
          target: apiTarget,
          changeOrigin: true,
        },
      },
    },
  }
})
