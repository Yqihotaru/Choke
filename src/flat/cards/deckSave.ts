import { DECK_SIZE } from "@choke/shared/config"
import {
  ApiError,
  fetchDeck,
  request,
  type ApiDeck,
  type ApiUserCard,
} from "@/desk/session/api"

/** 14 格：第 1–7 位是主力，第 8–14 位是替补，空格是 null。这里一律是服务端原样，替补的空隙由配队页自己收 */
export type DeckCards = (ApiUserCard | null)[]
export type SlotIds = (number | null)[]

/** 连着点的改动合并成一次保存：最后一次改动后停这么久才发 */
const SAVE_DELAY_MS = 450

export const idsOf = (cards: DeckCards): SlotIds =>
  cards.map((card) => card?.userCardId ?? null)
const sameIds = (a: SlotIds, b: SlotIds) => a.every((id, i) => id === b[i])

export function cardsOf(deck: ApiDeck): DeckCards {
  return Array.from(
    { length: DECK_SIZE },
    (_, index) => deck.slots[index]?.card ?? null
  )
}

/**
 * 每次保存都带 keepalive：标签页关掉、刷新或整页跳走时，已经发出的请求照样送到服务端。
 * 和 saveDeck 同一个接口，只是 saveDeck 不收额外的 fetch 选项
 */
function putDeck(userId: string, slots: SlotIds, expected: SlotIds) {
  return request<ApiDeck>(`/api/users/${userId}/deck`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ slots, expectedSlots: expected }),
    keepalive: true,
  })
}

export interface DeckSaveState {
  /** 服务端最近确认的卡组（保存时间从这里读） */
  deck: ApiDeck
  /** 玩家现在看到的 14 格：改了立刻生效，后台慢慢存 */
  cards: DeckCards
  /** 还有改动没存完：在等合并，或者请求在路上 */
  saving: boolean
}

export interface DeckSaveError {
  reason: unknown
  /** 失败时玩家看到的那一版，重试就把它重新放回去 */
  cards: DeckCards
}

/**
 * 先生效、后台存的保存队列。
 * - change：立刻换成新的 14 格，停一小会儿再发；同时只有一个请求在路上，路上又有改动就等它回来再发，
 *   expectedSlots 一律用服务端最近确认的那份
 * - 旧请求回来不会盖掉更新的本地改动：只有本地和服务端一致时才换成服务端返回的卡
 * - 失败：退回服务端最近确认的那份，交给 onError 说明
 * - 页面卸载后对象还活着，没发完的照样发完（leave）
 */
export function createDeckSaver(userId: string, initial: ApiDeck) {
  let confirmed = initial
  let state: DeckSaveState = {
    deck: initial,
    cards: cardsOf(initial),
    saving: false,
  }
  /** 正在提交或对账的那一份 */
  let inflight: SlotIds | null = null
  let reconciling = false
  /** 上一次写入结果不明，可能在对账读完之后才生效 */
  let uncertain: SlotIds | null = null
  let timer = 0
  let onError: (error: DeckSaveError) => void = () => {}
  const listeners = new Set<() => void>()
  const waiters: ((ok: boolean) => void)[] = []

  const confirmedIds = () => idsOf(cardsOf(confirmed))
  const emit = (patch: Partial<DeckSaveState>) => {
    state = { ...state, ...patch }
    for (const listener of listeners) listener()
  }
  const settle = (ok: boolean) => {
    for (const resolve of waiters.splice(0)) resolve(ok)
  }

  function finishSave(saved: ApiDeck) {
    inflight = null
    uncertain = null
    confirmed = saved
    const fresh = cardsOf(saved)
    // 本地已经和服务端一致才换成返回的卡（数据更新）；否则留着玩家后来的改动
    const caughtUp = sameIds(idsOf(state.cards), idsOf(fresh))
    emit({ deck: saved, cards: caughtUp ? fresh : state.cards })
    // 路上又有改动就马上发下一次，不再等合并
    send()
  }

  async function handleFailure(reason: unknown, slots: SlotIds, expected: SlotIds) {
    const code = reason instanceof ApiError ? reason.code : undefined
    const ambiguous =
      !(reason instanceof ApiError) ||
      code === "timeout" ||
      code === "network" ||
      code === "bad_response"
    const previous = uncertain
    if (ambiguous) uncertain = slots
    if (code === "deck_conflict") uncertain = null

    if (ambiguous || code === "deck_conflict") {
      reconciling = true
      const saved = await fetchDeck(userId).catch(() => null)
      reconciling = false
      if (saved) {
        const actual = idsOf(cardsOf(saved))
        // 如果是上一次结果不明的写入刚刚生效，用它作基准继续提交最新改动
        if (((ambiguous || previous) && sameIds(actual, slots)) ||
            (previous && sameIds(actual, previous) && !sameIds(actual, expected))) {
          finishSave(saved)
          return
        }
        if (ambiguous && !sameIds(actual, expected)) {
          uncertain = null
          reason = new ApiError("主卡组已变更，请刷新后再调整", "deck_conflict")
        }
        confirmed = saved
      }
    }

    inflight = null
    window.clearTimeout(timer)
    timer = 0
    const attempted = state.cards
    emit({ deck: confirmed, cards: cardsOf(confirmed), saving: false })
    settle(false)
    onError({ reason, cards: attempted })
  }

  function send() {
    window.clearTimeout(timer)
    timer = 0
    // 路上已经有一个：等它回来，回调里接着发
    if (inflight) return
    const slots = idsOf(state.cards)
    if (sameIds(slots, confirmedIds())) {
      if (state.saving) emit({ saving: false })
      settle(true)
      return
    }
    inflight = slots
    if (!state.saving) emit({ saving: true })
    const expected = confirmedIds()
    void putDeck(userId, slots, expected).then(
      finishSave,
      (reason: unknown) => handleFailure(reason, slots, expected)
    )
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    snapshot: () => state,
    /** 设置失败时的处理；页面卸载后换成只弹提示的那个 */
    handleErrors(handler: (error: DeckSaveError) => void) {
      onError = handler
    },
    change(cards: DeckCards) {
      emit({ cards, saving: true })
      window.clearTimeout(timer)
      timer = window.setTimeout(send, SAVE_DELAY_MS)
    },
    /** 不等合并，马上发（切到后台、离开页面时） */
    flush() {
      if (timer || (!inflight && state.saving)) send()
    },
    /** 把没发的发出去，等全部存完：true = 存好了，false = 失败（已退回服务端那份） */
    whenSaved(): Promise<boolean> {
      if (!timer && !inflight && !state.saving) return Promise.resolve(true)
      const done = new Promise<boolean>((resolve) => waiters.push(resolve))
      if (!inflight) send()
      return done
    },
    /**
     * 标签页要关了（pagehide）：等不到路上那个回来，直接把最新的一版也发出去。
     * 路上那个大概率先到服务端，expectedSlots 就按它算；它要是失败了，这一个也会被拒，不会盖掉别处的改动
     */
    unload() {
      // 对账尚未拿到可用基准，交给当前保存流程继续处理
      if (reconciling) return
      if (!timer && !inflight) return
      if (!inflight) return send()
      window.clearTimeout(timer)
      timer = 0
      const slots = idsOf(state.cards)
      if (!sameIds(slots, inflight))
        void putDeck(userId, slots, inflight).catch(() => {})
    },
  }
}

export type DeckSaver = ReturnType<typeof createDeckSaver>

/** 离开配队页时还没存完的那次；下一页读取卡组前先等它结束 */
const leaving = new Map<string, Promise<boolean>>()

/** 页面卸载：剩下的改动马上发出去，失败了交给 onError（这时只能弹提示） */
export function leaveDeckSaver(
  userId: string,
  saver: DeckSaver,
  onError: (error: DeckSaveError) => void
) {
  saver.handleErrors(onError)
  const done = saver.whenSaved()
  leaving.set(userId, done)
  void done.then(() => {
    if (leaving.get(userId) === done) leaving.delete(userId)
  })
}

export function afterLeftSave(userId: string): Promise<unknown> {
  return leaving.get(userId) ?? Promise.resolve()
}

export async function fetchDeckAfterLeftSave(userId: string, signal: AbortSignal) {
  await afterLeftSave(userId)
  signal.throwIfAborted()
  return fetchDeck(userId, signal)
}
