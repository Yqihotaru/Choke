import { useEmailAuth } from "@/desk/login/useEmailAuth"

/** 登录页里的邮箱表单：登录 / 注册切换 + 表单。逻辑在 useEmailAuth，和桌面的 EmailAuthForm 一样 */
export function EmailForm() {
  const { mode, switchMode, email, setEmail, password, setPassword, username, setUsername, busy, error, errorSeq, submit } =
    useEmailAuth()

  return (
    <div className="lg-email">
      <div className="lg-seg" role="tablist" aria-label="邮箱登录或注册">
        {(["login", "register"] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={mode === value}
            disabled={busy}
            onClick={() => switchMode(value)}
          >
            {value === "login" ? "登录" : "注册"}
          </button>
        ))}
      </div>

      <form
        className="lg-form"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        {mode === "register" && (
          <label className="lg-field">
            <span className="bk-label">昵称（可选）</span>
            <input
              className="bk-input"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              maxLength={24}
              placeholder="不填就用邮箱前缀"
            />
          </label>
        )}
        <label className="lg-field">
          <span className="bk-label">邮箱</span>
          <input
            className="bk-input"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            placeholder="you@example.com"
            required
          />
        </label>
        <label className="lg-field">
          <span className="bk-label">密码</span>
          <input
            className="bk-input"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete={mode === "register" ? "new-password" : "current-password"}
            minLength={8}
            placeholder="至少 8 位"
            required
          />
        </label>

        {error && (
          <p key={errorSeq} className="lg-error" role="alert">
            {error}
          </p>
        )}

        {/* 成败各有专属音效，按下去这一下不再叠默认的按键音 */}
        <button
          type="submit"
          className="bk-btn bk-btn--main lg-big"
          disabled={busy}
          aria-busy={busy || undefined}
          data-sfx="none"
        >
          {busy ? (mode === "register" ? "注册中…" : "登录中…") : mode === "register" ? "注册并进入" : "登录"}
        </button>
      </form>
    </div>
  )
}
