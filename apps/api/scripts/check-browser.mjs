// 可选浏览器回归。所有页面请求都在进程内处理，只用临时库和合成数据。
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { resolve, sep } from "node:path"
import { existsSync } from "node:fs"
import Fastify from "fastify"
import cookie from "@fastify/cookie"
import websocket from "@fastify/websocket"
import { setupTestDb } from "./test-db.ts"

const dist = resolve(import.meta.dirname, "../../../dist")
assert.ok(existsSync(resolve(dist, "index.html")), "请先运行 pnpm build 生成前端产物")
const require = createRequire(import.meta.url)
try {
  require.resolve("playwright-core")
} catch {
  throw new Error("浏览器回归需要可选的 playwright-core。可用 NODE_PATH 指向含该包的 node_modules 目录，详见 Design/测试说明 v0.1.md")
}
const { chromium } = require("playwright-core")
const app = Fastify()
const browser = await chromium.launch(
  process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" }
)
let cleanup
try {
  process.env.SESSION_SECRET = crypto.randomUUID()
  process.env.TEST_DATABASE_URL = ""
  cleanup = await setupTestDb("browser")
  const { db } = await import("../src/db/client.ts")
  const { users, cards, userCards, decks, deckSlots, chatMessages } = await import("../src/db/schema.ts")
  const { COOKIE_NAME, makeSession } = await import("../src/auth/osu.ts")
  const { handleError } = await import("../src/error-handler.ts")
  const { DECK_SIZE } = await import("../src/config.ts")
  app.setErrorHandler(handleError)
  await app.register(cookie)
  await app.register(websocket)
  for (const [file, plugin] of [
    ["auth", "authRoutes"], ["cards", "cardRoutes"], ["decks", "deckRoutes"],
    ["battle", "battleRoutes"], ["expeditions", "expeditionRoutes"], ["packs", "packRoutes"],
    ["progress", "progressRoutes"], ["quests", "questRoutes"], ["supply", "supplyRoutes"],
    ["mails", "mailRoutes"], ["presence", "presenceRoutes"], ["chat", "chatRoutes"],
    ["social", "socialRoutes"],
    ["progression", "progressionRoutes"], ["mod-chips", "modChipRoutes"],
  ]) {
    const routes = await import(`../src/routes/${file}.ts`)
    await app.register(routes[plugin])
  }
  const id = "guest-browser"
  const headers = { cookie: COOKIE_NAME + "=" + makeSession(id) }
  // 与完成教程接口保持一致，避免默认 idle 在桌面停留 650 ms 后触发开场遮罩。
  await db.insert(users).values({ id, username: id, osuId: 9001, tutorialDone: true, tutorialStep: "done", onboarded: true, playerLevel: 6 })
  await db.insert(users).values({ id: "peer", username: "Echo", playerLevel: 8 })
  await db.insert(cards).values({ id: "qa", name: "测试卡", job: "warrior", rarity: "C", no: 1, total: 1 })
  const owned = await db.insert(userCards).values(Array.from({ length: DECK_SIZE }, (_, i) =>
    ({ userId: id, cardId: "qa", serial: i + 1 }))).returning()
  await db.insert(decks).values({ userId: id, name: "主卡组" })
  await db.insert(deckSlots).values(owned.map((card, i) => ({ userId: id, userCardId: card.id, slot: i + 1 })))

  await db.insert(chatMessages).values({
    senderId: "peer", channel: "general", body: "查看卡片",
    card: { uuid: owned[0].uuid, name: "测试卡", cardId: "qa", rarity: "C", job: "warrior",
      serial: 1, level: 1, constellation: 0, foil: false, skillRefs: [], bp: 100 },
  })

  const xp = `/users/${id}/expeditions`
  async function run(path = "/current", payload) {
    const res = await app.inject({ url: xp + path, method: payload ? "POST" : "GET", headers, payload })
    assert.equal(res.statusCode, 200, res.body)
    return res.json().data
  }

  const origin = "http://localhost"
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: "reduce", serviceWorkers: "block" })
  page.setDefaultTimeout(10000)
  const errors = []
  // 接住实时连接，避免浏览器访问本机其他服务。消息历史仍走隔离 API。
  let connections = 0
  let socket
  await page.routeWebSocket("**/api/chat/ws", (ws) => {
    connections++
    socket = ws
  })
  page.on("pageerror", (e) => errors.push(e.message))
  const bases = []
  let submitted = 0
  let materialBatches = 0
  await page.route("**/*", async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin !== origin) return route.abort()
    if (!/^\/(api|auth)\//.test(url.pathname)) {
      const file = resolve(dist, req.isNavigationRequest() ? "index.html" : url.pathname.slice(1))
      if (!file.startsWith(dist + sep)) return route.abort()
      return route.fulfill({ path: file })
    }
    const path = url.pathname.replace(/^\/api\//, "/")
    if (path === `/users/${id}/cards` && url.searchParams.get("pages") === "4" &&
        url.searchParams.get("order") === "asc") materialBatches++
    if (path === xp + "/current/story") submitted++
    const action = path === xp + "/current/battle/actions"
    const attempt = action ? bases.push(req.postDataJSON().base) : 0
    // 第一次上传在到达服务端前断网。第三次服务端已提交，但浏览器没收到回包。
    if (attempt === 1) return route.abort()
    const res = await app.inject({
      url: path + url.search, method: req.method(), headers,
      payload: req.postData() ? req.postDataJSON() : undefined,
    })
    if (attempt === 3) {
      assert.equal(res.statusCode, 200)
      return route.abort()
    }
    return route.fulfill({ status: res.statusCode, contentType: "application/json", body: res.body })
  })

  for (const [mode, selector] of [["classic", ".choke-center-orb"], ["modern", ".choke-btn-start"]]) {
    await page.goto(origin + "/battle?ui=" + mode)
    await page.locator(selector).first().waitFor()
    const slots = page.locator(".choke-party-grid .choke-card-slot")
    assert.equal(await slots.count(), DECK_SIZE)
    assert.ok(await slots.evaluateAll((rows) => rows.every((e) => {
      const r = e.getBoundingClientRect()
      return r.left >= 0 && r.right <= innerWidth
    })))
    await page.locator(selector).first().click()
    await page.locator(".choke-btn-end").waitFor()
    console.log(mode, "满编开战通过")
  }

  await run("", { mapId: "story-prologue", cardIds: owned.slice(0, 8).map(c => c.id),
    allocation: { slots: 4, apUpgrade: false, maxRarity: "E" } })
  async function resume(path) {
    await page.goto(origin + path)
    await page.locator(".xp-hud-banner__cta").click()
  }
  const next = page.locator(".xp-chat__next")
  await resume("/expedition")
  const first = await next.innerText()
  await next.click()
  await page.waitForFunction((text) => document.querySelector(".xp-chat__next")?.innerText !== text, first)
  const progress = await next.innerText()
  assert.notEqual(first, progress)
  for (const path of ["/home?panel=battle", "/expedition"]) {
    await resume(path)
    assert.equal(await next.innerText(), progress)
  }
  console.log("跨界面续读通过")
  await page.locator(".xp-chat__skip").click()
  await page.locator(".xp-chat__replies button").first().click()
  if (await page.locator(".xp-chat__skip").count()) await page.locator(".xp-chat__skip").click()
  const twice = (button) => button.evaluate(e => { e.click(); e.click() })
  await twice(page.locator(".xp-chat__go"))
  await page.locator(".xp-chat__go").waitFor({ state: "hidden" })
  assert.equal(submitted, 1)
  assert.ok((await run()).nodeDone)
  const view = await run("/current/node", { to: "p2" })
  await run("/current/battle/lineup", { lineup: view.pool.slice(0, 4).map(c => c.userCardId) })
  await resume("/expedition")
  await page.locator(".xp-detail__go").first().click()
  await page.locator(".xp-fight-screen .choke-btn-end").waitFor()
  await page.locator(".chat-launch").click()
  const chat = page.locator(".chat-window")
  await chat.locator(".chat-input").waitFor()
  assert.equal(new URL(page.url()).pathname, "/expedition")
  const shared = chat.locator("a.chat-card-link").first()
  await shared.click()
  await page.locator(".chat-inspect .op-inspect-name").waitFor()
  assert.equal(page.context().pages().length, 1)
  assert.equal(new URL(page.url()).pathname, "/expedition")
  await page.keyboard.press("Escape")
  await page.locator(".chat-inspect").waitFor({state: "detached"})
  assert.ok(await shared.evaluate(el => document.activeElement === el))
  await chat.locator(".chat-avatar-btn").first().click()
  await page.locator(".chat-profile__relation").waitFor()
  assert.match(await page.locator(".chat-profile").innerText(), /Echo[\s\S]*Lv\.8/)
  await page.keyboard.press("Escape")
  const draft = chat.locator(".chat-input")
  await draft.fill("保留草稿")
  await chat.getByRole("button", { name: "从卡册分享" }).click()
  await page.locator(".chat-picker__card").first().click()
  await chat.locator(".chat-share .chat-card-link").waitFor()
  assert.match(await draft.inputValue(), /^保留草稿 \/cards\//)
  await chat.getByRole("button", { name: "移除分享卡" }).click()
  assert.equal(await draft.inputValue(), "保留草稿")
  await chat.locator(".chat-thread-head .chat-bell").click()
  await chat.getByRole("button", { name: "最大化聊天" }).click()
  await chat.getByRole("button", { name: "最小化聊天" }).click()
  const ball = page.locator(".chat-launch")
  const before = await ball.boundingBox()
  await page.mouse.move(before.x + 23, before.y + 23)
  await page.mouse.down()
  await page.mouse.move(before.x - 137, before.y - 57, {steps: 8})
  await page.mouse.up()
  assert.equal(await chat.count(), 0)
  assert.ok((await ball.boundingBox()).x < before.x - 100)
  await ball.click()
  await chat.getByRole("button", { name: "还原聊天" }).click()
  assert.equal(await draft.inputValue(), "保留草稿")
  assert.equal(await chat.locator(".chat-thread-head .chat-bell").getAttribute("aria-pressed"), "true")
  assert.equal(connections, 1)
  await chat.getByRole("button", { name: "返回列表" }).click()
  await chat.getByRole("button", { name: "最小化聊天" }).click()
  await page.locator(".chat-launch").click()
  await chat.locator(".chat-channel").first().waitFor()
  assert.equal(await chat.locator(".chat-input").count(), 0)
  await page.keyboard.press("Escape")
  await chat.waitFor({ state: "detached" })
  assert.equal((await run()).battle.actions.length, 0)
  console.log("战斗内打开聊天、还原列表和 Esc 收起通过")
  for (let i = 1; i <= 2; i++) {
    await page.locator(".choke-btn-end").click()
    const retry = page.getByRole("button", { name: "重试上传", exact: true }).first()
    await retry.waitFor()
    await twice(retry)
    await retry.waitFor({ state: "hidden" })
    assert.equal((await run()).battle.actions.length, i)
  }
  // 确认重试后下一次正常操作用的是最新进度。
  const uploaded = page.waitForResponse((res) => res.url().endsWith("/current/battle/actions"))
  await page.locator(".choke-btn-end").click()
  assert.equal((await uploaded).status(), 200)
  assert.equal((await run()).battle.actions.length, 3)
  assert.deepEqual(bases, [0, 0, 1, 1, 2])
  console.log("双击、断网重试和响应丢失通过")

  // 用真实历史页和同一批记录的模拟推送验证去重、阅读锚点及回到末尾时的回收。
  const { toMessageViews } = await import("../src/chat/views.ts")
  await page.goto(origin + "/chat")
  const log = page.getByRole("log")
  await log.locator(".chat-msg").first().waitFor()
  await page.locator('.chat-status[data-state="open"]').first().waitFor({ state: "attached" })
  const push = async (count) => {
    const rows = await db.insert(chatMessages).values(Array.from({ length: count }, (_, i) => ({
      senderId: "peer", channel: "general", body: `消息 ${i}`,
    }))).returning()
    const events = (await toMessageViews(rows, db)).map(message => ({ type: "message", message }))
    socket.send(JSON.stringify({ type: "batch", events: [...events, events[0]] }))
    await log.locator(`[data-message="${rows.at(-1).id}"]`).waitFor()
  }
  await push(300)
  const rows = log.locator(".chat-msg")
  assert.equal(await rows.count(), 250)
  await log.evaluate(el => { el.scrollTop = 0 })
  await page.locator(".chat-jump").waitFor()
  const firstRetained = await rows.first().getAttribute("data-message")
  const anchor = log.locator(`[data-message="${firstRetained}"]`)
  const top = (await anchor.boundingBox()).y
  await log.locator(".chat-more").click()
  await log.locator(`[data-message="${Number(firstRetained) - 1}"]`).waitFor()
  await push(50)
  assert.equal(await rows.count(), 350)
  assert.ok(Math.abs((await anchor.boundingBox()).y - top) < 2)
  await page.locator(".chat-jump").click()
  await anchor.waitFor({ state: "detached" })
  assert.equal(await rows.count(), 250)
  assert.ok(await log.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop < 3))
  console.log("聊天重复推送、历史补取、上翻定位和回到最新时回收旧行通过")

  // 翻页请求挂起时保留旧页，缩窄窗口后仍应回到原会话。
  await page.locator(".chat-input").fill("原始草稿")
  await page.locator(".chat-pick").click()
  const picker = page.locator(".chat-picker")
  const picks = picker.locator(".chat-picker__card")
  await picks.nth(11).waitFor()
  const height = (await picker.boundingBox()).height
  const pending = Promise.withResolvers()
  await page.route("**/api/users/*/cards?*", async route => {
    await pending.promise
    await route.fallback()
  }, { times: 1 })
  try {
    await picker.getByRole("button", { name: "下一页" }).click()
    await picker.locator('[aria-busy="true"] .chat-picker__card:disabled').first().waitFor()
    assert.equal(await picks.count(), 12)
    assert.equal((await picker.boundingBox()).height, height)
  } finally {
    pending.resolve()
  }
  await picker.locator('[aria-busy="false"] .chat-picker__card').first().waitFor()
  assert.equal(await picks.count(), owned.length - 12)
  assert.equal((await picker.boundingBox()).height, height)
  await page.setViewportSize({ width: 360, height: 780 })
  await page.locator(".chat[data-compact]").waitFor()
  await picks.first().click()
  await page.locator(".chat-share__summary").waitFor()
  assert.match(await page.locator(".chat-input").inputValue(), /^原始草稿 \/cards\//)
  await page.getByRole("button", { name: "移除分享卡" }).click()
  assert.equal(await page.locator(".chat-input").inputValue(), "原始草稿")
  await page.goBack()
  await page.locator(".chat-channel").first().waitFor()
  console.log("选卡翻页保留旧页、禁止误选、窄屏草稿和返回列表通过")

  // 窄屏首屏不能把内部滚动区撑到所有行的高度。滚到边缘才追加第二页。
  await db.insert(userCards).values(Array.from({ length: 60 }, (_, i) =>
    ({ userId: id, cardId: "qa", serial: owned.length + i + 1, rollBp: 950 })))
  await page.goto(origin + "/cards")
  const pool = page.locator(".album-pool__scroll")
  const tiles = pool.locator(".album-tile")
  await tiles.first().waitFor()
  assert.ok(await pool.evaluate(el => el.clientHeight < innerHeight && el.scrollHeight > el.clientHeight))
  assert.ok(await tiles.count() < 60)
  // 360px 下每行三张。跨过预留区后，小幅反向不应拆装边缘卡，继续上翻则要补回首行。
  const firstCard = await tiles.first().getAttribute("data-user-card-id")
  const firstTile = pool.locator(`[data-user-card-id="${firstCard}"]`)
  const boundary = await pool.evaluate(el => {
    const cards = el.querySelectorAll(".album-tile")
    const step = cards[3].offsetTop - cards[0].offsetTop
    el.scrollTop = 3 * step + 8
    return 3 * step
  })
  await firstTile.waitFor({ state: "detached" })
  const stable = await pool.evaluate(async (el, edge) => {
    const grid = el.querySelector(".album-grid")
    const before = [...grid.children]
    for (const dy of [-8, 8, -8]) {
      el.scrollTop = edge + dy
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    }
    return grid.childElementCount === before.length && before.every((tile, i) => tile === grid.children[i])
  }, boundary)
  assert.ok(stable, "轻微回滚时保留原有卡格")
  await pool.evaluate(el => { el.scrollTop = 0 })
  await firstTile.waitFor()
  const more = page.waitForResponse(res => {
    const url = new URL(res.url())
    return url.pathname === `/api/users/${id}/cards` && url.searchParams.get("offset") === "60"
  })
  const initialHeight = await pool.evaluate(el => {
    el.scrollTop = el.scrollHeight
    return el.scrollHeight
  })
  const response = await more
  const last = (await response.json()).data.rows.at(-1)
  await page.waitForFunction(height =>
    document.querySelector(".album-pool__scroll").scrollHeight > height + 100, initialHeight)
  await pool.evaluate(el => { el.scrollTop = el.scrollHeight })
  await pool.locator(`[data-user-card-id="${last.userCardId}"]`).waitFor()
  assert.deepEqual(errors, [])
  console.log("窄屏卡册按需加载并可滚到最后一张通过")

  // 在队卡不进材料列表。另一个图鉴只有一张，关闭「仅重复卡」才能看到。
  await db.insert(cards).values({ id: "solo", name: "唯一底卡", job: "warrior", rarity: "C", no: 2, total: 1 })
  await db.insert(userCards).values({ userId: id, cardId: "solo", serial: 1, rollBp: 950 })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(origin + "/cards/" + owned[0].uuid)
  const toggle = page.locator(".card-inspect__lv-main-btn")
  await toggle.waitFor()
  await page.route("**/api/users/*/deck", (route) => route.abort(), { times: 1 })
  await toggle.click()
  const materials = page.locator(".card-inspect__wb-fodder")
  const retry = page.getByRole("button", { name: "重新读取", exact: true })
  await retry.waitFor()
  assert.equal(await materials.count(), 0)
  async function retryMaterials() {
    // 等抽屉展开后再点击。先检查交互结果，再核对本次请求，避免点击前启动独立的超时计时器。
    await page.locator(".card-inspect__wb-collapse.is-open").evaluate(async (el) => {
      await Promise.allSettled(el.getAnimations().map((animation) => animation.finished))
    })
    const before = materialBatches
    await retry.click()
    await materials.first().waitFor()
    assert.equal(materialBatches - before, 1, "重试应发出一次升序合并分页请求")
  }
  await retryMaterials()
  assert.equal(await materials.count(), 60)
  await page.getByRole("button", { name: "个体值 < 100%" }).click()
  assert.equal(await page.locator(".card-inspect__wb-fodder-more").count(), 0)
  await page.getByRole("button", { name: "仅重复卡", exact: true }).click()
  await page.locator(".card-inspect__wb-fodder-more").click()
  assert.equal(await materials.count(), 61)
  await materials.filter({ hasText: "唯一底卡" }).click()
  const commit = page.getByRole("button", { name: "确认注入" })
  assert.ok(await commit.isEnabled())
  await toggle.click()
  await page.route("**/api/users/*/cards?*", (route) => route.abort(), { times: 1 })
  await toggle.click()
  await retry.waitFor()
  assert.equal(await materials.count(), 0)
  assert.ok(await commit.isDisabled())
  await retryMaterials()
  assert.ok(await commit.isEnabled())
  assert.deepEqual(errors, [])
  console.log("升级面板合并分页、编队排除、保留底卡、读取失败与重试通过")
} finally {
  try {
    await browser.close()
    await app.close()
  } finally {
    await cleanup?.()
  }
}
