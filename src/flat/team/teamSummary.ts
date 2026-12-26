import { battlePower } from "@/card/data"
import {
  RARITIES,
  type CardFaceData,
  type Element,
  type Job,
  type Rarity,
} from "@/card/types"
import { traitsOf } from "@choke/shared/auto-lineup"

/** 一支队伍的汇总数据：配队页和远征准备页的右栏共用。main 是先上场的，bench 是替补 */
export interface TeamSummary {
  main: CardFaceData[]
  bench: CardFaceData[]
  mainPower: number
  benchPower: number
  /** 平均等级；空队伍是 0 */
  level: number
  /** 队里有的稀有度和张数，从高到低 */
  rarities: { rarity: Rarity; count: number }[]
  /** 每种属性有几张卡：一张卡同一属性只算一次 */
  elements: Map<Element, number>
  jobs: Map<Job, number>
}

export function summarizeTeam(
  main: CardFaceData[],
  bench: CardFaceData[]
): TeamSummary {
  const powerOf = (faces: CardFaceData[]) =>
    faces.reduce((sum, face) => sum + battlePower(face), 0)
  const all = [...main, ...bench]
  const elements = new Map<Element, number>()
  const jobs = new Map<Job, number>()
  const rarities = new Map<Rarity, number>()
  const add = <K>(map: Map<K, number>, key: K) =>
    map.set(key, (map.get(key) ?? 0) + 1)
  for (const face of all) {
    add(jobs, face.job)
    add(rarities, face.rarity)
    for (const element of traitsOf(face.skills.map(({ id }) => id)).elements)
      add(elements, element)
  }
  return {
    main,
    bench,
    mainPower: powerOf(main),
    benchPower: powerOf(bench),
    level: all.length
      ? Math.round(all.reduce((sum, face) => sum + face.level, 0) / all.length)
      : 0,
    rarities: RARITIES.toReversed().flatMap((rarity) => {
      const count = rarities.get(rarity)
      return count ? [{ rarity, count }] : []
    }),
    elements,
    jobs,
  }
}

/** 右栏点属性 / 职业：卡册只看这一种，再点一次取消。筛选面板里仍能多选 */
export function toggleOnly<T>(picked: readonly T[], item: T): T[] {
  return picked.includes(item) ? picked.filter((x) => x !== item) : [item]
}
