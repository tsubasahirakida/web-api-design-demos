import { z } from 'zod'

const reservation = z.object({ id: z.string(), status: z.string() })

// 「取り消し済み」でなければ、予約済みと見なす
export function oldLabel(status: string): string {
  return status === 'cancelled' ? '取り消し済み' : '予約済み'
}

// 知らない値は、知らない値として扱う
export function tolerantLabel(status: string): string {
  switch (status) {
    case 'reserved':
      return '予約済み'
    case 'cancelled':
      return '取り消し済み'
    default:
      return '状態を確認できません（アプリを更新してください）'
  }
}

export async function fetchStatus(baseUrl: string) {
  const res = await fetch(`${baseUrl}/reservations/rsv_1`)
  return reservation.parse(await res.json()).status
}
