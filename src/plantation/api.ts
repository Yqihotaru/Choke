import type { CropId, PlantationView, WorkerSnapshot } from "@choke/shared/plantation"

import { request } from "@/desk/session/api"

export type PlantationPayload = PlantationView & { coins: number; expPool: number }

/** 打工席下标：0、1 是两个工位，2 是看门狗窝 */
export const GUARD_SEAT = 2

export interface Gained {
  coins: number
  expPool: number
  normalPacks: number
  displayPp: number
}

export interface HarvestResult {
  plantation: PlantationView
  gained: Gained
  coins: number
  expPool: number
}

export interface HarvestAllResult extends HarvestResult {
  harvestedCount: number
}

export interface WhipResult {
  plantation: PlantationView
  quote: string
  boostedMs: number
}

const base = (userId: string) => `/api/users/${userId}/plantation`

export function fetchPlantation(userId: string, signal?: AbortSignal): Promise<PlantationPayload> {
  return request<PlantationPayload>(base(userId), { signal })
}

export function unlockPlot(userId: string): Promise<{ plantation: PlantationView; coins: number }> {
  return request(`${base(userId)}/unlock-plot`, { method: "POST" })
}

export function plantCrop(userId: string, slot: number, cropId: CropId): Promise<{ plantation: PlantationView; coins: number }> {
  return request(`${base(userId)}/plant`, jsonInit("POST", { slot, cropId }))
}

export function whipPlot(userId: string, slot: number): Promise<WhipResult> {
  return request(`${base(userId)}/whip`, jsonInit("POST", { slot }))
}

export function harvestPlot(userId: string, slot: number): Promise<HarvestResult> {
  return request(`${base(userId)}/harvest`, jsonInit("POST", { slot }))
}

export function harvestAllPlots(userId: string): Promise<HarvestAllResult> {
  return request(`${base(userId)}/harvest-all`, { method: "POST" })
}

/** 不传 guardCardId 表示不动看门狗；传 null 表示撤下 */
export function setPlantationWorkers(
  userId: string,
  cardIds: number[],
  guardCardId?: number | null,
): Promise<{ plantation: PlantationView }> {
  return request(
    `${base(userId)}/workers`,
    jsonInit("PUT", guardCardId === undefined ? { cardIds } : { cardIds, guardCardId }),
  )
}

export type { WorkerSnapshot }

/** 设置个人签名（最多 SIGNATURE_MAX_LENGTH 字，空串表示清空） */
export function setPlantationSignature(userId: string, signature: string): Promise<{ plantation: PlantationView }> {
  return request(`${base(userId)}/signature`, jsonInit("PUT", { signature }))
}

export function jsonInit(method: "POST" | "PUT", body: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }
}
