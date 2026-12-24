// 受け手の保存先。デモではメモリだが、再起動しても残るものの代わり
export type Reservation = { status: string; version: number }

export type WebhookEvent = {
  type: string
  timestamp: string
  data: unknown // 形は種類ごとに違う
}

export type InboxItem = { event: WebhookEvent; done: boolean }

export function createDb() {
  return {
    seen: new Set<string>(), // 受け取った webhook-id
    inbox: new Map<string, InboxItem>(), // webhook-id → 通知
    reservations: new Map<string, Reservation>(),
    mails: [] as string[], // 参加者へのメール（業務の処理の代わり）
  }
}
export type Db = ReturnType<typeof createDb>
