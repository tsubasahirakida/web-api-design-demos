// 4つの形式が共有するデータと操作（保存はメモリ）

export type StudyEvent = {
  id: string
  title: string
  capacity: number
  reservedCount: number
}

export type ReserveResult =
  | { ok: true; reservationId: string }
  | { ok: false; reason: 'not_found' | 'full' }

export function createStore() {
  const events: StudyEvent[] = [
    { id: 'evt_1', title: 'API 設計の勉強会', capacity: 20, reservedCount: 20 },
    { id: 'evt_2', title: '型の勉強会', capacity: 20, reservedCount: 12 },
  ]
  const reservations: { id: string; eventId: string; userId: string }[] = []

  const findEvent = (id: string) => events.find((e) => e.id === id)

  return {
    findEvent,
    // userId を要求から受け取るのは、認証を省いたデモだから
    reserve(eventId: string, userId: string): ReserveResult {
      const event = findEvent(eventId)
      if (!event) return { ok: false, reason: 'not_found' }
      if (event.reservedCount >= event.capacity) {
        return { ok: false, reason: 'full' }
      }
      event.reservedCount += 1
      const id = `rsv_${reservations.length + 1}`
      reservations.push({ id, eventId, userId })
      return { ok: true, reservationId: id }
    },
  }
}

export type Store = ReturnType<typeof createStore>
