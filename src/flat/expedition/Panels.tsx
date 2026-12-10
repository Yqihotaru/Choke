import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react"

import { RewardChips, rewardLines } from "@/flat/ui/Rewards"
import { speakerName } from "@/i18n/labels"
import { useT } from "@/i18n/messages"
import type {
  ExpeditionEventView,
  ExpeditionStoryView,
} from "@choke/shared/expedition/view"

import {
  loadProgress,
  saveProgress,
  SPEAKER_ROLE,
  useChatKeys,
  useReveal,
  type ChatItem,
} from "./GroupChat"

/** 群聊里正在进行的一段：实时消息、底部回复区、推进 */
export interface ChatSession {
  live: ChatItem[]
  footer: ReactNode
  /** 点一下出一条；不在等待推进时什么也不做 */
  advance: () => void
  /** 正在等玩家点下一条（没看完、也没卡在选项上） */
  waiting: boolean
  /** 这一段需要玩家回应（有选项还没选 / 等待「继续」） */
  needsYou: boolean
}

type StoryLine = ExpeditionStoryView["lines"][number]

/** 读回已读进度并校验：选项越界的丢掉；露出的条数不越过第一组还没选的选项 */
function restoreProgress(
  runId: number | undefined,
  story: ExpeditionStoryView,
  menuIndexAt: number[]
) {
  const lines: StoryLine[] = story.lines
  const menuLines = lines.flatMap((line, index) =>
    "choice" in line ? [{ index, size: line.choice.length }] : []
  )
  const saved = runId === undefined ? null : loadProgress(runId, story.nodeId)
  const choices: (number | undefined)[] = menuLines.map(({ size }, menu) => {
    const value = saved?.choices[menu]
    return typeof value === "number" &&
      Number.isInteger(value) &&
      value >= 0 &&
      value < size
      ? value
      : undefined
  })
  // 至少露出第 1 条（空剧情就是 0 条）
  let shown = Math.min(
    lines.length,
    saved ? Math.max(1, Math.floor(saved.shown)) : 1
  )
  for (let index = 0; index < shown; index++) {
    if (
      "choice" in lines[index]! &&
      choices[menuIndexAt[index]!] === undefined
    ) {
      shown = index + 1
      break
    }
  }
  // 还没露出来的选项不算已选
  menuLines.forEach(({ index }, menu) => {
    if (index >= shown) choices[menu] = undefined
  })
  return { shown, choices }
}

/** 剧情：玩家点一下出一条；遇到选项停下，底部快捷回复作答；全部看完点「继续」提交 */
export function useStorySession({
  runId,
  story,
  busy,
  onDone,
}: {
  /** 有就按 runId:nodeId 记住已读进度（sessionStorage） */
  runId?: number
  story: ExpeditionStoryView
  busy: boolean
  onDone: (choices: number[], transcript: ChatItem[]) => void
}): ChatSession {
  const t = useT()
  const lines = story.lines
  /** 第 i 行之前有几组选项 = 这一行是第几组 */
  const menuIndexAt = useMemo(() => {
    let count = 0
    return lines.map((line) => ("choice" in line ? count++ : count))
  }, [lines])
  const [initial] = useState(() => restoreProgress(runId, story, menuIndexAt))
  const [choices, setChoices] = useState<(number | undefined)[]>(
    initial.choices
  )

  const blockedAt = useCallback(
    (shown: number) => {
      const line = lines[shown - 1]
      return Boolean(
        line &&
        "choice" in line &&
        choices[menuIndexAt[shown - 1]!] === undefined
      )
    },
    [choices, lines, menuIndexAt]
  )
  const { shown, blocked, done, waiting, advance, setShown } = useReveal(
    lines.length,
    blockedAt,
    initial.shown
  )

  useEffect(() => {
    if (runId !== undefined)
      saveProgress(runId, story.nodeId, {
        shown,
        choices: choices.map((value) => value ?? null),
      })
  }, [runId, story.nodeId, shown, choices])

  const live = useMemo(() => {
    const list: ChatItem[] = [{ kind: "divider", text: story.title }]
    const joined = new Set<string>()
    const join = (speaker: string) => {
      if (SPEAKER_ROLE[speaker] !== "boss" || joined.has(speaker)) return
      joined.add(speaker)
      list.push({
        kind: "system",
        text: t("chat.joined", { name: speakerName(speaker, t) }),
        tone: "warn",
      })
    }
    lines.slice(0, shown).forEach((line, index) => {
      if ("choice" in line) {
        const picked = choices[menuIndexAt[index]!]
        if (picked !== undefined)
          list.push({ kind: "me", text: line.choice[picked]!.text })
        return
      }
      if (line.speaker) {
        join(line.speaker)
        list.push({ kind: "msg", speaker: line.speaker, text: line.text })
      } else {
        list.push({ kind: "system", text: line.text })
      }
    })
    return list
  }, [choices, lines, menuIndexAt, shown, story.title, t])

  const pendingMenu = blocked ? lines[shown - 1] : undefined
  const pick = (optionIndex: number) => {
    if (busy) return
    const at = menuIndexAt[shown - 1]!
    setChoices((current) =>
      current.map((value, index) => (index === at ? optionIndex : value))
    )
  }
  /** 一口气露到下一组选项（或结尾） */
  const nextMenu = lines.findIndex(
    (line, index) => index >= shown && "choice" in line
  )
  const skipAll = () => {
    if (waiting) setShown(nextMenu === -1 ? lines.length : nextMenu + 1)
  }
  const submit = () => {
    if (busy || !done) return
    // 每组选项都答完才提交；末行就是选项时，未作答的 undefined 不能被序列化成 null 发给服务端
    const picked = choices.filter((c): c is number => typeof c === "number")
    if (picked.length !== choices.length) return
    onDone(picked, live)
  }

  useChatKeys((event) => {
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault()
      if (done) submit()
      else advance()
      return
    }
    const digit = Number(event.key)
    if (
      pendingMenu &&
      "choice" in pendingMenu &&
      Number.isInteger(digit) &&
      digit >= 1 &&
      digit <= pendingMenu.choice.length
    ) {
      pick(digit - 1)
    }
  })

  const footer =
    pendingMenu && "choice" in pendingMenu ? (
      <div className="xp-chat__replies">
        <span className="xp-chat__replies-label">{t("chat.yourReply")}</span>
        {pendingMenu.choice.map((option, optionIndex) => (
          <button
            key={optionIndex}
            type="button"
            className="xp-reply"
            style={{ animationDelay: `${optionIndex * 70}ms` }}
            disabled={busy}
            onClick={() => pick(optionIndex)}
          >
            <kbd>{optionIndex + 1}</kbd>
            <span>{option.text}</span>
          </button>
        ))}
      </div>
    ) : done ? (
      <button
        type="button"
        className="bk-btn bk-btn--main xp-chat__go"
        disabled={busy}
        onClick={submit}
      >
        {t("chat.continue")} <kbd>⏎</kbd>
      </button>
    ) : (
      <div className="xp-chat__advance-bar">
        <button
          type="button"
          className="xp-chat__next"
          aria-label={t("chat.nextAria", { a: shown, b: lines.length })}
          onClick={advance}
        >
          <span>{t("chat.next")}</span>
          <kbd>Space</kbd>
          <small>
            {shown} / {lines.length}
          </small>
        </button>
        <button type="button" className="xp-chat__skip" onClick={skipAll}>
          {nextMenu !== -1 ? t("chat.skipToChoice") : t("chat.showAll")}
        </button>
      </div>
    )

  return { live, footer, advance, waiting, needsYou: blocked || done }
}

/** 事件：正文作为系统消息，选项作为带效果标签的快捷回复；选好后「确认发送」 */
export function useEventSession({
  event,
  busy,
  teamMaxHp,
  onPick,
}: {
  event: ExpeditionEventView
  busy: boolean
  teamMaxHp?: number
  onPick: (choice: number, transcript: ChatItem[]) => void
}): ChatSession {
  const t = useT()
  const [selected, setSelected] = useState<number | null>(null)

  // 事件只有一段正文：进来直接完整显示正文和选项，不再等
  const live: ChatItem[] = [
    { kind: "divider", text: event.title },
    { kind: "system", text: event.text },
  ]
  if (selected !== null)
    live.push({ kind: "me", text: event.options[selected]!.text })

  const send = () => {
    if (selected !== null && !busy) onPick(selected, live)
  }

  useChatKeys((keyEvent) => {
    if (busy) {
      // 发送中：选项按钮已禁用，数字 / 回车也不改选、不重发
      if (keyEvent.key === " " || keyEvent.key === "Enter")
        keyEvent.preventDefault()
      return
    }
    const digit = Number(keyEvent.key)
    if (
      Number.isInteger(digit) &&
      digit >= 1 &&
      digit <= event.options.length
    ) {
      setSelected(digit - 1)
    } else if (keyEvent.key === "Enter" && selected !== null) {
      keyEvent.preventDefault()
      send()
    } else if (keyEvent.key === " ") {
      // 事件没有可推进的消息；空格不误发选项，只拦住页面滚动
      keyEvent.preventDefault()
    }
  })

  const footer = (
    <div className="xp-chat__replies">
      <span className="xp-chat__replies-label">{t("chat.yourChoice")}</span>
      {event.options.map((option, index) => (
        <button
          key={index}
          type="button"
          className="xp-reply xp-reply--event"
          style={{ animationDelay: `${index * 70}ms` }}
          data-on={selected === index}
          disabled={busy}
          onClick={() => setSelected(index)}
        >
          <kbd>{index + 1}</kbd>
          <span className="xp-reply__body">
            <span>{option.text}</span>
            <span className="xp-choice__effects">
              {option.threat ? (
                <span
                  className={`xp-chip ${option.threat > 0 ? "xp-chip--warn" : "xp-chip--good"}`}
                >
                  {t("chat.threat", {
                    v: `${option.threat > 0 ? "+" : ""}${option.threat}`,
                  })}
                </span>
              ) : null}
              {option.hpLossPct ? (
                <span className="xp-chip xp-chip--warn">
                  {t("chat.hpLoss", {
                    pct: Math.round(option.hpLossPct * 100),
                  })}
                  {teamMaxHp && teamMaxHp > 0
                    ? t("chat.hpLossAbs", {
                        hp: Math.max(
                          1,
                          Math.round(teamMaxHp * option.hpLossPct)
                        ).toLocaleString("en-US"),
                      })
                    : t("chat.hpTail")}
                </span>
              ) : null}
              {option.reward && (
                <RewardChips lines={rewardLines(option.reward)} />
              )}
              {!option.threat && !option.hpLossPct && !option.reward && (
                <span className="xp-chip">{t("chat.noEffect")}</span>
              )}
            </span>
          </span>
        </button>
      ))}
      <button
        type="button"
        className="bk-btn bk-btn--main xp-chat__go"
        disabled={busy || selected === null}
        onClick={send}
      >
        {selected === null ? t("chat.pickFirst") : t("chat.send")}
      </button>
    </div>
  )

  return { live, footer, advance: () => {}, waiting: false, needsYou: true }
}
