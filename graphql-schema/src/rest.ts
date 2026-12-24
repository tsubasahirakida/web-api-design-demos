// 比べるための REST。リソースごとの URL と、画面専用の URL の2通り
import { Hono } from 'hono'
import { viewerOf } from './auth.js'
import type { EventRecord, Store } from './store.js'

const notFound = { title: 'Not Found' }

export function restRoutes(store: Store) {
  const app = new Hono()

  // リソースが持つ項目を、そのまま返す
  const eventBody = (e: EventRecord) => ({
    id: e.id,
    title: e.title,
    startsAt: e.startsAt,
    capacity: e.capacity,
    reservedCount: e.reservedCount,
    description: e.description,
    organizerId: e.organizerId,
  })
  const organizer = (id: string) => ({
    id,
    name: store.findUser(id)?.name ?? '',
  })
  const myReservation = (viewerId: string | undefined, eventId: string) => {
    const found = store
      .reservationsOf(viewerId ?? '')
      .find((r) => r.eventId === eventId && r.status === 'RESERVED')
    return found
      ? { id: found.id, status: found.status, canCancel: true }
      : null
  }

  app.get('/events', (c) =>
    c.json({
      items: store.listEvents().slice(0, 3).map(eventBody),
      nextCursor: null,
    }),
  )
  app.get('/events/:id', (c) => {
    const found = store.findEvent(c.req.param('id'))
    return found ? c.json(eventBody(found)) : c.json(notFound, 404)
  })
  app.get('/users/:id', (c) => {
    const found = store.findUser(c.req.param('id'))
    return found ? c.json(organizer(found.id)) : c.json(notFound, 404)
  })
  app.get('/users/:id/reservations', (c) => {
    // 本人の予約だけ（第10章）
    const viewerId = viewerOf(c.req.header('authorization'))
    if (viewerId !== c.req.param('id')) return c.json(notFound, 404)
    return c.json({
      items: store.reservationsOf(viewerId).map((r) => ({
        id: r.id,
        eventId: r.eventId,
        status: r.status,
        canCancel: r.status === 'RESERVED',
      })),
      nextCursor: null,
    })
  })

  // 画面専用の URL。画面が使う項目だけを、1回で返す
  app.get('/screens/event-list', (c) =>
    c.json({
      items: store
        .listEvents()
        .slice(0, 3)
        .map((e) => ({
          id: e.id,
          title: e.title,
          startsAt: e.startsAt,
          organizer: { name: organizer(e.organizerId).name },
        })),
      nextCursor: null,
    }),
  )
  app.get('/screens/event-detail/:id', (c) => {
    const e = store.findEvent(c.req.param('id'))
    if (!e) return c.json(notFound, 404)
    const viewerId = viewerOf(c.req.header('authorization'))
    return c.json({
      title: e.title,
      startsAt: e.startsAt,
      description: e.description,
      capacity: e.capacity,
      reservedCount: e.reservedCount,
      organizer: { name: organizer(e.organizerId).name },
      myReservation: myReservation(viewerId, e.id),
    })
  })

  return app
}
