import type { FriendFarmView, FriendSummary, PlantationView } from "@choke/shared/plantation"

import { request } from "@/desk/session/api"

import { jsonInit } from "./api"

export type { FriendFarmView, FriendSummary }

export interface StealLoot {
  coins: number
  expPool: number
  displayPp: number
}

export type StealResult =
  | {
      bitten: true
      penalty: number
      dogName: string
      dogCardId: string
      cropName: string
      friendName: string
      swollenUntil: number
      plantation: PlantationView
    }
  | {
      bitten: false
      percent: number
      loot: StealLoot
      friendName: string
      plantation: PlantationView
    }

const base = (userId: string) => `/api/users/${userId}/plantation/friends`

export async function fetchFriends(userId: string, signal?: AbortSignal): Promise<FriendSummary[]> {
  const res = await request<{ friends: FriendSummary[] }>(base(userId), { signal })
  return res.friends
}

export function addFriend(userId: string, publicId: number): Promise<{ added: boolean }> {
  return request(base(userId), jsonInit("POST", { publicId }))
}

export function fetchFriendFarm(userId: string, friendId: string, signal?: AbortSignal): Promise<FriendFarmView> {
  return request(`${base(userId)}/${friendId}`, { signal })
}

export function whipFriendPlot(
  userId: string,
  friendId: string,
  slot: number,
): Promise<{ plantation: PlantationView; quote: string; boostedMs: number }> {
  return request(`${base(userId)}/${friendId}/whip`, jsonInit("POST", { slot }))
}

export function stealFriendPlot(userId: string, friendId: string, slot: number): Promise<StealResult> {
  return request(`${base(userId)}/${friendId}/steal`, jsonInit("POST", { slot }))
}
