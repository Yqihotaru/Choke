import { useCallback, useEffect, useState, type FormEvent } from "react"

import {
  CHAT_MUTE_MAX_MINUTES,
  REPORT_NOTE_MAX,
  type ChatCardSnapshot,
  type ChatUserBrief,
  type ReportContextLine,
  type ReportEvidenceLine,
  type ReportView,
} from "@choke/shared/chat"
import { chatPlainText } from "@choke/shared/chat-faces"

import { ApiError } from "@/desk/session/api"
import { cardLinkLabel } from "@/flat/chat/CardLink"
import { getLocale } from "@/i18n/locale"

import {
  dismissReport,
  fetchMutes,
  fetchReportContext,
  fetchReports,
  muteUser,
  resolveReport,
  unmuteUser,
  type MuteRow,
  type ReportPage,
  type ReportStatusFilter,
} from "./api"

const errorText = (reason: unknown) =>
  reason instanceof ApiError ? reason.message : "操作失败，请稍后再试"

function formatTime(iso: string): string {
  const date = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getMonth() + 1}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

const who = (user: ChatUserBrief) => (user.publicId ? `${user.username} #${user.publicId}` : user.username)

const MUTE_PRESETS = [
  { minutes: 10, label: "10 分钟" },
  { minutes: 60, label: "1 小时" },
  { minutes: 60 * 24, label: "1 天" },
  { minutes: 60 * 24 * 7, label: "7 天" },
  { minutes: 60 * 24 * 30, label: "30 天" },
].filter((preset) => preset.minutes <= CHAT_MUTE_MAX_MINUTES)

const STATUS_TABS: { id: ReportStatusFilter; label: string }[] = [
  { id: "open", label: "待处理" },
  { id: "actioned", label: "已处理" },
  { id: "dismissed", label: "已驳回" },
  { id: "all", label: "全部" },
]

const KIND_LABEL = { channel: "频道消息", dm: "私聊", player: "玩家" } as const
const STATUS_LABEL = { open: "待处理", dismissed: "已驳回", actioned: "已处理" } as const

function actionText(action: string | null): string {
  if (!action || action === "dismiss") return "驳回"
  return action
    .split(",")
    .map((part) => {
      if (part === "delete") return "删除消息"
      if (part.startsWith("mute:")) return `禁言 ${formatMinutes(Number(part.slice(5)))}`
      return part
    })
    .join("、")
}

function formatMinutes(minutes: number): string {
  if (minutes % 1440 === 0) return `${minutes / 1440} 天`
  if (minutes % 60 === 0) return `${minutes / 60} 小时`
  return `${minutes} 分钟`
}

const cardText = (card: ChatCardSnapshot) => cardLinkLabel(card, getLocale())

type Line = ReportEvidenceLine | ReportContextLine

function Lines({ lines }: { lines: Line[] }) {
  return (
    <ol className="admin-evidence">
      {lines.map((line) => (
        <li
          key={line.id}
          className={line.reported ? "is-reported" : undefined}
          data-deleted={"deleted" in line && line.deleted ? "" : undefined}
        >
          <span className="admin-evidence__meta">
            <b>{line.sender.username}</b>
            <time dateTime={line.createdAt}>{formatTime(line.createdAt)}</time>
            {line.reported && <em className="admin-flag">被举报</em>}
            {"deleted" in line && line.deleted && <em className="admin-flag admin-flag--dim">已删除</em>}
          </span>
          {line.body && <span className="admin-evidence__body">{chatPlainText(line.body)}</span>}
          {line.card && <span className="admin-evidence__card">[卡片] {cardText(line.card)}</span>}
        </li>
      ))}
    </ol>
  )
}

function MuteChoice({
  value,
  onChange,
  noneLabel,
}: {
  value: number
  onChange: (minutes: number) => void
  noneLabel?: string
}) {
  return (
    <select value={value} onChange={(event) => onChange(Number(event.target.value))}>
      {noneLabel && <option value={0}>{noneLabel}</option>}
      {MUTE_PRESETS.map((preset) => (
        <option key={preset.minutes} value={preset.minutes}>
          {preset.label}
        </option>
      ))}
    </select>
  )
}

function DismissForm({
  report,
  onDone,
  onCancel,
}: {
  report: ReportView
  onDone: (message: string) => void
  onCancel: () => void
}) {
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError("")
    try {
      const { handled } = await dismissReport(report.id, note.trim())
      onDone(`已驳回 ${handled} 条举报，举报人会收到「暂未发现违规」的站内信`)
    } catch (reason) {
      setError(errorText(reason))
      setBusy(false)
    }
  }

  return (
    <form className="admin-form admin-action" onSubmit={submit}>
      <fieldset className="admin-form" disabled={busy}>
        <div className="admin-field">
          <span className="bk-label">备注（只有管理员看得到，选填）</span>
          <input value={note} maxLength={REPORT_NOTE_MAX} onChange={(event) => setNote(event.target.value)} />
        </div>
        <p className="bk-note">驳回后同一条消息上其他人的举报会一起关闭；被举报的人不会收到任何通知。</p>
        {error && <p className="admin-msg is-error">{error}</p>}
        <div className="admin-row">
          <button type="submit" className="bk-btn bk-btn--main bk-btn--sm">
            确认驳回
          </button>
          <button type="button" className="bk-btn bk-btn--ghost bk-btn--sm" onClick={onCancel}>
            取消
          </button>
        </div>
      </fieldset>
    </form>
  )
}

function ResolveForm({
  report,
  onDone,
  onCancel,
}: {
  report: ReportView
  onDone: (message: string) => void
  onCancel: () => void
}) {
  const canDelete = report.kind === "channel" && report.messageId !== null && !report.messageDeleted
  const [deleteMessage, setDeleteMessage] = useState(canDelete)
  const [muteMinutes, setMuteMinutes] = useState(0)
  const [muteReason, setMuteReason] = useState("")
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const nothing = !deleteMessage && muteMinutes === 0

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (nothing) return
    setBusy(true)
    setError("")
    try {
      const { handled, action } = await resolveReport(report.id, {
        deleteMessage,
        ...(muteMinutes > 0 ? { muteMinutes } : {}),
        muteReason: muteReason.trim(),
        note: note.trim(),
      })
      onDone(`已处理 ${handled} 条举报（${actionText(action)}），相关玩家已收到站内信`)
    } catch (reason) {
      setError(errorText(reason))
      setBusy(false)
    }
  }

  return (
    <form className="admin-form admin-action" onSubmit={submit}>
      <fieldset className="admin-form" disabled={busy}>
        <label className="admin-check">
          <input
            type="checkbox"
            checked={deleteMessage}
            disabled={!canDelete}
            onChange={(event) => setDeleteMessage(event.target.checked)}
          />
          删除这条消息
          {!canDelete && (
            <span className="bk-note">
              {report.messageDeleted ? "（已经删除了）" : "（只有频道消息能删除）"}
            </span>
          )}
        </label>
        <div className="admin-field">
          <span className="bk-label">禁言 {report.target.username}</span>
          <MuteChoice value={muteMinutes} onChange={setMuteMinutes} noneLabel="不禁言" />
          {muteMinutes > 0 && (
            <input
              value={muteReason}
              maxLength={200}
              placeholder="禁言原因（选填，默认写「被举报：理由」）"
              onChange={(event) => setMuteReason(event.target.value)}
            />
          )}
        </div>
        <div className="admin-field">
          <span className="bk-label">备注（只有管理员看得到，选填）</span>
          <input value={note} maxLength={REPORT_NOTE_MAX} onChange={(event) => setNote(event.target.value)} />
        </div>
        <p className="bk-note">
          举报人会收到「已处理」的站内信（不写具体处罚）；被处理的人会收到处理通知并说明原因，不会知道是谁举报的。
        </p>
        {error && <p className="admin-msg is-error">{error}</p>}
        <div className="admin-row">
          <button type="submit" className="bk-btn bk-btn--main bk-btn--sm" disabled={nothing}>
            确认处理
          </button>
          <button type="button" className="bk-btn bk-btn--ghost bk-btn--sm" onClick={onCancel}>
            取消
          </button>
        </div>
      </fieldset>
    </form>
  )
}

type Panel = "dismiss" | "resolve" | null
interface ContextState {
  lines: ReportContextLine[] | null
  error: string
  loading: boolean
}

function ReportItem({ report, onHandled }: { report: ReportView; onHandled: (message: string) => void }) {
  const [panel, setPanel] = useState<Panel>(null)
  const [context, setContext] = useState<ContextState | null>(null)
  const open = report.status === "open"

  const expand = async () => {
    setContext({ lines: null, error: "", loading: true })
    try {
      const { lines } = await fetchReportContext(report.id)
      setContext({ lines, error: "", loading: false })
    } catch (reason) {
      setContext({ lines: null, error: errorText(reason), loading: false })
    }
  }

  const shownLines: Line[] = context?.lines ?? report.evidence
  const renamed = report.target.username !== report.targetNameAtReport

  return (
    <article className="admin-report" data-status={report.status}>
      <header className="admin-report__head">
        <strong>#{report.id}</strong>
        <span className="admin-flag">
          {KIND_LABEL[report.kind]}
          {report.channel ? ` · #${report.channel}` : ""}
        </span>
        <span className="admin-flag">{report.reasonLabel}</span>
        {report.messageDeleted && <span className="admin-flag admin-flag--dim">消息已删除</span>}
        <span className="admin-report__time bk-note">{formatTime(report.createdAt)}</span>
      </header>

      <p className="admin-report__who">
        <span>
          <span className="bk-note">举报人 </span>
          {who(report.reporter)}
        </span>
        <span aria-hidden>→</span>
        <span>
          <span className="bk-note">被举报 </span>
          <b>{who(report.target)}</b>
          {renamed && <span className="bk-note">（举报时叫 {report.targetNameAtReport}）</span>}
        </span>
        <span className={report.targetReportCount > 2 ? "admin-flag admin-flag--hot" : "admin-flag admin-flag--dim"}>
          累计被举报 {report.targetReportCount} 次
        </span>
      </p>

      {report.note && <p className="admin-report__note">举报说明：{report.note}</p>}

      {shownLines.length > 0 ? (
        <Lines lines={shownLines} />
      ) : (
        <p className="bk-note">{report.kind === "player" ? "玩家举报没有消息证据，只有上面的理由和说明。" : "没有存下证据。"}</p>
      )}
      {context?.error && <p className="admin-msg is-error">{context.error}</p>}

      {open ? (
        panel === null ? (
          <div className="admin-row admin-report__actions">
            {report.messageId !== null &&
              (context?.lines ? (
                <button type="button" className="bk-btn bk-btn--ghost bk-btn--sm" onClick={() => setContext(null)}>
                  收起上下文
                </button>
              ) : (
                <button
                  type="button"
                  className="bk-btn bk-btn--ghost bk-btn--sm"
                  disabled={context?.loading}
                  onClick={() => void expand()}
                >
                  {context?.loading ? "加载中…" : "展开更多上下文"}
                </button>
              ))}
            <span className="admin-row__fill" />
            <button type="button" className="bk-btn bk-btn--ghost bk-btn--sm" onClick={() => setPanel("dismiss")}>
              驳回
            </button>
            <button type="button" className="bk-btn bk-btn--main bk-btn--sm" onClick={() => setPanel("resolve")}>
              处理…
            </button>
          </div>
        ) : panel === "dismiss" ? (
          <DismissForm report={report} onDone={onHandled} onCancel={() => setPanel(null)} />
        ) : (
          <ResolveForm report={report} onDone={onHandled} onCancel={() => setPanel(null)} />
        )
      ) : (
        <p className="admin-report__result bk-note">
          {STATUS_LABEL[report.status]}
          {report.status === "actioned" ? `：${actionText(report.action)}` : ""}
          {report.handledAt ? ` · ${formatTime(report.handledAt)}` : ""}
          {report.handledNote ? ` · 备注：${report.handledNote}` : ""}
        </p>
      )}
    </article>
  )
}

function Reports() {
  const [status, setStatus] = useState<ReportStatusFilter>("open")
  const [page, setPage] = useState(1)
  const [version, setVersion] = useState(0)
  const [result, setResult] = useState<{ key: string; data: ReportPage | null } | null>(null)
  const [message, setMessage] = useState("")
  const key = `${status}|${page}|${version}`

  useEffect(() => {
    const controller = new AbortController()
    fetchReports(status, page, controller.signal).then(
      (data) => setResult({ key, data }),
      () => {
        if (!controller.signal.aborted) setResult({ key, data: null })
      },
    )
    return () => controller.abort()
  }, [status, page, key])

  const loading = result?.key !== key
  const data = result?.key === key ? result.data : null
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1
  const openCount = data?.open ?? (result?.data?.open ?? 0)

  const pick = (next: ReportStatusFilter) => {
    setStatus(next)
    setPage(1)
  }
  const handled = (text: string) => {
    setMessage(text)
    setVersion((v) => v + 1)
  }

  return (
    <section className="admin-card admin-card--wide">
      <h2>聊天举报</h2>
      <div className="admin-tabs" role="group" aria-label="举报状态">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className="bk-chip"
            aria-pressed={status === tab.id}
            onClick={() => pick(tab.id)}
          >
            {tab.label}
            {tab.id === "open" && openCount > 0 ? ` (${openCount})` : ""}
          </button>
        ))}
      </div>

      {message && (
        <p className="admin-msg is-ok" role="status">
          {message}
        </p>
      )}

      {loading && <p className="bk-note admin-history__empty">加载中…</p>}
      {!loading && data === null && (
        <p className="admin-msg is-error">
          加载失败。
          <button type="button" className="bk-btn bk-btn--ghost bk-btn--sm" onClick={() => setVersion((v) => v + 1)}>
            重试
          </button>
        </p>
      )}
      {data && data.reports.length === 0 && (
        <p className="bk-note admin-history__empty">{status === "open" ? "没有待处理的举报。" : "这里还没有记录。"}</p>
      )}
      {data && data.reports.length > 0 && (
        <div className="admin-reports">
          {data.reports.map((report) => (
            <ReportItem key={report.id} report={report} onHandled={handled} />
          ))}
        </div>
      )}

      {data && pages > 1 && (
        <div className="admin-row admin-pager">
          <button type="button" className="bk-btn bk-btn--ghost bk-btn--sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            上一页
          </button>
          <span className="bk-note">
            {page} / {pages}（共 {data.total} 条）
          </span>
          <button
            type="button"
            className="bk-btn bk-btn--ghost bk-btn--sm"
            disabled={page >= pages}
            onClick={() => setPage(page + 1)}
          >
            下一页
          </button>
        </div>
      )}
    </section>
  )
}

function Mutes() {
  const [version, setVersion] = useState(0)
  const [result, setResult] = useState<{ version: number; mutes: MuteRow[] | null } | null>(null)
  const [publicId, setPublicId] = useState("")
  const [minutes, setMinutes] = useState(MUTE_PRESETS[2]?.minutes ?? 60)
  const [reason, setReason] = useState("")
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    fetchMutes(controller.signal).then(
      ({ mutes }) => setResult({ version, mutes }),
      () => {
        if (!controller.signal.aborted) setResult({ version, mutes: null })
      },
    )
    return () => controller.abort()
  }, [version])

  const reload = useCallback(() => setVersion((v) => v + 1), [])
  const mutes = result?.version === version ? result.mutes : null
  const loading = result?.version !== version

  const mute = async (event: FormEvent) => {
    event.preventDefault()
    const id = Number(publicId.trim().replace(/^#/, ""))
    if (!Number.isInteger(id) || id <= 0) {
      setMessage({ ok: false, text: "请输入玩家编号（数字，不带 #）" })
      return
    }
    setBusy(true)
    try {
      const { until } = await muteUser(id, minutes, reason.trim())
      setMessage({ ok: true, text: `已禁言，到 ${formatTime(until)} 解除` })
      setPublicId("")
      setReason("")
      reload()
    } catch (error) {
      setMessage({ ok: false, text: errorText(error) })
    } finally {
      setBusy(false)
    }
  }

  const unmute = async (row: MuteRow) => {
    if (!row.user) return
    try {
      await unmuteUser(row.user.publicId)
      setMessage({ ok: true, text: `已解除 ${row.user.username} 的禁言` })
      reload()
    } catch (error) {
      setMessage({ ok: false, text: errorText(error) })
    }
  }

  return (
    <div className="admin-grid">
      <section className="admin-card">
        <h2>当前禁言名单</h2>
        {loading && <p className="bk-note admin-history__empty">加载中…</p>}
        {!loading && mutes === null && <p className="admin-msg is-error">加载失败，请稍后重试。</p>}
        {mutes && mutes.length === 0 && <p className="bk-note admin-history__empty">现在没有人被禁言。</p>}
        {mutes && mutes.length > 0 && (
          <ul className="admin-history">
            {mutes.map((row, index) => (
              <li key={`${row.user?.publicId ?? "x"}-${index}`}>
                <div className="admin-history__top">
                  <strong>{row.user ? `${row.user.username} #${row.user.publicId}` : "已注销的玩家"}</strong>
                  <span className="bk-note">到 {formatTime(row.until)}</span>
                </div>
                <span className="bk-note">
                  {row.mutedBy ? `${row.mutedBy} 禁言` : "系统禁言"}
                  {row.reason ? ` · ${row.reason}` : ""}
                </span>
                {row.user && (
                  <div className="admin-row">
                    <button type="button" className="bk-btn bk-btn--ghost bk-btn--sm" onClick={() => void unmute(row)}>
                      解除禁言
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="admin-card">
        <h2>直接禁言</h2>
        <form className="admin-form" onSubmit={mute}>
          <fieldset className="admin-form" disabled={busy}>
            <div className="admin-field">
              <span className="bk-label">玩家编号</span>
              <input
                value={publicId}
                inputMode="numeric"
                placeholder="例如 1024"
                onChange={(event) => setPublicId(event.target.value)}
              />
            </div>
            <div className="admin-field">
              <span className="bk-label">时长</span>
              <MuteChoice value={minutes} onChange={setMinutes} />
            </div>
            <div className="admin-field">
              <span className="bk-label">原因（选填）</span>
              <input value={reason} maxLength={200} onChange={(event) => setReason(event.target.value)} />
            </div>
            <div className="admin-row">
              <button type="submit" className="bk-btn bk-btn--main bk-btn--sm" disabled={!publicId.trim()}>
                禁言
              </button>
            </div>
          </fieldset>
        </form>
        <p className="bk-note">不经过举报的直接禁言不会给对方发站内信，对方只会在聊天里看到被禁言的提示。</p>
        {message && (
          <p className={message.ok ? "admin-msg is-ok" : "admin-msg is-error"} role="status">
            {message.text}
          </p>
        )}
      </section>
    </div>
  )
}

export function ChatModeration({ view }: { view: "reports" | "mutes" }) {
  return view === "reports" ? <Reports /> : <Mutes />
}
