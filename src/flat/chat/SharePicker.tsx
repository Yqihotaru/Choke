import { useEffect, useState, type CSSProperties } from "react"
import { LuLayers, LuSparkles } from "react-icons/lu"
import { fetchUserCards, type CardPage } from "@/desk/session/api"
import { useFlat } from "../context"
import { CardPager, CardSearch, useCardSearch } from "../cards/CardPages"
import { FlatDialog } from "../ui/FlatDialog"
import { useLocale } from "@/i18n/locale"
import { rarityName } from "@/i18n/rarity"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import { errText } from "./parts"

const LIMIT = 12
export function SharePicker({
  choose,
  onClose,
}: {
  choose: (uuid: string) => void
  onClose: () => void
}) {
  const { user } = useFlat()
  const locale = useLocale()
  const [search, setSearch] = useState("")
  const query = useCardSearch(search)
  const typing = search.trim() !== query
  const [foil, setFoil] = useState(false)
  const [page, go] = useState(0)
  const [revision, retry] = useState(0)
  const key = JSON.stringify([user.id, query, foil, page, revision])
  const [result, setResult] = useState<{
    key: string
    owner: string
    page: number
    data?: CardPage
    error?: string
    backwards?: boolean
  }>()
  // 只在输入时等待搜索词稳定。翻页期间保留原页占位，禁止选中旧结果。
  const shown = result?.owner === user.id ? result : undefined
  const pending = typing || shown?.key !== key
  const data = shown?.data
  useEffect(() => {
    if (typing) return
    const ctrl = new AbortController()
    const owner = user.id
    fetchUserCards(owner, {
      q: query,
      foil: foil || undefined,
      page,
      limit: LIMIT,
      signal: ctrl.signal,
    }).then(
      (data) => {
        if (ctrl.signal.aborted) return
        if (page && !data.rows.length) {
          go(Math.max(0, Math.ceil(data.total / LIMIT) - 1))
          return
        }
        setResult((prev) => ({
          key,
          owner,
          page,
          data,
          backwards: page < (prev?.page ?? 0),
        }))
      },
      (error) => {
        if (!ctrl.signal.aborted)
          setResult({ key, owner, page, error: errText(error) })
      }
    )
    return () => ctrl.abort()
  }, [key, user.id, query, typing, page, foil])

  return (
    <FlatDialog title="从卡册分享" className="chat-picker" onClose={onClose}>
      <div className="chat-picker__search">
        <CardSearch
          value={search}
          placeholder="搜索卡名"
          onChange={(value) => {
            setSearch(value)
            go(0)
          }}
        />
        <button
          className="arc-btn"
          aria-pressed={foil}
          onClick={() => {
            setFoil(!foil)
            go(0)
          }}
        >
          <LuSparkles />
          仅闪卡
        </button>
      </div>
      <div className="chat-picker__results" aria-busy={pending}>
        <div
          key={shown?.key}
          className="chat-picker__cards"
          data-back={shown?.backwards || undefined}
        >
          {pending && !data && <p role="status">读取卡册中…</p>}
          {!pending && shown?.error && (
            <div role="alert">
              {shown.error}
              <button className="chat-link" onClick={() => retry((n) => n + 1)}>
                重试
              </button>
            </div>
          )}
          {data && !data.rows.length && <p>没有符合条件的卡牌</p>}
          {data?.rows.map((card) => (
            <button
              key={card.userCardId}
              className="chat-picker__card chat-card-link"
              data-rarity={card.rarity}
              data-foil={card.foil || undefined}
              style={{ "--rarity": RARITY_COLOR[card.rarity] } as CSSProperties}
              disabled={pending || !card.uuid}
              onClick={() => card.uuid && choose(card.uuid)}
            >
              <span className="chat-card-art" aria-hidden>
                {Array.from(card.name)[0]}
                {card.art && (
                  <img
                    src={card.art}
                    alt=""
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.hidden = true
                    }}
                  />
                )}
              </span>
              <span className="chat-card-summary">
                <b title={card.name}>{card.name}</b>
                <small>
                  {rarityName(card.rarity, locale)} · Lv.{card.level}
                </small>
                <span className="chat-picker__serial">
                  {card.serial ? `#${card.serial}` : ""}
                  {card.foil && (
                    <em>
                      <LuSparkles />
                      闪卡
                    </em>
                  )}
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className="chat-picker__footer">
        <span role="status">
          <LuLayers />
          {pending ? "读取中…" : `共 ${data?.total ?? 0} 张`}
          <span> · 选中加入草稿</span>
        </span>
        <CardPager
          page={shown?.page ?? 0}
          pageCount={Math.ceil((data?.total ?? 0) / LIMIT)}
          pending={pending}
          onChange={go}
        />
      </div>
    </FlatDialog>
  )
}
