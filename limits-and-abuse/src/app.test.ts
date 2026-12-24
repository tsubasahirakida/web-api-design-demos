import { describe, expect, it } from 'vitest'
import { createApp } from './app.js'
import { fetchUntil, waitMs } from './client.js'
import { createClock } from './clock.js'
import { fixedWindow, tokenBucket } from './limiter.js'

const auth = { authorization: 'Bearer example_key_a' }

describe('固定の時間枠とトークンバケット', () => {
  const passed = (limiter: ReturnType<typeof fixedWindow>, times: number) =>
    Array.from({ length: times }, () => limiter('a')).filter((d) => d.allowed)
      .length

  it('固定の時間枠は、境目で2倍を通す', () => {
    const clock = createClock(59_000)
    const limiter = fixedWindow(10, 60, clock.now)
    const first = passed(limiter, 10)
    clock.advance(2000)
    expect(first + passed(limiter, 10)).toBe(20)
  })

  it('トークンバケットは、短時間には通さない', () => {
    const clock = createClock(59_000)
    const limiter = tokenBucket(10, 10 / 60, clock.now)
    const first = passed(limiter, 10)
    clock.advance(2000)
    expect(first + passed(limiter, 10)).toBe(10)
  })

  it.each([
    [10, 20],
    [5, 10],
  ])('容量%dと同じ数を1分で補充すると、60秒で%d回通る', (size, total) => {
    const clock = createClock()
    const limiter = tokenBucket(size, size / 60, clock.now)
    let count = 0
    for (let second = 0; second <= 60; second++) {
      count += passed(limiter, size + 1)
      clock.advance(1000)
    }
    expect(count).toBe(total)
  })

  it('Retry-After だけ待つと、通る', () => {
    const clock = createClock()
    const limiter = tokenBucket(10, 1 / 6, clock.now)
    limiter('a', 8)
    const denied = limiter('a', 5)
    expect(denied.allowed).toBe(false)
    clock.advance(denied.retryAfterSeconds * 1000)
    expect(limiter('a', 5).allowed).toBe(true)
  })

  it('断った要求は数えない', () => {
    const clock = createClock()
    const limiter = tokenBucket(1, 1 / 10, clock.now)
    limiter('a')
    for (let i = 0; i < 100; i++) limiter('a')
    clock.advance(10_000)
    expect(limiter('a').allowed).toBe(true)
  })

  it('容量より重い要求は、設定の誤りにする', () => {
    expect(() => tokenBucket(1, 1, () => 0)('a', 2)).toThrow()
  })
})

it('429 には Retry-After を付ける', async () => {
  const app = createApp({ limiter: tokenBucket(1, 1 / 30, () => 0) })
  const get = () => app.request('/events/evt_1', { headers: auth })
  expect((await get()).status).toBe(200)
  const res = await get()
  expect(res.status).toBe(429)
  expect(res.headers.get('retry-after')).toBe('30')
})

it('認証に失敗し続けると、429 になる', async () => {
  const app = createApp({ failureLimiter: tokenBucket(2, 1 / 60, () => 0) })
  const statuses = []
  for (let i = 0; i < 3; i++) {
    statuses.push((await app.request('/events/evt_1')).status)
  }
  expect(statuses).toEqual([401, 401, 429])
})

it('本文が上限を超えると 413', async () => {
  const res = await createApp().request('/events', {
    method: 'POST',
    headers: { ...auth, 'content-type': 'application/json' },
    body: 'x'.repeat(2000),
  })
  expect(res.status).toBe(413)
})

it('待つクライアントは、Retry-After より早く送らない', () => {
  expect(waitMs('respectful', '10', () => 0, 0, 1)).toBe(10_000)
  expect(waitMs('respectful', '10', () => 0.999, 0, 1)).toBeGreaterThan(10_000)
})

it('日時の形の Retry-After も読む', () => {
  const now = Date.parse('Thu, 24 Dec 2026 00:00:00 GMT')
  const date = 'Thu, 24 Dec 2026 00:00:30 GMT'
  expect(waitMs('respectful', date, () => 0, now, 1)).toBe(30_000)
})

it('過去の日時は、すぐ送らずに間隔を広げる', () => {
  const now = Date.parse('Thu, 24 Dec 2026 00:01:00 GMT')
  const past = 'Thu, 24 Dec 2026 00:00:00 GMT'
  expect(waitMs('respectful', past, () => 0, now, 3)).toBe(4000)
})

it('読めないときは、間隔を広げる', () => {
  const waits = [null, 'soon', null].map((value, i) =>
    waitMs('respectful', value, () => 0, 0, i + 1),
  )
  expect(waits).toEqual([1000, 2000, 4000])
})

it('Retry-After がないまま断られ続けたら、5回であきらめる', async () => {
  const result = await fetchUntil(
    () => Promise.resolve(new Response(null, { status: 429 })),
    1,
    'respectful',
    { sleep: () => {}, random: () => 0, now: () => 0 },
  )
  expect(result).toEqual({ requests: 5, succeeded: 0 })
})
