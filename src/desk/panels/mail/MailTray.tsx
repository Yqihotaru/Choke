import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type Ref,
} from "react"

import {
  MAIL_RETENTION_DAYS,
  type MailAttachmentLine,
  type MailView,
} from "@choke/shared/mail"

import { HudIcon, type HudIconName } from "@/desk/hud/HudIcon"
import { HudTitle } from "@/desk/hud/HudPanel"
import {
  HudEmpty,
  HudReason,
  HudSection,
  HudStat,
  HudStats,
} from "@/desk/hud/HudParts"
import { flyRewards } from "@/desk/panels/quests/flyRewards"

import {
  KIND_LABEL,
  daysLeft,
  deleteBlocker,
  formatMailTime,
  useMail,
  type MailEnv,
} from "./useMail"
import "./mail-tray.css"

/** 附件的图标 */
const GIFT_ICON: Record<MailAttachmentLine["kind"], HudIconName> = {
  coins: "coin",
  essence: "essence",
  playerExp: "level",
  item: "gem",
  pack: "packs",
  card: "album",
}

type Filter = "all" | "unread" | "gift"

const FILTERS: readonly { id: Filter; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "unread", label: "未读" },
  { id: "gift", label: "有附件" },
]

const matches = (mail: MailView, filter: Filter) =>
  filter === "all" ? true : filter === "unread" ? !mail.read : mail.claimable

const num = (value: number) => value.toLocaleString("en-US")

/**
 * 邮件窗口（顶栏的邮件按钮打开）：左边一叠信，右边摊开读的那封。
 * 没有"一键领取"：附件要一封一封拆开收下，收下的东西飞进桌上的背包。
 */
export function MailTray({
  userId,
  ...env
}: Omit<MailEnv, "userId"> & { userId: string | null }) {
  if (!userId) {
    return (
      <>
        <HudTitle icon="mail" name="邮件" />
        <HudEmpty icon="lock" title="登录后才能收信">
          <p>用 osu! 或游客身份登录后，出征结算和奖励都会寄到这里。</p>
        </HudEmpty>
      </>
    )
  }
  return <Tray key={userId} userId={userId} {...env} />
}

function Tray({ userId, notify, onGranted }: MailEnv) {
  const mail = useMail({ userId, notify, onGranted })
  const { load, mails, selected, summary, busy, now, pinLimit } = mail
  const [filter, setFilter] = useState<Filter>("all")
  /** 刚拆开的那封（之前是未读）：封蜡裂开 */
  const [freshId, setFreshId] = useState<number | null>(null)
  const giftsRef = useRef<HTMLUListElement>(null)

  useEffect(() => {
    void load()
  }, [load])

  const shown = mails.filter((each) => matches(each, filter))
  const counts: Record<Filter, number> = {
    all: mails.length,
    unread: mails.filter((each) => !each.read).length,
    gift: mails.filter((each) => each.claimable).length,
  }

  const open = (each: MailView) => {
    if (!each.read) setFreshId(each.id)
    mail.select(each)
  }

  const claim = (each: MailView) => {
    const from = giftsRef.current?.getBoundingClientRect()
    void mail.claimOne(each, () => {
      if (from) flyRewards(from, each.lines)
    })
  }

  const status =
    summary.claimable > 0
      ? `${summary.claimable} 封附件待收`
      : summary.unread > 0
        ? `${summary.unread} 封未读`
        : undefined

  return (
    <>
      <HudTitle icon="mail" name="邮件" status={status} />
      <div className="mt">
        <aside className="mt-side">
          <HudStats>
            <HudStat icon="mail" label="未读">
              {summary.unread}
            </HudStat>
            <HudStat icon="box" label="附件待收" tone="pink">
              {summary.claimable}
            </HudStat>
            <HudStat icon="pin" label="置顶">
              {summary.pinned}
              <small>/{pinLimit}</small>
            </HudStat>
          </HudStats>

          <div
            className="hud-seg hud-seg--sm mt-filter"
            role="group"
            aria-label="筛选邮件"
          >
            {FILTERS.map((each) => (
              <button
                key={each.id}
                type="button"
                aria-pressed={filter === each.id}
                onClick={() => setFilter(each.id)}
              >
                {each.label}
                <small>{counts[each.id]}</small>
              </button>
            ))}
          </div>

          <MailList
            mail={mail}
            shown={shown}
            filter={filter}
            onOpen={open}
            onShowAll={() => setFilter("all")}
          />

          <p className="mt-foot">
            邮件保留 {MAIL_RETENTION_DAYS} 天；置顶的不过期（最多 {pinLimit}{" "}
            封）。带附件的信到期会自动收下。
          </p>
        </aside>

        {selected ? (
          <Letter
            key={selected.id}
            mail={selected}
            now={now}
            busy={busy}
            fresh={selected.id === freshId}
            pinned={summary.pinned}
            pinLimit={pinLimit}
            giftsRef={giftsRef}
            onClaim={() => claim(selected)}
            onPin={() => void mail.togglePin(selected)}
            onDelete={() => void mail.remove(selected)}
          />
        ) : (
          <section className="mt-read mt-read--empty">
            <HudEmpty
              icon="mail-open"
              title={mails.length > 0 ? "从左边挑一封信拆开" : "还没有邮件"}
            >
              <p>出征结算、系统奖励和补发的东西都会寄到这里。</p>
            </HudEmpty>
          </section>
        )}
      </div>
    </>
  )
}

/** 左边那一叠信 */
function MailList({
  mail,
  shown,
  filter,
  onOpen,
  onShowAll,
}: {
  mail: ReturnType<typeof useMail>
  shown: MailView[]
  filter: Filter
  onOpen: (mail: MailView) => void
  onShowAll: () => void
}) {
  const { data, loadError, selected, now, load } = mail
  if (loadError && !data) {
    return (
      <div className="mt-list mt-list--note">
        <HudReason tone="bad">{loadError}</HudReason>
        <button
          type="button"
          className="hud-btn hud-btn--sm"
          onClick={() => void load()}
        >
          <HudIcon name="refresh" /> 再取一次
        </button>
      </div>
    )
  }
  if (!data) {
    return (
      <div className="mt-list mt-list--note" role="status">
        正在取信……
      </div>
    )
  }
  if (shown.length === 0) {
    return (
      <div className="mt-list mt-list--note">
        {filter === "all" ? (
          "还没有信"
        ) : (
          <>
            {filter === "unread" ? "没有未读的信" : "没有待收的附件"}
            <button
              type="button"
              className="hud-btn hud-btn--sm hud-btn--ghost"
              onClick={onShowAll}
            >
              看全部
            </button>
          </>
        )}
      </div>
    )
  }
  return (
    <ul className="mt-list" aria-label="邮件列表">
      {shown.map((each, index) => {
        const left = daysLeft(each, now)
        const on = each.id === selected?.id
        return (
          <li
            key={each.id}
            style={{ "--i": Math.min(index, 10) } as CSSProperties}
          >
            <button
              type="button"
              className={`mt-row ${on ? "is-on" : ""} ${each.read ? "" : "is-unread"}`}
              aria-current={on || undefined}
              onClick={() => onOpen(each)}
              data-sfx="none"
            >
              <span className="mt-row__env" aria-hidden>
                <HudIcon name={each.read ? "mail-open" : "mail"} />
                {!each.read && <i className="mt-row__seal" />}
              </span>
              <span className="mt-row__text">
                <b>
                  {each.title}
                  {!each.read && <span className="sr-only">（未读）</span>}
                </b>
                <small>
                  <em>{KIND_LABEL[each.kind]}</em>
                  {formatMailTime(each.createdAt)}
                </small>
              </span>
              <span className="mt-row__side">
                {each.claimable && (
                  <span className="mt-row__gift" title="有附件没收">
                    <HudIcon name="box" />
                    <span className="sr-only">有附件没收</span>
                  </span>
                )}
                {each.pinned ? (
                  <span className="mt-row__pin" title="已置顶">
                    <HudIcon name="pin" />
                    <span className="sr-only">已置顶</span>
                  </span>
                ) : (
                  left !== null && (
                    <small className={left <= 3 ? "is-soon" : ""}>
                      {left} 天
                    </small>
                  )
                )}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** 摊开读的那一封 */
function Letter({
  mail,
  now,
  busy,
  fresh,
  pinned,
  pinLimit,
  giftsRef,
  onClaim,
  onPin,
  onDelete,
}: {
  mail: MailView
  now: number
  busy: boolean
  fresh: boolean
  pinned: number
  pinLimit: number
  giftsRef: Ref<HTMLUListElement>
  onClaim: () => void
  onPin: () => void
  onDelete: () => void
}) {
  const left = daysLeft(mail, now)
  const blocker = deleteBlocker(mail)
  const pinFull = !mail.pinned && pinned >= pinLimit

  return (
    <article className={`mt-read mt-letter ${fresh ? "is-fresh" : ""}`}>
      {fresh && <i className="mt-letter__seal" aria-hidden />}
      <header className="mt-letter__head">
        <span className="hud-chip hud-chip--pink">{KIND_LABEL[mail.kind]}</span>
        <h3>{mail.title}</h3>
        <p>
          {formatMailTime(mail.createdAt)}
          {mail.pinned ? (
            " · 已置顶，不会过期"
          ) : (
            <>
              {" · "}
              <span className={left !== null && left <= 3 ? "is-soon" : ""}>
                还剩 {left ?? 0} 天过期
              </span>
              {mail.claimable && "，到期会自动收下附件"}
            </>
          )}
        </p>
      </header>

      <div className="mt-letter__text">
        {mail.body || <span className="hud-faint">（这封信没有正文）</span>}
      </div>

      {mail.lines.length > 0 && (
        <div className="mt-gifts-wrap">
          <HudSection
            icon="box"
            title="附件"
            aside={
              mail.claimed ? (
                <span className="mt-done">
                  <HudIcon name="check" /> 已收下
                </span>
              ) : (
                `${mail.lines.length} 样`
              )
            }
          />
          <ul
            ref={giftsRef}
            className={`mt-gifts ${mail.claimed ? "is-claimed" : ""}`}
          >
            {mail.lines.map((line, index) => (
              <li
                key={`${line.kind}-${line.label}-${index}`}
                title={line.label}
              >
                <span className="mt-gift__icon" data-kind={line.kind}>
                  <HudIcon name={GIFT_ICON[line.kind]} />
                </span>
                <span className="mt-gift__label">
                  {line.foil ? `${line.label}（闪）` : line.label}
                </span>
                <b>×{num(line.count)}</b>
              </li>
            ))}
          </ul>
        </div>
      )}

      <footer className="mt-letter__actions">
        {mail.claimable && (
          <button
            type="button"
            className="hud-btn hud-btn--primary hud-btn--lg"
            onClick={onClaim}
            disabled={busy}
            data-sfx="none"
          >
            <HudIcon name="box" /> 收下附件
          </button>
        )}
        <button
          type="button"
          className="hud-btn"
          onClick={onPin}
          disabled={busy || pinFull}
          data-sfx="none"
        >
          <HudIcon name="pin" /> {mail.pinned ? "取消置顶" : "置顶"}
        </button>
        <button
          type="button"
          className="hud-btn hud-btn--ghost mt-delete"
          onClick={onDelete}
          disabled={busy || blocker !== null}
          data-sfx="none"
        >
          <HudIcon name="trash" /> 删除
        </button>
        {(blocker || pinFull) && (
          <HudReason>
            {pinFull ? `置顶已满 ${pinLimit} 封，先取消一封再置顶` : blocker}
          </HudReason>
        )}
      </footer>
    </article>
  )
}
