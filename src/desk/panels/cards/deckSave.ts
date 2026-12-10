import { removeCard, type CardSlots } from "../../expedition/cardSlots.ts"

/** 改完停这么久没再动就存；已有请求时，存完直接追上最新改动。 */
const SAVE_DELAY = 700

interface Deck {
  slots: CardSlots
  updatedAt: string | null
}

interface Snapshot {
  saved: Deck | null
  picked: CardSlots | null
  dirty: boolean
  saving: boolean
  supplementing: boolean
  failure: { reason: unknown } | null
}

interface Account {
  read: () => Snapshot
  watch: (listener: () => void, onDetachedError: (reason: unknown) => void) => () => void
  syncServer: (latest: Deck, base: Deck | null) => void
  setFrozen: (frozen: boolean) => void
  edit: (next: CardSlots | ((current: CardSlots) => CardSlots)) => boolean
  remove: (id: number) => void
  supplement: (expectedSlots: CardSlots, slots: CardSlots) => Promise<Deck | null>
  flush: () => Promise<boolean>
  discard: (latest?: Deck) => void
}

const EMPTY: Snapshot = { saved: null, picked: null, dirty: false, saving: false, supplementing: false, failure: null }

const sameDeckSlots = (a: CardSlots, b: CardSlots) =>
  a === b || (a.length === b.length && a.every((id, index) => id === b[index]))

/** 同账号的面板共用草稿和写入顺序；只有写完或放弃草稿后才清掉记录。 */
export function createDeckSaves(
  write: (userId: string, slots: CardSlots, expectedSlots: CardSlots) => Promise<Deck>
) {
  const accounts = new Map<string, Account>()

  function createAccount(userId: string): Account {
    let state = EMPTY
    let timer: ReturnType<typeof setTimeout> | undefined
    let active: Promise<boolean> | null = null
    let frozen = false
    const removed = new Set<number>()
    const ownedSlots = (slots: CardSlots) => {
      for (const id of removed) slots = removeCard(slots, id)
      return slots
    }
    function withoutRemoved(deck: Deck): Deck {
      const slots = ownedSlots(deck.slots)
      return slots === deck.slots ? deck : { ...deck, slots }
    }
    // 请求失败不代表服务端一定没写入，不能仅凭槽位和上次确认的一样就跳过。
    let unconfirmed = false
    let notifyDetached: ((reason: unknown) => void) | null = null
    const listeners = new Set<() => void>()

    const dirty = () =>
      unconfirmed ||
      (state.picked !== null && state.saved !== null && !sameDeckSlots(state.picked, state.saved.slots))

    function update(patch: Partial<Snapshot>) {
      state = { ...state, ...patch }
      state.dirty = dirty()
      for (const listener of listeners) listener()
    }

    function release() {
      if (listeners.size === 0 && !active && !state.supplementing && !dirty()) accounts.delete(userId)
    }

    function schedule() {
      clearTimeout(timer)
      if (!active && !frozen && !state.failure && dirty())
        timer = setTimeout(() => void flush(), SAVE_DELAY)
    }

    /** 所有入口共用同一趟写入：只等正在写的那份，随后取最新草稿。 */
    function flush(): Promise<boolean> {
      clearTimeout(timer)
      if (active) return active
      if (frozen || !dirty()) return Promise.resolve(!dirty())

      active = Promise.resolve().then(async () => {
        let failure: Snapshot["failure"] = null
        while (!frozen && state.picked !== null && state.saved !== null && dirty()) {
          const sent = state.picked
          const base = state.saved
          let saved: Deck
          try {
            saved = withoutRemoved(await write(userId, sent, base.slots))
          } catch (reason) {
            unconfirmed = true
            // 失败的是旧稿：继续存新稿，不拿旧错误卡住后面的改动。
            if (state.saved === base && state.picked !== null && sameDeckSlots(state.picked, sent)) {
              failure = { reason }
              break
            }
            continue
          }
          unconfirmed = false
          update({ saved, picked: state.picked === sent ? saved.slots : state.picked })
        }
        active = null
        update({ saving: false, failure })
        const notify = notifyDetached
        notifyDetached = null
        if (failure) notify?.(failure.reason)
        release()
        return !dirty()
      })
      update({ saving: true, failure: null })
      return active
    }

    return {
      read: () => state,
      watch(listener: () => void, onDetachedError: (reason: unknown) => void) {
        notifyDetached = null
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
          if (listeners.size !== 0) return
          if (state.failure) onDetachedError(state.failure.reason)
          else if (active || (!frozen && dirty())) {
            notifyDetached = onDetachedError
            void flush()
          }
          release()
        }
      },
      /**
       * 外部改了卡（别处分解 / 收卡……）后重读的服务端卡组：只在干净时换掉快照。
       * base 是发请求时的快照；期间存过、改过、正在存、有草稿或上次失败，都保留现状交给已有的冲突流程。
       */
      syncServer(latest: Deck, base: Deck | null) {
        if (!state.saved) {
          const saved = withoutRemoved(latest)
          update({ saved, picked: saved.slots })
          return
        }
        if (state.saved !== base || active || state.supplementing || state.failure || dirty()) return
        const saved = withoutRemoved(latest)
        if (sameDeckSlots(saved.slots, state.saved.slots) && saved.updatedAt === state.saved.updatedAt) return
        update({ saved, picked: saved.slots })
      },
      setFrozen(next: boolean) {
        if (frozen === next) return
        frozen = next
        schedule()
      },
      edit(next: CardSlots | ((current: CardSlots) => CardSlots)) {
        if (frozen || state.supplementing || !state.picked) return false
        const picked = ownedSlots(typeof next === "function" ? next(state.picked) : next)
        if (sameDeckSlots(picked, state.picked)) return false
        update({ picked, failure: null })
        schedule()
        return true
      },
      remove(id) {
        removed.add(id)
        const { saved, picked } = state
        if (!saved || !picked) return
        const next = removeCard(picked, id)
        const latest = withoutRemoved(saved)
        if (latest === saved && next === picked) return
        update({ saved: latest, picked: next, failure: null })
        schedule()
      },
      async supplement(expectedSlots, slots) {
        if (state.supplementing) return null
        const hadPendingSave = dirty() || active !== null
        update({ supplementing: true })
        try {
          // 先存完同页已有草稿；确认时的槽位不再匹配就不改动，交由准备页重新配队。
          if (!(await flush()) || (hadPendingSave && state.saved && !sameDeckSlots(state.saved.slots, expectedSlots))) {
            return null
          }
          const saved = withoutRemoved(await write(userId, slots, expectedSlots))
          update({ saved, picked: saved.slots })
          return saved
        } finally {
          update({ supplementing: false })
          release()
        }
      },
      flush,
      discard(latest = state.saved ?? undefined) {
        if (!state.failure || !latest) return
        const saved = withoutRemoved(latest)
        unconfirmed = false
        update({ saved, picked: saved.slots, failure: null })
      },
    }
  }

  function getAccount(userId: string) {
    let account = accounts.get(userId)
    if (!account) {
      account = createAccount(userId)
      accounts.set(userId, account)
    }
    return account
  }

  return {
    forUser: (userId: string) => accounts.get(userId),
    read: (userId: string) => accounts.get(userId)?.read() ?? EMPTY,
    watch(userId: string, listener: () => void, onDetachedError: (reason: unknown) => void) {
      return getAccount(userId).watch(listener, onDetachedError)
    },
    supplement(userId: string, expectedSlots: CardSlots, slots: CardSlots) {
      return getAccount(userId).supplement(expectedSlots, slots)
    },
  }
}
