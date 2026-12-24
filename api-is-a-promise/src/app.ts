import { Hono } from 'hono'

// サーバが持っているデータ（保存はメモリ）
const events = [
  {
    id: 'evt_1',
    title: 'API 設計の勉強会',
    capacity: 20,
    reservedCount: 20,
    organizerEmail: 'organizer@example.com', // 応答には出さない
  },
]

type EventRecord = (typeof events)[number]

// 応答の形。original は公開済みの形、残りの2つは変更案
export const shapes = ['original', 'renamed', 'both'] as const
export type Shape = (typeof shapes)[number]

// 保存しているデータをそのまま返さず、出す項目を1つずつ書く
function toResponse(event: EventRecord, shape: Shape) {
  const { id, title, capacity, reservedCount } = event
  switch (shape) {
    case 'original':
      return { id, title, capacity, reservedCount }
    case 'renamed': // capacity を maxAttendees に変える
      return { id, title, maxAttendees: capacity, reservedCount }
    case 'both': // maxAttendees を足し、capacity も残す
      return {
        id,
        title,
        capacity,
        maxAttendees: capacity,
        reservedCount,
      }
  }
}

export function createApp(shape: Shape) {
  return new Hono().get('/events/:id', (c) => {
    const event = events.find((e) => e.id === c.req.param('id'))
    if (!event) return c.json({ title: 'Not Found' }, 404)
    return c.json(toResponse(event, shape))
  })
}
