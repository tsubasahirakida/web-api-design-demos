import { Hono } from 'hono'
import { z } from 'zod'

// 'ok' 以外は、仕様を直さずに実装だけを変えた例
export type Variant =
  'ok' | 'capacity-as-string' | 'no-reserved-count' | 'leaks-email'

const noteRule = '100文字以内の文字列にしてください'
const reservationBody = z.object({
  note: z.string({ error: noteRule }).max(100, noteRule).optional(),
})

export function createApp(variant: Variant = 'ok') {
  const app = new Hono()

  // 第5章「ステータスとエラー」の形。extra は detail や errors
  const problem = (
    status: number,
    type: string,
    title: string,
    extra: object = {},
  ) =>
    new Response(JSON.stringify({ type, title, status, ...extra }), {
      status,
      headers: { 'content-type': 'application/problem+json' },
    })
  const notFound = () => problem(404, 'about:blank', 'Not Found')

  app.get('/events/:eventId', (c) => {
    if (c.req.param('eventId') !== 'evt_1') return notFound()
    const body: Record<string, unknown> = {
      id: 'evt_1',
      title: 'API 設計の勉強会',
      capacity: 20,
      reservedCount: 12,
    }
    if (variant === 'capacity-as-string') body.capacity = '20'
    if (variant === 'no-reserved-count') delete body.reservedCount
    if (variant === 'leaks-email') body.organizerEmail = 'organizer@example.com'
    return c.json(body)
  })

  app.post('/events/:eventId/reservations', async (c) => {
    const eventId = c.req.param('eventId')
    if (eventId !== 'evt_1') return notFound()
    let json: unknown
    try {
      json = await c.req.json()
    } catch {
      return problem(
        400,
        'https://example.com/problems/invalid-json',
        'Invalid JSON',
        { detail: '本文を JSON として読めません' },
      )
    }
    const body = reservationBody.safeParse(json)
    if (!body.success) {
      return problem(
        422,
        'https://example.com/problems/validation-error',
        'Invalid input',
        {
          errors: body.error.issues.map((issue) => ({
            pointer: ['#', ...issue.path.map(String)].join('/'),
            detail: issue.message,
          })),
        },
      )
    }
    return c.json({ id: 'rsv_1', eventId, status: 'reserved' }, 201)
  })

  return app
}
