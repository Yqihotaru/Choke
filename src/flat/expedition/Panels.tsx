import { useCallback, useMemo, useState, type ReactNode } from "react"

import { RewardChips, rewardLines } from "@/flat/ui/Rewards"
import { speakerName } from "@/i18n/labels"
import { useT } from "@/i18n/messages"
import type { ExpeditionEventView, ExpeditionStoryView } from "@choke/shared/expedition/view"

import { SPEAKER_ROLE, useChatKeys, useReveal, type ChatItem } from "./GroupChat"

/** 群聊里正在进行的一段：实时消息、正在输入的人、底部回复区、跳过等待 */
export interface ChatSession {
  live: ChatItem[]
  typing: string | null
  footer: ReactNode
  skip: () => void
  /** 这一段需要玩家回应（有选项还没选 / 等待「继续」） */
  needsYou: boolean
}

/** 剧情：消息逐条流进群里；遇到选项停下，底部快捷回复作答；全部看完点「继续」提交 */
export function useStorySession({
  story,
  busy,
  onDone,
}: {
  story: ExpeditionStoryView
  busy: boolean
  onDone: (choices: number[], transcript: ChatItem[]) => void
}): ChatSession {
  const t = useT()
  const lines = story.lines
  const menus = lines.filter((line) => "choice" in line).length
  const [choices, setChoices] = useState<(number | undefined)[]>(() => Array.from({ length: menus }))
  /** 第 i 行之前有几组选项 = 这一行是第几组 */
  const menuIndexAt = useMemo(() => {
    let count = 0
    return lines.map((line) => ("choice" in line ? count++ : count))
  }, [lines])

  const speakerAt = useCallback(
    (index: number) => {
      const line = lines[index]
      return line && "text" in line ? line.speaker ?? null : null
    },
    [lines],
  )
  const blockedAt = useCallback(
    (shown: number) => {
      const line = lines[shown - 1]
      return Boolean(line && "choice" in line && choices[menuIndexAt[shown - 1]!] === undefined)
    },
    [choices, lines, menuIndexAt],
  )
  const { shown, typing, blocked, done, skip, setShown } = useReveal(lines.length, speakerAt, blockedAt)

  const live = useMemo(() => {
    const list: ChatItem[] = [{ kind: "divider", text: story.title }]
    const joined = new Set<string>()
    const join = (speaker: string) => {
      if (SPEAKER_ROLE[speaker] !== "boss" || joined.has(speaker)) return
      joined.add(speaker)
      list.push({ kind: "system", text: t("chat.joined", { name: speakerName(speaker, t) }), tone: "warn" })
    }
    lines.slice(0, shown).forEach((line, index) => {
      if ("choice" in line) {
        const picked = choices[menuIndexAt[index]!]
        if (picked !== undefined) list.push({ kind: "me", text: line.choice[picked]!.text })
        return
      }
      if (line.speaker) {
        join(line.speaker)
        list.push({ kind: "msg", speaker: line.speaker, text: line.text })
      } else {
        list.push({ kind: "system", text: line.text })
      }
    })
    if (typing) join(typing)
    return list
  }, [choices, lines, menuIndexAt, shown, story.title, typing, t])

  const pendingMenu = blocked ? lines[shown - 1] : undefined
  const pick = (optionIndex: number) => {
    if (busy) return
    const at = menuIndexAt[shown - 1]!
    setChoices((current) => current.map((value, index) => (index === at ? optionIndex : value)))
  }
  /** 一口气露到下一组选项（或结尾） */
  const skipAll = () => {
    const next = lines.findIndex((line, index) => index >= shown && "choice" in line)
    setShown(next === -1 ? lines.length : next + 1)
  }
  const submit = () => {
    if (!busy && done) onDone(choices as number[], live)
  }

  useChatKeys((event) => {
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault()
      if (done) submit()
      else skip()
      return
    }
    const digit = Number(event.key)
    if (pendingMenu && "choice" in pendingMenu && Number.isInteger(digit) && digit >= 1 && digit <= pendingMenu.choice.length) {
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
      <button type="button" className="bk-btn bk-btn--main xp-chat__go" disabled={busy} onClick={submit}>
        {t("chat.continue")} <kbd>⏎</kbd>
      </button>
    ) : (
      <button type="button" className="bk-btn xp-chat__go" onClick={skipAll}>
        {menus > 0 ? t("chat.skipToChoice") : t("chat.showAll")}
      </button>
    )

  return { live, typing, footer, skip, needsYou: blocked || done }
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
  const speakerAt = useCallback(() => null, [])
  const blockedAt = useCallback(() => false, [])
  const { shown, done, skip } = useReveal(1, speakerAt, blockedAt)

  const live: ChatItem[] = [{ kind: "divider", text: event.title }]
  if (shown > 0) live.push({ kind: "system", text: event.text })
  if (selected !== null) live.push({ kind: "me", text: event.options[selected]!.text })

  const send = () => {
    if (selected !== null && !busy) onPick(selected, live)
  }

  useChatKeys((keyEvent) => {
    const digit = Number(keyEvent.key)
    if (done && Number.isInteger(digit) && digit >= 1 && digit <= event.options.length) {
      setSelected(digit - 1)
    } else if (keyEvent.key === "Enter" && selected !== null) {
      keyEvent.preventDefault()
      send()
    } else if (keyEvent.key === " ") {
      keyEvent.preventDefault()
      skip()
    }
  })

  const footer = done && (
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
                <span className={`xp-chip${option.threat > 0 ? " xp-chip--warn" : " xp-chip--good"}`}>
                  {t("chat.threat", { v: `${option.threat > 0 ? "+" : ""}${option.threat}` })}
                </span>
              ) : null}
              {option.hpLossPct ? (
                <span className="xp-chip xp-chip--warn">
                  {t("chat.hpLoss", { pct: Math.round(option.hpLossPct * 100) })}
                  {teamMaxHp && teamMaxHp > 0
                    ? t("chat.hpLossAbs", { hp: Math.max(1, Math.round(teamMaxHp * option.hpLossPct)).toLocaleString("en-US") })
                    : t("chat.hpTail")}
                </span>
              ) : null}
              {option.reward && <RewardChips lines={rewardLines(option.reward)} />}
              {!option.threat && !option.hpLossPct && !option.reward && (
                <span className="xp-chip">{t("chat.noEffect")}</span>
              )}
            </span>
          </span>
        </button>
      ))}
      <button type="button" className="bk-btn bk-btn--main xp-chat__go" disabled={busy || selected === null} onClick={send}>
        {selected === null ? t("chat.pickFirst") : t("chat.send")}
      </button>
    </div>
  )

  return { live, typing: null, footer: footer || null, skip, needsYou: done }
}
