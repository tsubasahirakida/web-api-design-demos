// 変更を1つずつ入れたサーバ。比較のための実装で、版管理はしていない
import { Hono } from 'hono'
import { z } from 'zod'

export type Change =
  | 'none'
  | 'add-response-field'
  | 'remove-response-field'
  | 'change-type'
  | 'nullable-response'
  | 'add-response-value'
  | 'add-optional-request'
  | 'add-required-request'
  | 'accept-more-values'
  | 'accept-stored-value'
  | 'tighten-request'
  | 'change-default-order'
  | 'lower-default-limit'

const events = [
  { id: 'evt_1', title: 'API 設計の勉強会', startsAt: '2027-04-01T10:00:00Z' },
  { id: 'evt_2', title: '型の勉強会', startsAt: '2027-04-08T10:00:00Z' },
  { id: 'evt_3', title: 'HTTP の勉強会', startsAt: '2027-04-15T10:00:00Z' },
]

export function createChangedApp(change: Change) {
  const app = new Hono()

  app.get('/events/evt_1', (c) => {
    const body: Record<string, unknown> = {
      id: 'evt_1',
      title: 'API 設計の勉強会',
      capacity: 20,
      reservedCount: 12,
      status: 'open',
    }
    if (change === 'add-response-field') body.venue = '東京・渋谷'
    if (change === 'remove-response-field') delete body.reservedCount
    if (change === 'change-type') body.capacity = '20'
    // 「定員なし」を表せるようにした
    if (change === 'nullable-response') body.capacity = null
    if (change === 'add-response-value') {
      body.reservedCount = 20
      body.status = 'full'
    }
    return c.json(body)
  })

  app.get('/events', (c) => {
    const sorted =
      change === 'change-default-order' ? [...events].reverse() : events
    const limit = change === 'lower-default-limit' ? 2 : 20
    return c.json({ items: sorted.slice(0, limit), nextCursor: null })
  })

  const noteMax = change === 'tighten-request' ? 10 : 100
  // attendance は保存して、予約の一覧に出る。reminder は要求でだけ使う
  const attendance =
    change === 'accept-stored-value' ? ['onsite', 'online'] : ['onsite']
  const reminder =
    change === 'accept-more-values' ? ['email', 'push'] : ['email']
  const reservation = z.strictObject({
    attendance: z.enum(attendance),
    reminder: z.enum(reminder).optional(),
    note: z.string().max(noteMax).optional(),
    ...(change === 'add-optional-request' && {
      dietary: z.string().optional(),
    }),
    ...(change === 'add-required-request' && { attendeeName: z.string() }),
  })

  const stored = [{ id: 'rsv_0', attendance: 'onsite' }]

  app.get('/events/evt_1/reservations', (c) => c.json({ items: stored }))

  app.post('/events/evt_1/reservations', async (c) => {
    const json: unknown = await c.req.json().catch(() => undefined)
    const body = reservation.safeParse(json)
    if (!body.success) return c.json({ title: 'Invalid input' }, 422)
    const id = `rsv_${stored.length}`
    stored.push({ id, attendance: String(body.data.attendance) })
    return c.json({ id }, 201)
  })

  return app
}
