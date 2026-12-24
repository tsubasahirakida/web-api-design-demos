// データと操作（保存はメモリ）。REST、tRPC、JSON-RPC が共有する

export type ReserveFailure = 'not_found' | 'full' | 'already' | 'key_reused'

export type ReserveResult =
  { ok: true; reservationId: string } | { ok: false; reason: ReserveFailure }

export type ReserveInput = {
  eventId: string
  userId: string
  requestId: string
}

export function createStore() {
  const events = [
    { id: 'evt_1', title: 'API 設計の勉強会', capacity: 20, reservedCount: 20 },
    { id: 'evt_2', title: '型の勉強会', capacity: 20, reservedCount: 12 },
  ]
  const reservations: { eventId: string; userId: string }[] = []
  // requestId は利用者と操作ごとに区切り、要求の中身と結果を持つ
  const records = new Map<string, { eventId: string; result: ReserveResult }>()

  const findEvent = (id: string) => events.find((e) => e.id === id)

  function decide(eventId: string, userId: string): ReserveResult {
    const event = findEvent(eventId)
    if (!event) return { ok: false, reason: 'not_found' }
    const already = reservations.some(
      (r) => r.eventId === eventId && r.userId === userId,
    )
    if (already) return { ok: false, reason: 'already' }
    if (event.reservedCount >= event.capacity) {
      return { ok: false, reason: 'full' }
    }
    event.reservedCount += 1
    reservations.push({ eventId, userId })
    return { ok: true, reservationId: `rsv_${reservations.length}` }
  }

  return {
    findEvent,
    // userId を要求から受け取るのは、認証を省いたデモだから
    // この関数は await を挟まないので、記録と予約はまとめて確定する
    reserve({ eventId, userId, requestId }: ReserveInput): ReserveResult {
      const key = JSON.stringify([userId, 'reservation.create', requestId])
      const record = records.get(key)
      if (record) {
        if (record.eventId !== eventId) {
          return { ok: false, reason: 'key_reused' }
        }
        return record.result
      }
      const result = decide(eventId, userId)
      records.set(key, { eventId, result })
      return result
    },
  }
}

export type Store = ReturnType<typeof createStore>
