// 勉強会の一覧（メモリ）。デモの途中で足したり外したりする

export type StudyEvent = {
  id: string
  title: string
  startsAt: string
  capacity: number
}

export const event = (id: string, startsAt: string): StudyEvent => ({
  id,
  title: id === 'evt_1' ? 'API 設計の勉強会' : `勉強会 ${id}`,
  startsAt,
  capacity: 20,
})

// 開始時刻がすべて違うデータ
export const distinctTimes = () =>
  [1, 2, 3, 4, 5, 6].map((n) =>
    event(`evt_${n}`, `2027-04-0${n}T19:00:00+09:00`),
  )

// evt_2、evt_3、evt_4 が同じ時刻に始まるデータ
export const sameTimes = () =>
  [1, 2, 3, 4, 5, 6].map((n) =>
    event(`evt_${n}`, `2027-04-0${n >= 2 && n <= 4 ? 2 : n}T19:00:00+09:00`),
  )

export function createStore(initial: StudyEvent[] = distinctTimes()) {
  let events = [...initial]
  return {
    all: () => events,
    add: (added: StudyEvent) => {
      events.push(added)
    },
    remove: (id: string) => {
      events = events.filter((e) => e.id !== id)
    },
  }
}

export type Store = ReturnType<typeof createStore>
