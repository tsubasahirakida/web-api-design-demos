import { Hono, type Context } from 'hono'
import { z } from 'zod'

export type StudyEvent = {
  id: string
  title: string
  capacity: number
  venue: string | null // あとから足した項目（会場）
}

// PUT は全体の置き換え。書かれていない venue は「ない」になる
const replaceBody = z.object({
  title: z.string().min(1),
  capacity: z.int().positive(),
  venue: z.string().nullable().default(null),
})

// JSON Merge Patch（RFC 7396）。書いた項目だけを変え、null は「消す」
const patchBody = z.strictObject({
  title: z.string().min(1).optional(),
  capacity: z.int().positive().optional(),
  venue: z.string().nullable().optional(),
})

const reservationBody = z.object({ userId: z.string().min(1) })
const searchBody = z.strictObject({
  titleContains: z.string().default(''),
  minCapacity: z.int().nonnegative().default(0),
})

// JSON として読めなければ undefined
const readJson = (c: Context): Promise<unknown> =>
  c.req.json().catch(() => undefined)

const mediaType = (c: Context) =>
  c.req.header('content-type')?.split(';')[0]?.trim().toLowerCase()

// 呼ぶたびに、新しいデータ（メモリ）を持つアプリを作る
export function createApp() {
  const events = new Map<string, StudyEvent>([
    [
      'evt_2',
      { id: 'evt_2', title: '型の勉強会', capacity: 20, venue: '東京・渋谷' },
    ],
  ])
  const reservations: { id: string; eventId: string; userId: string }[] = []
  const attendees = new Set<string>()
  const exports = new Set(['exp_1'])
  const app = new Hono()

  app.get('/events/:id', (c) => {
    const event = events.get(c.req.param('id'))
    return event ? c.json(event) : c.json({ title: 'Not Found' }, 404)
  })

  // POST：呼ぶたびに、新しい予約ができる（重複は確かめていない）
  app.post('/events/:id/reservations', async (c) => {
    const body = reservationBody.safeParse(await readJson(c))
    if (!body.success) return c.json({ title: 'Bad Request' }, 400)
    const reservation = {
      id: `rsv_${reservations.length + 1}`,
      eventId: c.req.param('id'),
      userId: body.data.userId,
    }
    reservations.push(reservation)
    return c.json(reservation, 201)
  })
  app.get('/events/:id/reservations', (c) =>
    c.json({
      items: reservations.filter((r) => r.eventId === c.req.param('id')),
    }),
  )

  // PUT：URL が「この勉強会の、この人」を指す。何度呼んでも参加者は1人
  app.put('/events/:id/attendees/:userId', (c) => {
    const key = `${c.req.param('id')}/${c.req.param('userId')}`
    const created = !attendees.has(key)
    attendees.add(key)
    return c.body(null, created ? 201 : 204)
  })
  app.get('/events/:id/attendees', (c) => {
    const prefix = `${c.req.param('id')}/`
    const items = [...attendees]
      .filter((key) => key.startsWith(prefix))
      .map((key) => key.slice(prefix.length))
    return c.json({ items })
  })

  app.delete('/exports/:id', (c) =>
    exports.delete(c.req.param('id'))
      ? c.body(null, 204)
      : c.json({ title: 'Not Found' }, 404),
  )

  app.put('/events/:id', async (c) => {
    const id = c.req.param('id')
    if (!events.has(id)) return c.json({ title: 'Not Found' }, 404)
    const body = replaceBody.safeParse(await readJson(c))
    if (!body.success) return c.json({ title: 'Unprocessable Content' }, 422)
    const event = { id, ...body.data }
    events.set(id, event)
    return c.json(event)
  })

  app.patch('/events/:id', async (c) => {
    const current = events.get(c.req.param('id'))
    if (!current) return c.json({ title: 'Not Found' }, 404)
    if (mediaType(c) !== 'application/merge-patch+json') {
      return c.json({ title: 'Unsupported Media Type' }, 415)
    }
    const body = patchBody.safeParse(await readJson(c))
    if (!body.success) return c.json({ title: 'Unprocessable Content' }, 422)
    const { title, capacity, venue } = body.data
    const event: StudyEvent = {
      id: current.id,
      title: title ?? current.title,
      capacity: capacity ?? current.capacity,
      venue: venue === undefined ? current.venue : venue,
    }
    events.set(event.id, event)
    return c.json(event)
  })

  // QUERY：本文に条件を書く検索。安全で冪等（RFC 10008）
  app.on('QUERY', '/events', async (c) => {
    c.header('Accept-Query', '"application/json"')
    // Content-Type がない、または対応しない形式は、失敗させる
    const type = mediaType(c)
    if (!type) return c.json({ title: 'Bad Request' }, 400)
    if (type !== 'application/json') {
      return c.json({ title: 'Unsupported Media Type' }, 415)
    }
    const json = await readJson(c)
    if (json === undefined) return c.json({ title: 'Bad Request' }, 400)
    const body = searchBody.safeParse(json)
    if (!body.success) return c.json({ title: 'Unprocessable Content' }, 422)
    const { titleContains, minCapacity } = body.data
    const items = [...events.values()].filter(
      (e) => e.title.includes(titleContains) && e.capacity >= minCapacity,
    )
    return c.json({ items })
  })

  return app
}
