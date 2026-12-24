// 型は、仕様から作った generated/ を使う。手で書かない
import type { Event } from './generated/index.js'

export type { Event }

export const seatsLeft = (event: Event): number =>
  event.capacity - event.reservedCount

export async function fetchEvent(baseUrl: string): Promise<Event> {
  const res = await fetch(`${baseUrl}/events/evt_1`)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  // as は実行時には何も確かめない。応答が仕様どおりかは、契約の検査で守る
  return (await res.json()) as Event
}
