import { describe, expect, it } from 'vitest'
import { createApp, createSeededTokens, exampleToken } from './app.js'
import { operations } from './client.js'

type App = ReturnType<typeof createApp>

const auth = (userId: string) => ({
  authorization: `Bearer ${exampleToken(userId)}`,
})

const call = (app: App, method: string, path: string, userId?: string) =>
  app.request(path, { method, headers: userId ? auth(userId) : {} })

// 期待は [usr_2（別の参加者）, usr_4（別の主催者）] のステータス
const expected: Record<string, [number, number]> = {
  予約を読む: [404, 404],
  利用者の予約の一覧: [404, 404],
  勉強会の予約の一覧: [403, 403],
  書き出しを作る: [403, 403],
  書き出しを読む: [404, 404],
  編集用の内容を読む: [403, 403],
  編集用の内容を更新する: [403, 403],
  予約を取り消す: [404, 404],
}

describe('別の利用者のトークンで、同じ操作を試す', () => {
  it.each(operations)('$name', async (op) => {
    const statuses = []
    for (const user of ['usr_2', 'usr_4']) {
      const res = await createApp().request(op.path, {
        method: op.method,
        headers: { ...auth(user), ...op.headers },
        body: op.body,
      })
      statuses.push(res.status)
    }
    expect(statuses).toEqual(expected[op.name])
  })

  it.each(operations)('$name はトークンがなければ 401', async (op) => {
    const res = await call(createApp(), op.method, op.path)
    expect(res.status).toBe(401)
    expect(res.headers.get('www-authenticate')).toMatch(/^Bearer/)
  })

  it('登録した操作は、すべて一覧にある（公開の読み取りを除く）', () => {
    // app.use で入れたミドルウェアは、ALL として並ぶ
    const registered = createApp()
      .routes.filter((r) => r.method !== 'ALL')
      .map((r) => `${r.method} ${r.path}`)
      .filter((r) => r !== 'GET /events/:eventId')
    const listed = operations.map((op) => `${op.method} ${op.route}`)
    expect([...new Set(registered)].sort()).toEqual(listed.sort())
  })

  it('本人と主催者は、予約を読める。取り消せるのは本人だけ', async () => {
    const app = createApp()
    const read = '/reservations/rsv_1'
    expect((await call(app, 'GET', read, 'usr_1')).status).toBe(200)
    expect((await call(app, 'GET', read, 'usr_3')).status).toBe(200)
    expect((await call(app, 'POST', `${read}/cancel`, 'usr_3')).status).toBe(
      403,
    )
    expect((await call(app, 'POST', `${read}/cancel`, 'usr_1')).status).toBe(
      200,
    )
  })

  it('拒んだ取り消しは、状態を変えない', async () => {
    const app = createApp()
    await call(app, 'POST', '/reservations/rsv_1/cancel', 'usr_2')
    const res = await call(app, 'GET', '/reservations/rsv_1', 'usr_1')
    expect(await res.json()).toMatchObject({ status: 'reserved' })
  })
})

const patch = (app: App, userId: string, body: object, ifMatch = '"v1"') =>
  app.request('/events/evt_1/settings', {
    method: 'PATCH',
    headers: {
      ...auth(userId),
      'content-type': 'application/merge-patch+json',
      'if-match': ifMatch,
    },
    body: JSON.stringify(body),
  })

describe('書き換えられる項目', () => {
  it('organizerId を含むと 422 で、何も変えない', async () => {
    const app = createApp()
    const res = await patch(app, 'usr_3', {
      title: '変更',
      organizerId: 'usr_2',
    })
    expect(res.status).toBe(422)
    const after = await call(app, 'GET', '/events/evt_1/settings', 'usr_3')
    expect(after.headers.get('etag')).toBe('"v1"')
  })

  it('権限がなければ、古い If-Match でも 412 ではなく 403', async () => {
    expect((await patch(createApp(), 'usr_2', {}, '"v0"')).status).toBe(403)
  })
})

describe('HTTP で届いたトークン', () => {
  it('そのトークンだけを失効させる', async () => {
    const tokens = createSeededTokens()
    tokens.issue('usr_1', 'example_token_next')
    const app = createApp({ tokens })
    const res = await app.request('/reservations/rsv_1', {
      headers: { ...auth('usr_1'), 'x-forwarded-proto': 'http' },
    })
    expect(res.status).toBe(403)
    expect(tokens.find(exampleToken('usr_1'))).toBeUndefined()
    expect(tokens.find('example_token_next')).toBe('usr_1')
  })
})
