// データと、持ち主を条件に入れた検索
export type Event = {
  id: string
  title: string
  description: string
  capacity: number
  organizerId: string
  version: number
}

export type Reservation = {
  id: string
  eventId: string
  userId: string
  status: 'reserved' | 'cancelled'
}

export function createStore(checkOwner: boolean) {
  const events: Event[] = [
    {
      id: 'evt_1',
      title: 'API 設計の勉強会',
      description: '持ち物：ノートPC',
      capacity: 20,
      organizerId: 'usr_3',
      version: 1,
    },
    {
      id: 'evt_2',
      title: '型の勉強会',
      description: '',
      capacity: 20,
      organizerId: 'usr_4',
      version: 1,
    },
  ]
  const reservations: Reservation[] = [
    { id: 'rsv_1', eventId: 'evt_1', userId: 'usr_1', status: 'reserved' },
    { id: 'rsv_2', eventId: 'evt_1', userId: 'usr_2', status: 'reserved' },
  ]
  // 参加者一覧の書き出し
  const exports = [{ id: 'exp_1', eventId: 'evt_1' }]

  const findEvent = (id: string) => events.find((e) => e.id === id)
  // 「この人がこの勉強会の主催者か」は、書き出しの作成者ではなく今の主催者で決める
  const isOrganizer = (eventId: string, userId: string) =>
    findEvent(eventId)?.organizerId === userId

  return {
    findEvent,
    isOrganizer,
    // 読んでよい相手（本人か、勉強会の主催者）を、検索の条件に入れる
    findReservation: (id: string, viewerId: string) =>
      reservations.find(
        (r) =>
          r.id === id &&
          (!checkOwner ||
            r.userId === viewerId ||
            isOrganizer(r.eventId, viewerId)),
      ),
    reservationsOfEvent: (eventId: string) =>
      reservations.filter((r) => r.eventId === eventId),
    reservationsOfUser: (userId: string) =>
      reservations.filter((r) => r.userId === userId),
    findExport: (id: string, viewerId: string) =>
      exports.find(
        (x) => x.id === id && (!checkOwner || isOrganizer(x.eventId, viewerId)),
      ),
    addExport(eventId: string) {
      const created = { id: `exp_${exports.length + 1}`, eventId }
      exports.push(created)
      return created
    },
  }
}
