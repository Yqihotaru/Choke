import type { ExpeditionStoryView } from "@choke/shared/expedition/view"

import type { Locale } from "./locale"
import ch1Boss from "./stories-en/ch1-boss-pre.json"
import ch1Clear from "./stories-en/ch1-clear.json"
import ch1Intro from "./stories-en/ch1-intro.json"
import ch1LessonBreak from "./stories-en/ch1-lesson-break.json"
import ch1LessonRoute from "./stories-en/ch1-lesson-route.json"
import ch1Mid from "./stories-en/ch1-mid.json"
import ch1727 from "./stories-en/ch1-727.json"
import ch2Boss from "./stories-en/ch2-boss-pre.json"
import ch2Intro from "./stories-en/ch2-intro.json"
import prologueBoss from "./stories-en/prologue-boss-pre.json"
import prologueClear from "./stories-en/prologue-clear.json"
import prologueIntro from "./stories-en/prologue-intro.json"
import prologueLessonAp from "./stories-en/prologue-lesson-ap.json"
import prologueLessonBreak from "./stories-en/prologue-lesson-break.json"
import prologueLessonSwap from "./stories-en/prologue-lesson-swap.json"

/** 英文台词按行对应中文原文：只取 text 和选项 text，说话人、set 等仍用中文原文 */
interface EnStoryLine {
  speaker?: string
  text?: string
  choice?: { text: string }[]
}

interface EnStory {
  title: string
  lines: EnStoryLine[]
}

const STORIES_EN: Record<string, EnStory> = {
  "ch1-boss-pre": ch1Boss,
  "ch1-clear": ch1Clear,
  "ch1-intro": ch1Intro,
  "ch1-lesson-break": ch1LessonBreak,
  "ch1-lesson-route": ch1LessonRoute,
  "ch1-mid": ch1Mid,
  "ch1-727": ch1727,
  "ch2-boss-pre": ch2Boss,
  "ch2-intro": ch2Intro,
  "prologue-boss-pre": prologueBoss,
  "prologue-clear": prologueClear,
  "prologue-intro": prologueIntro,
  "prologue-lesson-ap": prologueLessonAp,
  "prologue-lesson-break": prologueLessonBreak,
  "prologue-lesson-swap": prologueLessonSwap,
}

/** 英文界面下把剧情换成英文台词；缺译、行数或选项数对不上时整段回退中文 */
export function localizeStory(story: ExpeditionStoryView, storyId: string | undefined, locale: Locale): ExpeditionStoryView {
  if (locale !== "en" || !storyId) return story
  const en = STORIES_EN[storyId]
  if (!en || en.lines.length !== story.lines.length) return story
  const ok = story.lines.every((line, index) => {
    const src = en.lines[index]!
    if ("choice" in line) return Array.isArray(src.choice) && src.choice.length === line.choice.length
    return !src.choice && typeof src.text === "string"
  })
  if (!ok) return story
  return {
    ...story,
    title: en.title,
    lines: story.lines.map((line, index) => {
      const src = en.lines[index]!
      if ("choice" in line) {
        return { ...line, choice: line.choice.map((option, j) => ({ ...option, text: src.choice![j]!.text })) }
      }
      return { ...line, text: src.text! }
    }),
  }
}
