import { randomUUID } from 'node:crypto'
import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { problem, problemTypes } from './problem.js'
import { newEvent, toErrors } from './validation.js'

export type Options = {
  // adhoc: 独自の形（文章だけ）、problem: Problem Details、ok200: 失敗も 200
  format: 'adhoc' | 'problem' | 'ok200'
  // 人向けの文章。v2 は、あとから言い回しを直した版
  wording: 'v1' | 'v2'
}

const messages = {
  v1: { full: 'この勉強会は満席です', reserved: 'この勉強会は予約済みです' },
  v2: { full: '定員に達しました', reserved: 'すでに申し込んでいます' },
}

const reservationBody = z.object({ userId: z.string().min(1) })

export function createApp(
  options: Options = { format: 'problem', wording: 'v1' },
) {
  const events = new Map([
    ['evt_1', { capacity: 20, reservedCount: 20 }],
    ['evt_2', { capacity: 20, reservedCount: 12 }],
  ])
  const reserved = new Set(['evt_2/usr_1'])
  const text = messages[options.wording]

  const conflict = (c: Context, kind: 'full' | 'reserved') => {
    if (options.format === 'adhoc') return c.json({ error: text[kind] }, 409)
    if (options.format === 'ok200') return c.json({ error: text[kind] }, 200)
    return kind === 'full'
      ? problem(c, 409, problemTypes.eventFull, 'Event is full', {
          detail: text.full,
        })
      : problem(c, 409, problemTypes.alreadyReserved, 'Already reserved', {
          detail: text.reserved,
        })
  }

  const app = new Hono()

  app.post('/events/:id/reservations', async (c) => {
    const json: unknown = await c.req.json().catch(() => undefined)
    if (json === undefined) {
      return problem(c, 400, problemTypes.invalidJson, 'Invalid JSON')
    }
    const body = reservationBody.safeParse(json)
    if (!body.success) {
      return problem(c, 422, problemTypes.validation, 'Invalid input', {
        errors: toErrors(body.error),
      })
    }
    const id = c.req.param('id')
    const event = events.get(id)
    if (!event) return problem(c, 404, problemTypes.blank, 'Not Found')

    const key = `${id}/${body.data.userId}`
    if (reserved.has(key)) return conflict(c, 'reserved')
    if (event.reservedCount >= event.capacity) return conflict(c, 'full')
    reserved.add(key)
    event.reservedCount += 1
    return c.json({ eventId: id, userId: body.data.userId }, 201)
  })

  app.post('/events', async (c) => {
    const json: unknown = await c.req.json().catch(() => undefined)
    if (json === undefined) {
      return problem(c, 400, problemTypes.invalidJson, 'Invalid JSON')
    }
    const body = newEvent.safeParse(json)
    if (!body.success) {
      // 誤りは1件ずつではなく、まとめて返す
      return problem(c, 422, problemTypes.validation, 'Invalid input', {
        errors: toErrors(body.error),
      })
    }
    return c.json({ id: 'evt_3', ...body.data }, 201)
  })

  // わざと内部の失敗を起こす（デモ用）
  app.get('/events/evt_broken', () => {
    throw new Error('SELECT * FROM events WHERE ... : connection refused')
  })

  app.notFound((c) => problem(c, 404, problemTypes.blank, 'Not Found'))
  app.onError((error, c) => {
    // 詳しい内容はログに残し、応答には調査用の ID だけを返す
    const requestId = randomUUID()
    console.log(`[server log] requestId=${requestId} ${error.message}`)
    return problem(c, 500, problemTypes.internal, 'Internal Server Error', {
      requestId,
    })
  })

  return app
}

// アプリの手前のプロキシが、自分でエラーを返す様子
export function createBrokenProxy() {
  return new Hono().all('*', (c) =>
    c.html('<html><body><h1>502 Bad Gateway</h1></body></html>', 502),
  )
}
