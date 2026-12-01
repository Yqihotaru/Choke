import { useState } from "react"

import { playSfx } from "@/audio/sfx"
import { emailLogin, emailRegister } from "@/desk/session/api"

export type EmailAuthMode = "login" | "register"

/**
 * 邮箱登录 / 注册的状态和提交。桌面的 EmailAuthForm 和扁平登录页共用，只换界面。
 * 成功后整页跳到 `/`，由那边决定进扁平首页还是桌面。
 */
export function useEmailAuth() {
  const [mode, setMode] = useState<EmailAuthMode>("login")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [username, setUsername] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** 每次出错加一，让错误条重新挂载、再抖一次 */
  const [errorSeq, setErrorSeq] = useState(0)

  const switchMode = (next: EmailAuthMode) => {
    if (next === mode) return
    setMode(next)
    setError(null)
  }

  const submit = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      if (mode === "register") {
        await emailRegister(email, password, username || undefined)
      } else {
        await emailLogin(email, password)
      }
      playSfx("success")
      window.location.href = "/"
    } catch (reason) {
      playSfx("error")
      setError(reason instanceof Error ? reason.message : "登录失败")
      setErrorSeq((n) => n + 1)
    } finally {
      setBusy(false)
    }
  }

  return { mode, switchMode, email, setEmail, password, setPassword, username, setUsername, busy, error, errorSeq, submit }
}
