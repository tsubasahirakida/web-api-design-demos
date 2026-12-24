import { Hono } from 'hono'
import { z } from 'zod'
import type { Store } from './store.js'

const reservationBody = z.object({ userId: z.string().min(1) })

export function restApp(store: Store) {
  return new Hono()
    .get('/events/:id', (c) => {
      const event = store.findEvent(c.req.param('id'))
      if (!event) return c.json({ title: 'Not Found' }, 404)
      return c.json(event)
    })
    .post('/events/:id/reservations', async (c) => {
      const body = reservationBody.safeParse(
        await c.req.json().catch(() => null),
      )
      if (!body.success) return c.json({ title: 'Bad Request' }, 400)

      const result = store.reserve(c.req.param('id'), body.data.userId)
      if (!result.ok) {
        return result.reason === 'not_found'
          ? c.json({ title: 'Not Found' }, 404)
          : c.json({ title: 'Conflict' }, 409)
      }
      c.header('Location', `/reservations/${result.reservationId}`)
      return c.json({ id: result.reservationId }, 201)
    })
}
