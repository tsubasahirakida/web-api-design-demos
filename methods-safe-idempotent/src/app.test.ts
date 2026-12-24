import { describe, expect, it } from 'vitest'
import { createApp } from './app.js'

type App = ReturnType<typeof createApp>

const send = (
  app: App,
  method: string,
  path: string,
  body?: unknown,
  type = 'application/json',
) =>
  app.request(path, {
    method,
    headers: { 'content-type': type },
    body: body === undefined ? null : JSON.stringify(body),
  })

describe('同じ要求を2回送る', () => {
  it('POST は予約が2件になる', async () => {
    const app = createApp()
    const path = '/events/evt_2/reservations'
    await send(app, 'POST', path, { userId: 'usr_1' })
    await send(app, 'POST', path, { userId: 'usr_1' })
    const res = await app.request(path)
    expect(((await res.json()) as { items: unknown[] }).items).toHaveLength(2)
  })

  it('PUT は参加者が1人のまま', async () => {
    const app = createApp()
    const path = '/events/evt_2/attendees/usr_1'
    expect((await send(app, 'PUT', path)).status).toBe(201)
    expect((await send(app, 'PUT', path)).status).toBe(204)
    const res = await app.request('/events/evt_2/attendees')
    expect(await res.json()).toEqual({ items: ['usr_1'] })
  })

  it('DELETE の2回目は 404', async () => {
    const app = createApp()
    expect((await send(app, 'DELETE', '/exports/exp_1')).status).toBe(204)
    expect((await send(app, 'DELETE', '/exports/exp_1')).status).toBe(404)
  })
})

describe('更新', () => {
  it('venue を含まない PUT は、venue を消す', async () => {
    const app = createApp()
    const res = await send(app, 'PUT', '/events/evt_2', {
      title: '新しい名前',
      capacity: 20,
    })
    expect(await res.json()).toMatchObject({ venue: null })
  })

  it('受け取った JSON をそのまま書き戻せば、venue は残る', async () => {
    const app = createApp()
    const event = (await (await app.request('/events/evt_2')).json()) as object
    const res = await send(app, 'PUT', '/events/evt_2', {
      ...event,
      title: '新しい名前',
    })
    expect(await res.json()).toMatchObject({ venue: '東京・渋谷' })
  })

  it('PATCH は書いた項目だけを変える', async () => {
    const res = await send(
      createApp(),
      'PATCH',
      '/events/evt_2',
      { title: '新しい名前' },
      'application/merge-patch+json',
    )
    expect(await res.json()).toMatchObject({ venue: '東京・渋谷' })
  })

  it('PATCH の形式が違えば 415', async () => {
    const res = await send(createApp(), 'PATCH', '/events/evt_2', {})
    expect(res.status).toBe(415)
  })
})

it('QUERY で検索でき、応答で対応する形式を知らせる', async () => {
  const res = await send(createApp(), 'QUERY', '/events', {
    titleContains: '型',
  })
  expect(res.status).toBe(200)
  expect(res.headers.get('accept-query')).toBe('"application/json"')
})
