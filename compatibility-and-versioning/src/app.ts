// /v1（古い形）と /v2（新しい形）を、同じ処理の上で動かす
import { Hono, type Context } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'
import { problem } from './problem.js'
import { createStore, type Session } from './store.js'
import { toV1 } from './v1.js'

export const lifecycle = {
  deprecatedAt: new Date('2027-01-01T00:00:00Z'),
  // 短時間だけ止める時間帯
  brownouts: [
    [new Date('2027-06-01T02:00:00Z'), new Date('2027-06-01T03:00:00Z')],
  ] as const,
  sunsetAt: new Date('2027-07-01T00:00:00Z'),
  guide: 'https://example.com/docs/migrate-to-v2',
}

export type Options = {
  now?: () => Date
  // v1 を誰が呼んでいるかの記録
  usage?: Map<string, number>
}

const reservationV2 = z.strictObject({ sessionId: z.string() })

export function createApp(options: Options = {}) {
  const { now = () => new Date(), usage = new Map<string, number>() } = options
  const { deprecatedAt, brownouts, sunsetAt, guide } = lifecycle
  const store = createStore()
  const app = new Hono()

  // /v1 の要求だけを通る。記録、予告のヘッダー、停止
  const retiring = createMiddleware(async (c, next) => {
    const client = c.req.header('user-agent') ?? 'unknown'
    usage.set(client, (usage.get(client) ?? 0) + 1)
    const time = now()
    // RFC 9745 は「@ と UNIX 時刻」、RFC 8594 は HTTP の日付
    const headers = {
      deprecation: `@${deprecatedAt.getTime() / 1000}`,
      sunset: sunsetAt.toUTCString(),
      link: `<${guide}>; rel="deprecation"`,
    }
    if (time >= sunsetAt) {
      return problem(c, 410, {
        detail: `v1 は終了しました。移行先: ${guide}`,
        headers: { ...headers, 'cache-control': 'no-store' },
      })
    }
    const stop = brownouts.find(([from, to]) => time >= from && time < to)
    if (stop) {
      const seconds = Math.ceil((stop[1].getTime() - time.getTime()) / 1000)
      // 混雑の 503 と、見分けられるようにする
      return problem(c, 503, {
        type: 'https://example.com/problems/version-retiring',
        title: 'Version is being retired',
        detail: `v1 は終了予定です。移行先: ${guide}`,
        headers: {
          ...headers,
          'retry-after': String(seconds),
          'cache-control': 'no-store',
        },
      })
    }
    for (const [name, value] of Object.entries(headers)) c.header(name, value)
    await next()
  })
  app.use('/v1/*', retiring)

  // 処理は1つ。版ごとに違うのは、入り口の読み方と出口の形だけ
  const reserve = (
    c: Context,
    session: Session,
    toBody: (id: string) => object,
  ) => {
    const id = store.reserve(session)
    if (!id) {
      return problem(c, 409, {
        type: 'https://example.com/problems/event-full',
        title: 'Event is full',
      })
    }
    return c.json(toBody(id), 201)
  }

  app.get('/v2/events/:eventId', (c) => {
    const event = store.findEvent(c.req.param('eventId'))
    if (!event) return problem(c, 404)
    return c.json(event)
  })

  app.post('/v2/events/:eventId/reservations', async (c) => {
    const event = store.findEvent(c.req.param('eventId'))
    if (!event) return problem(c, 404)
    const body = reservationV2.safeParse(await c.req.json().catch(() => null))
    const session = event.sessions.find((s) => s.id === body.data?.sessionId)
    if (!session) return problem(c, 422)
    return reserve(c, session, (id) => ({ id, sessionId: session.id }))
  })

  app.get('/v1/events/:eventId', (c) => {
    const event = store.findEvent(c.req.param('eventId'))
    const old = event && toV1(event)
    if (!old) return problem(c, 404)
    return c.json(old.body)
  })

  app.post('/v1/events/:eventId/reservations', (c) => {
    const event = store.findEvent(c.req.param('eventId'))
    const old = event && toV1(event)
    if (!old) return problem(c, 404)
    // v1 のクライアントは、開催回を知らない
    return reserve(c, old.session, (id) => ({ id, eventId: old.body.id }))
  })

  return app
}
