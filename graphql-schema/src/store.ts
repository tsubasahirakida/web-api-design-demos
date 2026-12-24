// この章のデータ（保存はメモリ）
export type UserRecord = { id: string; name: string }

export type EventRecord = {
  id: string
  slug: string
  title: string
  startsAt: string
  capacity: number
  reservedCount: number
  description: string
  organizerId: string
}

export type ReservationRecord = {
  id: string
  eventId: string
  userId: string
  reservedAt: string
  status: 'RESERVED' | 'CANCELLED'
}

export function createStore() {
  const users: UserRecord[] = [
    { id: 'usr_1', name: '佐藤' },
    { id: 'usr_3', name: '鈴木' },
    { id: 'usr_4', name: '高橋' },
  ]
  const events: EventRecord[] = [
    {
      id: 'evt_1',
      slug: 'api-design',
      title: 'API 設計の勉強会',
      startsAt: '2027-04-01T19:00:00+09:00',
      capacity: 20,
      reservedCount: 20,
      description:
        'Web API の URL、エラー、再送の決め方を話し合います。持ち物はノートPCです。',
      organizerId: 'usr_3',
    },
    {
      id: 'evt_2',
      slug: 'types',
      title: '型の勉強会',
      startsAt: '2027-04-08T19:00:00+09:00',
      capacity: 20,
      reservedCount: 12,
      description:
        'TypeScript の型で表せることと、実行時の検証が要ることを分けて考えます。',
      organizerId: 'usr_4',
    },
    {
      id: 'evt_3',
      slug: 'testing',
      title: 'テストの勉強会',
      startsAt: '2027-04-15T19:00:00+09:00',
      capacity: 30,
      reservedCount: 3,
      description:
        '壊れる変更をテストで止める方法を、実際のコードで確かめます。',
      organizerId: 'usr_3',
    },
  ]
  const reservations: ReservationRecord[] = [
    {
      id: 'rsv_1',
      eventId: 'evt_1',
      userId: 'usr_1',
      reservedAt: '2027-03-01T03:00:00Z',
      status: 'RESERVED',
    },
  ]

  const findUser = (id: string) => users.find((u) => u.id === id)
  const findEvent = (id: string) => events.find((e) => e.id === id)

  return {
    findUser,
    findEvent,
    findEventBySlug: (slug: string) => events.find((e) => e.slug === slug),
    // 開始時刻と ID の順。ここでは件数が少ないので、全件を並べ替える
    listEvents: () =>
      [...events].sort(
        (a, b) =>
          Date.parse(a.startsAt) - Date.parse(b.startsAt) ||
          a.id.localeCompare(b.id),
      ),
    // 予約は、持ち主の条件を付けて探す
    reservationsOf: (userId: string) =>
      reservations.filter((r) => r.userId === userId),
    // 取り消しは、本人の予約だけ
    cancel(reservationId: string, userId: string) {
      const found = reservations.find(
        (r) => r.id === reservationId && r.userId === userId,
      )
      if (!found || found.status !== 'RESERVED') return undefined
      found.status = 'CANCELLED'
      const event = findEvent(found.eventId)
      if (event) event.reservedCount -= 1
      return found
    },
  }
}

export type Store = ReturnType<typeof createStore>
