import { Webhook } from 'standardwebhooks'
import { describe, expect, it } from 'vitest'
import { createApp } from './app.js'
import { createMessage } from './sender.js'
import { sign, verify } from './signature.js'

const SECRET = `whsec_${Buffer.from('demo-only-test-secret-do-not-use').toString('base64')}`

const request = (
  app: ReturnType<typeof createApp>['app'],
  body: string,
  id = 'msg_1',
  timestamp = Math.floor(Date.now() / 1000),
) =>
  app.request('/webhooks', {
    method: 'POST',
    body,
    headers: {
      'webhook-id': id,
      'webhook-timestamp': String(timestamp),
      'webhook-signature': sign(SECRET, id, timestamp, body),
    },
  })

const data = { reservationId: 'rsv_1', status: 'confirmed', version: 1 }
const { body } = createMessage('msg_1', 'reservation.created', 'x', data)

describe('署名', () => {
  it('公式の standardwebhooks ライブラリで確かめられる', () => {
    const timestamp = Math.floor(Date.now() / 1000)
    const headers = {
      'webhook-id': 'msg_1',
      'webhook-timestamp': String(timestamp),
      'webhook-signature': sign(SECRET, 'msg_1', timestamp, body),
    }
    expect(() => new Webhook(SECRET).verify(body, headers)).not.toThrow()
  })

  it('ヘッダーがない、時刻が数字でない、未来すぎる要求を断る', () => {
    const base = { secrets: [SECRET], id: 'a', body: '{}', now: 0 }
    const signatures = sign(SECRET, 'a', 3600, '{}')
    expect(verify({ ...base, timestamp: '1', signatures: undefined })).toBe(
      'missing-header',
    )
    expect(verify({ ...base, timestamp: 'x', signatures })).toBe(
      'bad-timestamp',
    )
    expect(verify({ ...base, timestamp: '3600', signatures })).toBe(
      'bad-timestamp',
    )
  })

  it('署名が違えば 400 で、何も保存しない', async () => {
    const { app, db } = createApp({ secrets: ['whsec_AAAA'] })
    expect((await request(app, body)).status).toBe(400)
    expect(db.inbox.size).toBe(0)
  })
})

describe('受け手', () => {
  it('同じ通知が同時に2つ届いても、処理は1回', async () => {
    const { app, db, processPending } = createApp({ secrets: [SECRET] })
    const results = await Promise.all([request(app, body), request(app, body)])
    processPending()
    expect(results.map((r) => r.status)).toEqual([204, 204])
    expect(db.mails).toHaveLength(1)
  })

  it('知らない予約の取り消しも残し、遅れた作成で戻さない', async () => {
    const { app, db, processPending } = createApp({ secrets: [SECRET] })
    const cancel = createMessage('msg_2', 'reservation.cancelled', 'x', {
      ...data,
      status: 'cancelled',
      version: 2,
    }).body
    await request(app, cancel, 'msg_2')
    await request(app, body)
    processPending()
    expect(db.reservations.get('rsv_1')?.status).toBe('cancelled')
  })

  it('知らない種類の通知も 2xx で受ける', async () => {
    const { app, db, processPending } = createApp({ secrets: [SECRET] })
    const unknown = JSON.stringify({
      type: 'event.moved',
      timestamp: 'x',
      data: { eventId: 'evt_1' },
    })
    expect((await request(app, unknown)).status).toBe(204)
    processPending()
    expect(db.mails).toEqual([])
    expect(db.reservations.size).toBe(0)
    expect(db.inbox.get('msg_1')?.event.type).toBe('event.moved')
  })
})
