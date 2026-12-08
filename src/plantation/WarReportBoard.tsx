import { useState } from "react"

import type { PlantationLogView } from "@choke/shared/plantation"

type LogKind = PlantationLogView["kind"]
type Filter = "all" | "social" | "harvest"

const NOTE_LABEL: Record<LogKind, string> = {
  plant: "播种",
  whip: "抽鞭子",
  harvest: "大丰收",
  unlock: "院子大事",
  workers: "打工趣闻",
  guard: "看门狗",
  friend: "串门",
  steal: "顺手偷菜",
  stolen: "被偷菜",
  bite: "被狗咬啦",
  "guard-bite": "看门示警",
}

const TILT = ["plant-note--tilt-a", "plant-note--tilt-b", "plant-note--tilt-c", "plant-note--tilt-d"]

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "social", label: "偷菜/鞭子" },
  { key: "harvest", label: "丰收/打工" },
]

const SOCIAL_KINDS: readonly LogKind[] = ["whip", "friend", "steal", "stolen", "bite", "guard", "guard-bite"]

function matches(kind: LogKind, filter: Filter): boolean {
  if (filter === "all") return true
  return SOCIAL_KINDS.includes(kind) === (filter === "social")
}

/** 农场动态：贴满便签的软木公告板，便签颜色按动作种类区分，倾斜角度按序号轮换 */
export function WarReportBoard({ logs }: { logs: PlantationLogView[] }) {
  const [filter, setFilter] = useState<Filter>("all")
  const shown = logs.filter((log) => matches(log.kind, filter))

  return (
    <section className="plant-board" aria-label="农场动态">
      <div className="plant-board__head">
        <strong className="plant-board__title">农场动态</strong>
        <div className="plant-board__filters">
          {FILTERS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={`plant-board__filter ${filter === tab.key ? "plant-board__filter--on" : ""}`}
              onClick={() => setFilter(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>
      <div className="plant-board__body">
        {shown.length === 0 ? (
          <p className="plant-board__empty">公告板还空着，快去抽一鞭子或串门顺点菜吧！</p>
        ) : (
          shown.map((log, index) => (
            <div key={log.id} className={`plant-note plant-note--${log.kind} ${TILT[index % TILT.length]}`}>
              <span className="plant-note__tape" aria-hidden="true" />
              <div className="plant-note__meta">
                <span className="plant-note__tag">{NOTE_LABEL[log.kind]}</span>
                <time className="plant-muted">{new Date(log.createdAt).toLocaleTimeString("zh-CN", { hour12: false })}</time>
              </div>
              <p className="plant-note__text">{log.message}</p>
            </div>
          ))
        )}
      </div>
    </section>
  )
}
