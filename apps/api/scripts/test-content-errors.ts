// pnpm test:content —— 把 content/ 复制到临时目录，逐项改坏，确认加载时每一项都被拦下、且报错说得清原因。
// 只动副本，不碰真实的 content/。新增一类校验时在 CASES 里加一条。
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import { CONTENT_DIR, loadContentDir } from "../src/content"

type Json = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

interface Case {
  name: string
  /** 在副本目录 root 上做破坏 */
  breakIt: (root: string) => void
  /** 报错信息里必须出现的文字 */
  expect: string
}

function editJson(rel: string, fn: (data: Json) => void) {
  return (root: string) => {
    const file = path.join(root, rel)
    const data = JSON.parse(fs.readFileSync(file, "utf8")) as Json
    fn(data)
    fs.writeFileSync(file, JSON.stringify(data, null, 2))
  }
}

const CASES: Case[] = [
  // ---- 交叉引用 ----
  { name: "遭遇引用不存在的敌人", breakIt: editJson("encounters/ghost.json", (d) => (d.enemy = "nobody")), expect: "敌人 nobody 不存在" },
  { name: "遭遇引用不存在的支援", breakIt: editJson("encounters/vanguard.json", (d) => d.supports.push("nope")), expect: "敌方支援 nope 不存在" },
  { name: "遭遇里支援重复", breakIt: editJson("encounters/vanguard.json", (d) => d.supports.push(d.supports[0])), expect: "重复" },
  { name: "脚本引用不存在的招式", breakIt: editJson("enemies/ghost.json", (d) => d.ai.script.push({ always: "nope" })), expect: "招式 nope 不存在" },
  {
    name: "非拆支援招式写了 breakTier",
    breakIt: editJson("enemies/ghost.json", (d) => (d.ai.moves[Object.keys(d.ai.moves)[0]!].breakTier = 2)),
    expect: "breakTier 只能写在 break_support 招式上",
  },
  {
    name: "敌方支援强度超出 1–3",
    breakIt: editJson("enemy-supports.json", (d) => (d["enemy-sup-conductor-charge"].tier = 4)),
    expect: "tier",
  },
  {
    name: "条件引用不存在的支援",
    breakIt: editJson("enemies/conductor.json", (d) => (d.ai.script[0].when.supportStacks.support = "x")),
    expect: "敌方支援 x 不存在",
  },
  {
    name: "招式变体里的条件引用不存在的支援",
    breakIt: editJson("enemies/ghost.json", (d) => (d.ai.moves.crush.variants[0].when = { supportStacks: { support: "y", gte: 1 } })),
    expect: "敌方支援 y 不存在",
  },
  { name: "缺教学遭遇", breakIt: (root) => fs.rmSync(path.join(root, "encounters/tutorial-ghost.json")), expect: "缺少教学战遭遇" },
  {
    name: "没有任何列出的遭遇",
    breakIt: (root) => {
      for (const file of fs.readdirSync(path.join(root, "encounters"))) {
        editJson(`encounters/${file}`, (d) => (d.listed = false))(root)
      }
    },
    expect: "至少要有一场",
  },
  // ---- 推荐上阵 ----
  { name: "推荐技能不存在", breakIt: editJson("encounters/tutorial-ghost.json", (d) => (d.recommend.skills = ["nope_skill"])), expect: "推荐技能 nope_skill 不存在" },
  { name: "推荐技能重复", breakIt: editJson("encounters/tutorial-ghost.json", (d) => (d.recommend.skills = ["bulwark_quake", "bulwark_quake"])), expect: "重复" },
  { name: "推荐属性重复", breakIt: editJson("encounters/tutorial-ghost.json", (d) => (d.recommend.elements = ["fire", "fire"])), expect: "推荐属性 fire 重复" },
  { name: "推荐属性未知", breakIt: editJson("encounters/tutorial-ghost.json", (d) => (d.recommend.elements = ["water"])), expect: "recommend" },
  // ---- 脚本结构 ----
  { name: "otherwise 放在开头", breakIt: editJson("enemies/ghost.json", (d) => d.ai.script.unshift({ otherwise: "claw" })), expect: "otherwise 必须紧跟在 when 后面" },
  { name: "脚本为空", breakIt: editJson("enemies/ghost.json", (d) => (d.ai.script = [])), expect: "ai.script" },
  { name: "turnMod 余数越界", breakIt: editJson("enemies/ghost.json", (d) => (d.ai.script[2].when.turnMod = [2, 2])), expect: "余数必须小于除数" },
  {
    name: "supportStacks 没写 gte / lte",
    breakIt: editJson("enemies/conductor.json", (d) => (d.ai.script[0].when.supportStacks = { support: "enemy-sup-conductor-charge" })),
    expect: "gte / lte 至少写一个",
  },
  // ---- 字段取值 ----
  { name: "未知的状态 id", breakIt: editJson("enemies/vanguard.json", (d) => (d.ai.moves.roar.status = "panic")), expect: "roar.status" },
  { name: "未知的属性", breakIt: editJson("enemies/ghost.json", (d) => (d.element = "water")), expect: "element" },
  { name: "未知的特性", breakIt: editJson("enemies/ghost.json", (d) => (d.traits = ["undead"])), expect: "traits" },
  { name: "招式多写字段", breakIt: editJson("enemies/vanguard.json", (d) => (d.ai.moves.roar.dmg = 1)), expect: "dmg" },
  { name: "HP 为 0", breakIt: editJson("enemies/ghost.json", (d) => (d.stats.hp = 0)), expect: "stats.hp" },
  // ---- 弱点 ----
  {
    name: "隐藏弱点与公开弱点重复",
    breakIt: editJson("enemies/ghost.json", (d) => (d.hiddenWeaknesses = [d.weaknesses[0]])),
    expect: "与公开弱点或其他隐藏弱点重复",
  },
  {
    name: "隐藏弱点自己重复",
    breakIt: editJson("enemies/ghost.json", (d) => (d.hiddenWeaknesses = ["ice", "ice"])),
    expect: "与公开弱点或其他隐藏弱点重复",
  },
  {
    name: "窗口弱点与公开弱点重复",
    breakIt: editJson("enemies/ghost.json", (d) => (d.weaknessWindows = [{ when: { turnMod: [2, 0] }, elements: [d.weaknesses[0]] }])),
    expect: "窗口弱点",
  },
  {
    name: "窗口弱点属性列表为空",
    breakIt: editJson("enemies/ghost.json", (d) => (d.weaknessWindows = [{ when: { turnMod: [2, 0] }, elements: [] }])),
    expect: "weaknessWindows[0].elements",
  },
  {
    name: "窗口条件引用不存在的支援",
    breakIt: editJson("enemies/ghost.json", (d) => {
      d.weaknessWindows = [{ when: { supportStacks: { support: "zz", gte: 1 } }, elements: ["ice"] }]
    }),
    expect: "敌方支援 zz 不存在",
  },
  { name: "三星类型未知", breakIt: editJson("encounters/ghost.json", (d) => (d.stars[0] = { type: "fast", value: 1 })), expect: "stars" },
  { name: "三星只有 2 条", breakIt: editJson("encounters/ghost.json", (d) => d.stars.pop()), expect: "stars" },
  { name: "三星类型重复", breakIt: editJson("encounters/ghost.json", (d) => (d.stars[2] = { type: "noDown" })), expect: "三星条件类型不能重复" },
  {
    name: "蓄力支援缺 maxStacks",
    breakIt: editJson("enemy-supports.json", (d) => delete d["enemy-sup-conductor-charge"].maxStacks),
    expect: "蓄力支援必须写 maxStacks",
  },
  {
    name: "装甲支援缺 defenseTier",
    breakIt: editJson("enemy-supports.json", (d) => delete d["enemy-sup-vg-armor"].defenseTier),
    expect: "装甲支援必须写 defenseTier",
  },
  {
    name: "硬壳支援缺 threshold",
    breakIt: editJson("enemy-supports.json", (d) => delete d["enemy-sup-drum-shell"].threshold),
    expect: "硬壳支援必须写 threshold",
  },
  {
    name: "非硬壳支援写了 threshold",
    breakIt: editJson("enemy-supports.json", (d) => (d["enemy-sup-vg-armor"].threshold = 500)),
    expect: "threshold 只能写在硬壳支援上",
  },
  // ---- 地图、掉落表、剧情 ----
  { name: "地图节点引用不存在的遭遇", breakIt: editJson("maps/test-trial.json", (d) => (d.nodes.n2.encounter = "nobody")), expect: "遭遇 nobody 不存在" },
  { name: "地图节点引用不存在的掉落表", breakIt: editJson("maps/test-trial.json", (d) => (d.nodes.n2.rewards = "nope")), expect: "掉落表 nope 不存在" },
  { name: "地图级掉落表不存在", breakIt: editJson("maps/test-trial.json", (d) => (d.rewards = "nope")), expect: "掉落表 nope 不存在" },
  { name: "剧情节点引用不存在的剧情", breakIt: editJson("maps/test-trial.json", (d) => (d.nodes.n1.story = "nope")), expect: "剧情 nope 不存在" },
  { name: "起点不存在", breakIt: editJson("maps/test-trial.json", (d) => (d.start = "zz")), expect: "起点 zz 不存在" },
  { name: "下一个节点不存在", breakIt: editJson("maps/test-trial.json", (d) => d.nodes.n2.next.push("zz")), expect: "下一个节点 zz 不存在" },
  { name: "下一个节点重复", breakIt: editJson("maps/test-trial.json", (d) => d.nodes.n3.next.push("n4a")), expect: "下一个节点 n4a 重复" },
  { name: "地图成环", breakIt: editJson("maps/test-trial.json", (d) => d.nodes.n4a.next.push("n3")), expect: "在环上" },
  { name: "有节点从起点走不到", breakIt: editJson("maps/test-trial.json", (d) => (d.nodes.n9 = { type: "rest", next: [] })), expect: "节点 n9 从起点走不到" },
  {
    name: "后面的节点全都有 requires（会卡死）",
    breakIt: editJson("maps/test-trial.json", (d) => (d.nodes.n4a.requires = { flag: "took-key" })),
    expect: "没满足条件时会卡死",
  },
  { name: "requires 的标记没有剧情能设置", breakIt: editJson("maps/test-trial.json", (d) => (d.nodes.n4b.requires.flag = "never-set")), expect: "never-set" },
  { name: "节点类型未知", breakIt: editJson("maps/test-trial.json", (d) => (d.nodes.n3.type = "shop")), expect: "type" },
  { name: "掉落表引用不存在的卡包", breakIt: editJson("rewards/test-chest.json", (d) => (d.fixed.packs[0].pool = "nope")), expect: "nope" },
  { name: "掉落表多写字段", breakIt: editJson("rewards/test-chest.json", (d) => (d.fixed.gems = 5)), expect: "gems" },
  { name: "随机掉落权重为 0", breakIt: editJson("rewards/test-battle.json", (d) => (d.random.entries[0].weight = 0)), expect: "weight" },
  { name: "剧情选项里标记重复", breakIt: editJson("stories/test-intro.json", (d) => (d.lines[1].choice[0].set = ["a", "a"])), expect: "标记重复" },
  { name: "地图文件名不是合法 id", breakIt: (root) => fs.copyFileSync(path.join(root, "maps/test-trial.json"), path.join(root, "maps/bad_id.json")), expect: "maps/bad_id.json" },
  { name: "槽位节点引用不存在的池", breakIt: editJson("maps/test-patrol.json", (d) => (d.nodes.p2.pool = "no-pool")), expect: "槽位池 no-pool 不存在" },
  { name: "槽位池里引用不存在的遭遇", breakIt: editJson("maps/test-patrol.json", (d) => (d.pools["patrol-mid"][0].node.encounter = "nobody")), expect: "遭遇 nobody 不存在" },
  { name: "槽位池里引用不存在的掉落表", breakIt: editJson("maps/test-patrol.json", (d) => (d.pools["patrol-mid"][0].node.rewards = "nope")), expect: "掉落表 nope 不存在" },
  { name: "生成模板地图同时手写了 nodes", breakIt: editJson("maps/test-daily.json", (d) => (d.nodes = { n1: { type: "rest", next: [] } })), expect: "不能同时手写 nodes" },
  { name: "生成模板引用不存在的遭遇", breakIt: editJson("maps/test-daily.json", (d) => (d.generate.battles[0].encounter = "nobody")), expect: "遭遇 nobody 不存在" },
  { name: "生成模板引用不存在的 Boss 遭遇", breakIt: editJson("maps/test-daily.json", (d) => (d.generate.bosses[0].encounter = "nobody")), expect: "遭遇 nobody 不存在" },
  { name: "生成模板开了 treasure 权重但没配 chests", breakIt: editJson("maps/test-daily.json", (d) => (d.generate.chests = [])), expect: "必须配置 chests" },
  // ---- 难度、事件 ----
  { name: "事件选项写了白名单以外的字段", breakIt: editJson("events/test-shrine.json", (d) => (d.options[0].damage = 999)), expect: "damage" },
  { name: "事件选项威胁值超出范围", breakIt: editJson("events/test-shrine.json", (d) => (d.options[0].threat = 50)), expect: "threat" },
  { name: "事件选项扣血比例过大", breakIt: editJson("events/test-shrine.json", (d) => (d.options[1].hpLossPct = 0.9)), expect: "hpLossPct" },
  { name: "事件只有一个选项", breakIt: editJson("events/test-shrine.json", (d) => d.options.splice(1)), expect: "options" },
  { name: "事件选项奖励引用不存在的卡包", breakIt: editJson("events/test-shrine.json", (d) => (d.options[0].reward = { packs: [{ pool: "nope", count: 1 }] })), expect: "nope" },
  { name: "事件选项标记重复", breakIt: editJson("events/test-shrine.json", (d) => (d.options[1].set = ["x", "x"])), expect: "标记重复" },
  { name: "事件节点引用不存在的事件", breakIt: editJson("maps/test-threat.json", (d) => (d.nodes.n2.event = "nope")), expect: "事件 nope 不存在" },
  { name: "难度阈值不递增", breakIt: editJson("maps/test-threat.json", (d) => (d.difficulty = { thresholds: [3, 3, 6, 9] })), expect: "严格递增" },
  { name: "血量倍率随档位下降", breakIt: editJson("maps/test-threat.json", (d) => (d.difficulty = { hpMult: [1, 2, 1.5, 3, 4] })), expect: "不能随档位下降" },
  { name: "通关目标超过三个", breakIt: editJson("maps/test-threat.json", (d) => d.objectives.push({ tierAtLeast: 2 }, { tierAtLeast: 4 })), expect: "objectives" },
  { name: "通关目标的标记没人能设置", breakIt: editJson("maps/test-threat.json", (d) => (d.objectives[1].flag = "never-set")), expect: "never-set" },
  { name: "日常图通关目标写了标记", breakIt: editJson("maps/test-daily.json", (d) => (d.objectives = [{ flag: "x" }])), expect: "只能写档位" },
  { name: "格子威胁值超出范围", breakIt: editJson("maps/test-threat.json", (d) => (d.nodes.n3a.threat = 99)), expect: "threat" },
  // ---- 主线排序与章节前置 ----
  { name: "主线地图缺 order", breakIt: editJson("maps/test-trial.json", (d) => delete d.order), expect: "主线地图必须写 order" },
  { name: "主线地图 order 重复", breakIt: editJson("maps/test-trial.json", (d) => (d.order = 1)), expect: "重复" },
  { name: "前置地图不存在", breakIt: editJson("maps/story-ch2.json", (d) => (d.after = "nope")), expect: "前置地图 nope 不存在" },
  { name: "前置地图 order 不小于本图", breakIt: editJson("maps/story-ch1.json", (d) => (d.after = "story-ch2")), expect: "order 必须小于本图" },
  { name: "把自己设为前置", breakIt: editJson("maps/story-ch1.json", (d) => (d.after = "story-ch1")), expect: "不能把自己设为前置" },
  { name: "非主线地图设置前置", breakIt: editJson("maps/test-daily.json", (d) => (d.after = "story-ch1")), expect: "只有主线地图能设置前置" },
  // ---- 文件层面 ----
  { name: "目录里有非 JSON 文件", breakIt: (root) => fs.writeFileSync(path.join(root, "enemies/notes.txt"), "x"), expect: "没接入：enemies/notes.txt" },
  {
    name: "目录里有子目录",
    breakIt: (root) => {
      fs.mkdirSync(path.join(root, "enemies/old"))
      fs.copyFileSync(path.join(root, "enemies/ghost.json"), path.join(root, "enemies/old/ghost.json"))
    },
    expect: "没接入：enemies/old/ghost.json",
  },
  {
    name: "文件名不是合法 id",
    breakIt: (root) => fs.copyFileSync(path.join(root, "enemies/ghost.json"), path.join(root, "enemies/bad_id.json")),
    expect: "enemies/bad_id.json",
  },
  {
    name: "JSON 语法错误",
    breakIt: (root) => fs.appendFileSync(path.join(root, "encounters/ghost.json"), ","),
    expect: "content/encounters/ghost.json 不是合法的 JSON",
  },
  {
    name: "补给箱放了高稀有度卡包",
    breakIt: editJson("supply.json", (d) => (d.boxes.prologue.resources[1].pool = "radiant")),
    expect: "L 及以上占比超过",
  },
  {
    name: "补给箱引用不存在的地图",
    breakIt: editJson("supply.json", (d) => (d.boxes.prologue.unlock = { map: "nowhere" })),
    expect: "地图 nowhere 不存在",
  },
  { name: "缺 supply.json", breakIt: (root) => fs.rmSync(path.join(root, "supply.json")), expect: "缺少：supply.json" },
  { name: "缺 enemy-supports.json", breakIt: (root) => fs.rmSync(path.join(root, "enemy-supports.json")), expect: "缺少：enemy-supports.json" },
]

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "choke-content-"))
let failed = 0

function freshCopy(): string {
  const root = path.join(tmpRoot, String(Math.random()).slice(2))
  fs.cpSync(CONTENT_DIR, root, { recursive: true })
  return root
}

try {
  // 未改动的副本必须能通过，否则下面的「失败」没有意义
  loadContentDir(freshCopy())
  console.log("✔ 原样副本：通过")

  for (const c of CASES) {
    const root = freshCopy()
    c.breakIt(root)
    let message: string | null = null
    try {
      loadContentDir(root)
    } catch (error) {
      message = (error as Error).message
    }
    const ok = message !== null && message.includes(c.expect)
    if (!ok) failed += 1
    const detail =
      message === null
        ? "竟然通过了"
        : (message.split("\n").find((line) => line.includes(c.expect)) ?? message.split("\n")[0]!).trim()
    console.log(`${ok ? "✔" : "✘"} ${c.name} → ${detail.slice(0, 100)}`)
  }
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true })
}

console.log(`\n改坏 ${CASES.length} 项，未按预期 ${failed}`)
if (failed > 0) process.exitCode = 1
