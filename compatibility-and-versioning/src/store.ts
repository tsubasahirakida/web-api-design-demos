// 新しい形：勉強会は、1つ以上の開催回（session）を持つ
export type Session = {
  id: string
  startsAt: string
  capacity: number
  reservedCount: number
}

export type Event = { id: string; title: string; sessions: Session[] }

export function createStore() {
  const events: Event[] = [
    {
      id: 'evt_1',
      title: 'API 設計の勉強会',
      sessions: [
        {
          id: 'ses_1',
          startsAt: '2027-04-01T10:00:00Z',
          capacity: 20,
          reservedCount: 12,
        },
      ],
    },
    {
      id: 'evt_2',
      title: '型の勉強会（全2回）',
      sessions: [
        {
          id: 'ses_2',
          startsAt: '2027-04-08T10:00:00Z',
          capacity: 20,
          reservedCount: 20,
        },
        {
          id: 'ses_3',
          startsAt: '2027-04-15T10:00:00Z',
          capacity: 20,
          reservedCount: 3,
        },
      ],
    },
  ]
  let reservations = 0

  return {
    findEvent: (id: string) => events.find((e) => e.id === id),
    // 予約の規則は、ここ1か所にだけ書く
    reserve(session: Session) {
      if (session.reservedCount >= session.capacity) return undefined
      session.reservedCount += 1
      reservations += 1
      return `rsv_${reservations}`
    },
  }
}
