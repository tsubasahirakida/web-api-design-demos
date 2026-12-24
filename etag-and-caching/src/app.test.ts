import { describe, expect, it } from 'vitest'
import { createApp } from './app.js'

type App = ReturnType<typeof createApp>

const settings = '/events/evt_1/settings'

const get = (app: App, path: string, headers: Record<string, string> = {}) =>
  app.request(path, { headers })

const patch = (app: App, headers: Record<string, string> = {}) =>
  app.request(settings, {
    method: 'PATCH',
    headers: { 'content-type': 'application/merge-patch+json', ...headers },
    body: JSON.stringify({ description: '変更' }),
  })

const cancel = (app: App) =>
  app.request('/reservations/rsv_1/cancel', { method: 'POST' })

describe('公開の読み取り', () => {
  it('第1章と同じ項目を返す', async () => {
    const res = await get(createApp(), '/events/evt_1')
    expect(await res.json()).toEqual({
      id: 'evt_1',
      title: 'API 設計の勉強会',
      capacity: 20,
      reservedCount: 20,
    })
  })

  it('予約数が変わると、ETag が変わる', async () => {
    const app = createApp()
    const tag = (await get(app, '/events/evt_1')).headers.get('etag') ?? ''
    const same = await get(app, '/events/evt_1', { 'if-none-match': tag })
    expect(same.status).toBe(304)
    expect(same.headers.get('etag')).toBe(tag)
    await cancel(app)
    const res = await get(app, '/events/evt_1', { 'if-none-match': tag })
    expect(res.status).toBe(200)
  })

  it('公開の URL からは書き換えられない', async () => {
    const res = await createApp().request('/events/evt_1', { method: 'PATCH' })
    expect(res.status).toBe(404)
  })
})

describe('編集用の読み取り', () => {
  it.each(['"v1"', 'W/"v1"', '"v0", "v1"'])(
    'If-None-Match: %s は 304',
    async (value) => {
      const res = await get(createApp(), settings, { 'if-none-match': value })
      expect(res.status).toBe(304)
      expect(await res.text()).toBe('')
    },
  )

  it('予約数が変わっても、ETag は変わらない', async () => {
    const app = createApp()
    await cancel(app)
    expect((await get(app, settings)).headers.get('etag')).toBe('"v1"')
  })
})

describe('条件付きの更新', () => {
  it.each<Record<string, string>>([{}, { 'if-match': '*' }])(
    '版の指定がなければ 428（%o）',
    async (headers) => {
      expect((await patch(createApp(), headers)).status).toBe(428)
    },
  )

  it.each(['"v0"', 'W/"v1"', '"v1-gzip"'])(
    'If-Match: %s は 412 で、変えない',
    async (value) => {
      const app = createApp()
      expect((await patch(app, { 'if-match': value })).status).toBe(412)
      expect((await get(app, settings)).headers.get('etag')).toBe('"v1"')
    },
  )

  it('必須にしなくても、古い If-Match は 412', async () => {
    const app = createApp({ requireIfMatch: false })
    await patch(app)
    expect((await patch(app, { 'if-match': '"v1"' })).status).toBe(412)
  })
})

it('利用者ごとの応答は private にする', async () => {
  const res = await get(createApp(), '/users/usr_1/reservations', {
    cookie: 'session=usr_1',
  })
  expect(res.headers.get('cache-control')).toContain('private')
})
