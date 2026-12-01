import { LINEUP_ORDER } from "./lineup"
import { skillById } from "./skills"
import type { Element, Job, Rarity } from "./types"

/**
 * 一键配队：从一堆卡里挑出一队，按品质、属性、职业、侧面支援筛选。
 * 手动配队的筛选和一键配队共用 traitsOf，保证两边看到的属性和支援一致。纯函数，同样的输入永远得到同样的结果。
 */

export interface CardTraits {
  /** 卡上所有技能的属性（去重） */
  elements: Element[]
  /** 有没有技能挂着侧面支援 */
  sideSupport: boolean
  /** 技能强度：卡上技能 power 之和（没写 power 的按 0） */
  skillStrength: number
}

export function traitsOf(skillIds: readonly string[]): CardTraits {
  const elements = new Set<Element>()
  let sideSupport = false
  let skillStrength = 0
  for (const id of new Set(skillIds)) {
    const def = skillById(id)
    if (!def) continue
    elements.add(def.element)
    if (def.supportDef) sideSupport = true
    skillStrength += def.power ?? 0
  }
  return { elements: [...elements], sideSupport, skillStrength }
}

export interface AutoCard {
  key: number
  job: Job
  rarity: Rarity
  power: number
  skillIds: readonly string[]
}

export interface AutoFilter {
  rarities?: readonly Rarity[]
  jobs?: readonly Job[]
  /** 卡上任一技能是这些属性即可 */
  elements?: readonly Element[]
  sideSupportOnly?: boolean
}

export interface AutoPick {
  key: number
  job: Job
  /** job = 本职业里最强的一张；fill = 职业不够或还有名额，补位 */
  role: "job" | "fill"
  traits: CardTraits
}

/**
 * 规则：
 * 1. 先按筛选条件过滤候选卡。
 * 2. 候选按战力排序，同战力看技能强度，最后按 key 固定顺序。
 * 3. 每个职业先取一张最强的（职业之间按站位顺序）。
 * 4. 名额还有剩，就从剩下排名最靠前的 3 张里补，优先选能带来新属性的；全都没有新属性时取排名第一的。
 * 5. 结果按站位排好。
 */
export function autoLineup(cards: readonly AutoCard[], size: number, filter: AutoFilter = {}): AutoPick[] {
  const ranked = cards
    .filter((card) => !filter.rarities?.length || filter.rarities.includes(card.rarity))
    .filter((card) => !filter.jobs?.length || filter.jobs.includes(card.job))
    .map((card) => ({ card, traits: traitsOf(card.skillIds) }))
    .filter(({ traits }) => !filter.elements?.length || traits.elements.some((el) => filter.elements!.includes(el)))
    .filter(({ traits }) => !filter.sideSupportOnly || traits.sideSupport)
    .sort(
      (a, b) =>
        b.card.power - a.card.power || b.traits.skillStrength - a.traits.skillStrength || a.card.key - b.card.key,
    )

  const chosen: AutoPick[] = []
  const taken = new Set<number>()
  const covered = new Set<Element>()
  const take = (entry: (typeof ranked)[number], role: AutoPick["role"]) => {
    chosen.push({ key: entry.card.key, job: entry.card.job, role, traits: entry.traits })
    taken.add(entry.card.key)
    entry.traits.elements.forEach((el) => covered.add(el))
  }

  for (const job of LINEUP_ORDER) {
    if (chosen.length >= size) break
    const best = ranked.find((entry) => entry.card.job === job)
    if (best) take(best, "job")
  }

  while (chosen.length < size) {
    const window = ranked.filter((entry) => !taken.has(entry.card.key)).slice(0, 3)
    if (window.length === 0) break
    let best = window[0]!
    let bestGain = -1
    for (const entry of window) {
      const gain = entry.traits.elements.filter((el) => !covered.has(el)).length
      if (gain > bestGain) {
        best = entry
        bestGain = gain
      }
    }
    take(best, "fill")
  }

  return chosen.sort(
    (a, b) => LINEUP_ORDER.indexOf(a.job) - LINEUP_ORDER.indexOf(b.job) || a.key - b.key,
  )
}
