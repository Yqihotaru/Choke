// 开发窗口里的报错归因：日志原样显示，在报错块后面补一行「*此报错可能是因为：…」。
// 规则来自这个项目里真实出现过的报错（Vite 代理、数据库启动与迁移、端口占用、依赖缺失）。
// 新遇到值得提示的报错，往 HINTS 里加一条即可。

const ANSI = /\x1b\[[0-9;]*m/g

/**
 * on: 只在这些来源（API / WEB）的输出里匹配
 * test(text, ctx): text 是去掉颜色码的一行；ctx.proxy 表示刚刚出现过 Vite 代理报错
 */
export const HINTS = [
  {
    id: "proxy-refused",
    on: ["WEB"],
    test: (text, ctx) => ctx.proxy && /ECONNREFUSED/.test(text),
    why: "API 没有在监听。多半是 API 正在重启（改了 apps/api 下的文件，tsx watch 会自动重启），几秒后自动恢复；一直这样就去看 API 的日志，是不是启动失败或崩溃了。",
  },
  {
    id: "proxy-reset",
    on: ["WEB"],
    test: (text, ctx) => ctx.proxy && /ECONNRESET|socket hang up/.test(text),
    why: "API 在处理这个请求时重启或崩溃了，连接被掐断。通常再试一次就好。",
  },
  {
    id: "web-import",
    on: ["WEB"],
    test: (text) => /Failed to resolve import/.test(text),
    why: "缺少依赖，或者 import 的路径写错了。缺包的话先运行 pnpm install。",
  },
  {
    id: "module-missing",
    on: ["API", "WEB"],
    test: (text) => /ERR_MODULE_NOT_FOUND|Cannot find module/.test(text),
    why: "依赖没装全，常见于刚切换分支或拉了新的 package.json。运行 pnpm install 后再试。",
  },
  {
    id: "port-in-use",
    on: ["API", "WEB"],
    test: (text) => /EADDRINUSE|Port \d+ is already in use/.test(text),
    why: "端口被占用，上一次启动的窗口或进程可能还在。先运行 stop-choke.bat 再重新启动。",
  },
  {
    id: "db-starting",
    on: ["API"],
    test: (text) => /the database system is (starting up|in recovery mode)/.test(text),
    why: "数据库还在启动或崩溃恢复（上次没有正常关闭才会这样）。它就绪后会自动恢复，不用处理。",
  },
  {
    id: "db-refused",
    on: ["API"],
    test: (text) => /ECONNREFUSED\s+(127\.0\.0\.1|::1|localhost)/.test(text),
    why: "连不上数据库：它没有在运行（被停掉或崩溃了）。关掉这个窗口再重新启动，会自动把它拉起来。",
  },
  {
    id: "db-schema",
    on: ["API"],
    test: (text) => /(relation|column) ".+" (of relation ".+" )?does not exist/.test(text),
    why: "数据库结构落后于代码，有新的迁移还没执行。API 启动时会自动跑迁移，重启一次 API 试试；还不行就检查 apps/api/migrations 里最新的 SQL 有没有写错。",
  },
  {
    id: "db-auth",
    on: ["API"],
    test: (text) => /role ".*" does not exist|password authentication failed/.test(text),
    why: ".env 里 DATABASE_URL 的账号或密码不对。",
  },
  {
    id: "db-duplicate",
    on: ["API"],
    test: (text) => /duplicate key value violates unique constraint/.test(text),
    why: "往有唯一约束的表里重复写入了同一条记录，多半是重复点击、并发请求，或者留有测试数据。",
  },
]

/**
 * 每个来源一个 hinter。`before` 在每行输出前调用，`after` 在输出后调用；
 * 提示等到报错块结束（遇到下一行不缩进的内容，或安静 400ms）再输出，这样不会插在堆栈中间。
 */
export function createHinter(name, say) {
  let pending = null
  let timer = null
  let proxySeenAt = 0
  let last = { id: "", at: 0 }

  const flush = () => {
    clearTimeout(timer)
    if (!pending) return
    const hint = pending
    pending = null
    // 同一个原因 10 秒内连续出现（比如一口气几个请求都被拒），后面的只简短带过
    const repeat = last.id === hint.id && Date.now() - last.at < 10_000
    last = { id: hint.id, at: Date.now() }
    say(repeat ? "此报错原因同上" : `此报错可能是因为：${hint.why}`)
  }

  return {
    before(raw) {
      if (pending && !/^\s/.test(raw.replace(ANSI, ""))) flush()
    },
    after(raw) {
      const text = raw.replace(ANSI, "")
      if (/http proxy error|ws proxy error/.test(text)) proxySeenAt = Date.now()
      if (pending) return
      const ctx = { proxy: Date.now() - proxySeenAt < 2000 }
      const hint = HINTS.find((item) => item.on.includes(name) && item.test(text, ctx))
      if (!hint) return
      pending = hint
      clearTimeout(timer)
      timer = setTimeout(flush, 400)
    },
  }
}
