import { describe, expect, it } from 'vitest'
import { createApp } from './app.js'
import { cases, check } from './check.js'

const safe = [
  '応答に項目を足す',
  '要求に任意の項目を足す',
  '要求だけの項目で、値を増やす',
]

describe('古いクライアントに当てる', () => {
  it.each(cases)('$label', async (item) => {
    const result = await check(item)
    expect(result === '壊れない').toBe(safe.includes(item.label))
  })
})

const at = (time: string) => () => new Date(time)

describe('v1 と v2', () => {
  const reserve = (app: ReturnType<typeof createApp>, path: string) =>
    app.request(path, { method: 'POST' })

  it('v1 の予約は、v2 から見ても増えている', async () => {
    const app = createApp({ now: at('2027-02-01T00:00:00Z') })
    await reserve(app, '/v1/events/evt_1/reservations')
    const res = await app.request('/v2/events/evt_1')
    expect(await res.json()).toMatchObject({
      sessions: [{ reservedCount: 13 }],
    })
  })

  it('v1 で表せない勉強会は、v1 では予約できない', async () => {
    const app = createApp({ now: at('2027-02-01T00:00:00Z') })
    const res = await reserve(app, '/v1/events/evt_2/reservations')
    expect(res.status).toBe(404)
  })

  it('Deprecation と Sunset を付ける', async () => {
    const app = createApp({ now: at('2027-02-01T00:00:00Z') })
    const res = await app.request('/v1/events/evt_1')
    expect(res.headers.get('deprecation')).toBe('@1798761600')
    expect(res.headers.get('sunset')).toBe('Thu, 01 Jul 2027 00:00:00 GMT')
  })

  it('止めている間は、v1 の予約を処理しない', async () => {
    const app = createApp({ now: at('2027-06-01T02:30:00Z') })
    const res = await reserve(app, '/v1/events/evt_1/reservations')
    expect(res.status).toBe(503)
    expect(res.headers.get('retry-after')).toBe('1800')
    expect(await res.json()).toMatchObject({
      type: 'https://example.com/problems/version-retiring',
    })
    const after = await app.request('/v2/events/evt_1')
    expect(await after.json()).toMatchObject({
      sessions: [{ reservedCount: 12 }],
    })
  })

  it('終了後は 410 で、v2 は動く', async () => {
    const app = createApp({ now: at('2027-07-01T00:00:00Z') })
    expect((await app.request('/v1/events/evt_1')).status).toBe(410)
    expect((await app.request('/v2/events/evt_1')).status).toBe(200)
  })
})
