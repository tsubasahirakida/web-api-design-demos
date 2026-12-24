import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { createApp } from './app.js'
import { backoffMs, reserveWithRetry } from './client.js'
import { listen } from './listen.js'
import { problemTypes } from './problem.js'

type App = ReturnType<typeof createApp>

const KEY = '"8e03978e-40d5-43e8-bc93-6894a57f9324"'

const reserve = (
  app: App,
  { key = KEY, eventId = 'evt_2', body = { userId: 'usr_1' } } = {},
) =>
  app.request(`/events/${eventId}/reservations`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': key },
    body: JSON.stringify(body),
  })

const count = async (app: App, eventId = 'evt_2') => {
  const res = await app.request(`/events/${eventId}/reservations`)
  return ((await res.json()) as { items: unknown[] }).items.length
}

describe('冪等キー', () => {
  it('同じキーは、同じ結果を返し、予約は1件', async () => {
    const app = createApp({ unique: false })
    const first = await reserve(app)
    const second = await reserve(app)
    expect(second.status).toBe(201)
    expect(await second.json()).toEqual(await first.json())
    expect(second.headers.get('location')).toBe('/reservations/rsv_1')
    expect(await count(app)).toBe(1)
  })

  it('別の勉強会に同じキーを使うと 422', async () => {
    const app = createApp()
    await reserve(app)
    expect((await reserve(app, { eventId: 'evt_3' })).status).toBe(422)
  })

  it('キーは利用者ごとに区切る', async () => {
    const app = createApp()
    await reserve(app)
    const other = await reserve(app, { body: { userId: 'usr_2' } })
    expect(await other.json()).toMatchObject({ userId: 'usr_2' })
  })

  it('読めない JSON は 400、入力の誤りは errors 付きの 422', async () => {
    const send = (body: string) =>
      createApp().request('/events/evt_2/reservations', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': KEY,
        },
        body,
      })
    const broken = await send('{')
    expect(broken.status).toBe(400)
    expect(await broken.json()).toMatchObject({
      type: problemTypes.invalidJson,
    })
    const invalid = await send('{"userId":""}')
    expect(invalid.status).toBe(422)
    expect(await invalid.json()).toMatchObject({
      errors: [{ pointer: '#/userId' }],
    })
  })

  it('引用符のないキーは 400', async () => {
    const res = await reserve(createApp(), { key: KEY.slice(1, -1) })
    expect(await res.json()).toMatchObject({
      type: problemTypes.keyMissing,
      status: 400,
    })
  })

  it('保存期間を過ぎた再送は、新しい要求になる', async () => {
    let time = 0
    const app = createApp({ unique: false, now: () => time })
    await reserve(app)
    time = 24 * 60 * 60 * 1000
    await reserve(app)
    expect(await count(app)).toBe(2)
  })

  it('処理に失敗したら、記録を残さない', async () => {
    let fail = true
    const app = createApp({
      beforeReserve: () =>
        fail
          ? Promise.reject(new Error('DB に接続できない'))
          : Promise.resolve(),
    })
    app.onError((_, c) => c.body(null, 500))
    expect((await reserve(app)).status).toBe(500)
    fail = false
    expect((await reserve(app)).status).toBe(201)
  })
})

describe('クライアント', () => {
  it('応答が失われても、同じキーの再送で予約は1件', async () => {
    const app = createApp({ unique: false, loseResponses: 1 })
    const server = await listen(app)
    try {
      const res = await reserveWithRetry({
        url: server.url,
        eventId: 'evt_2',
        userId: 'usr_1',
        keyFor: () => KEY.slice(1, -1),
        sleep: async () => {},
      })
      expect(res.state === 'done' && res.res.status).toBe(201)
      expect(await count(app)).toBe(1)
    } finally {
      await server.close()
    }
  })

  const withServer = async (
    app: App,
    scenario: (
      send: (resultUnknown?: boolean) => ReturnType<typeof reserveWithRetry>,
    ) => Promise<void>,
  ) => {
    const server = await listen(app)
    try {
      await scenario((resultUnknown) =>
        reserveWithRetry({
          url: server.url,
          eventId: 'evt_2',
          userId: 'usr_1',
          keyFor: () => KEY.slice(1, -1),
          resultUnknown,
          sleep: async () => {},
        }),
      )
    } finally {
      await server.close()
    }
  }

  it('応答なしのあとの 401 は、確定にしない', async () => {
    const app = createApp({ loseResponses: 1, unauthorizedAt: 2 })
    await withServer(app, async (send) => {
      expect(await send()).toEqual({ state: 'unknown', status: 401 })
      const again = await send(true)
      expect(again.state === 'done' && again.res.status).toBe(201)
      expect(await count(app)).toBe(1)
    })
  })

  it('408 のあとの 401 は、確定にしない', async () => {
    let posts = 0
    const app = new Hono().post('*', (c) =>
      c.body(null, ++posts === 1 ? 408 : 401),
    )
    await withServer(app, async (send) => {
      expect(await send()).toEqual({ state: 'unknown', status: 401 })
    })
  })

  it('不明を挟まない 401 は、実行されていないと分かる', async () => {
    await withServer(createApp({ unauthorizedAt: 1 }), async (send) => {
      const res = await send()
      expect(res.state === 'done' && res.res.status).toBe(401)
    })
  })

  it('前の結果が不明なら、401 は確定にしない', async () => {
    await withServer(createApp({ unauthorizedAt: 1 }), async (send) => {
      expect(await send(true)).toEqual({ state: 'unknown', status: 401 })
    })
  })

  it('Retry-After より早くは送らない', () => {
    expect(backoffMs(1, '2', () => 0)).toBe(2000)
    expect(backoffMs(3, null, () => 0.5)).toBe(1000)
  })
})
