// この章のデータ（保存はメモリ）
export type EventRecord = {
  id: string
  title: string
  capacity: number
  reservedCount: number
  organizerId: string
}

export type ReservationRecord = { id: string; eventId: string; userId: string }

// usr_9 の名前は、別のサービスから取れない
export async function fetchOrganizerName(id: string): Promise<string> {
  await Promise.resolve()
  if (id === 'usr_9') throw new Error('connect ECONNREFUSED organizer-service')
  return '鈴木'
}

export function createStore() {
  const event = (
    id: string,
    title: string,
    reservedCount: number,
    organizerId = 'usr_1',
  ): EventRecord => ({
    id,
    title,
    capacity: 20,
    reservedCount,
    organizerId,
  })
  const events = [
    event('evt_1', 'API 設計の勉強会', 20), // 満席
    event('evt_2', '型の勉強会', 5, 'usr_9'), // 主催者の名前が取れない
    event('evt_3', 'テストの勉強会', 5), // 予約済み
    event('evt_4', '設計の読書会', 5),
    // 次の3件は、種類を足したスキーマだけで使う
    event('evt_limit', '上限の確認', 5),
    event('evt_wait', 'キャンセル待ちの確認', 20),
    event('evt_closed', '締め切りの確認', 5),
  ]
  const reservations: ReservationRecord[] = [
    { id: 'rsv_1', eventId: 'evt_3', userId: 'usr_2' },
  ]

  return {
    events,
    reservations,
    findEvent: (id: string) => events.find((e) => e.id === id),
    findReservation: (eventId: string, userId: string) =>
      reservations.find((r) => r.eventId === eventId && r.userId === userId),
    add(eventId: string, userId: string) {
      const reservation = {
        id: `rsv_${reservations.length + 1}`,
        eventId,
        userId,
      }
      reservations.push(reservation)
      return reservation
    },
  }
}

export type Store = ReturnType<typeof createStore>
