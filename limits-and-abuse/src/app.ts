import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { tokenBucket, type Limiter } from './limiter.js'
import { problem } from './problem.js'

export type Options = {
  // 認証した相手の数え方
  limiter?: Limiter
  // 認証に失敗した要求の数え方（IP ごと）
  failureLimiter?: Limiter
  // 'ip' は、認証した相手も IP で数える悪い例
  keyBy?: 'client' | 'ip'
  // false は、断らずに記録だけする（値を決める前の観測）
  enforce?: boolean
  log?: (line: string) => void
}

// 例の値。実際のキーは推測できない乱数にする
const clients = new Map([
  ['example_key_a', 'client_a'],
  ['example_key_b', 'client_b'],
])

export function createApp(options: Options = {}) {
  const {
    limiter = tokenBucket(10, 10 / 60, Date.now),
    failureLimiter = tokenBucket(5, 5 / 60, Date.now),
    keyBy = 'client',
    enforce = true,
    log = console.log,
  } = options
  const app = new Hono()

  // x-real-ip を信じてよいのは、自分のプロキシが必ず上書きする場合だけ
  const addressOf = (c: Context) => c.req.header('x-real-ip') ?? 'direct'

  // cost は、その要求の重さ。返り値があれば、そこで打ち切る
  const limit = (c: Context, cost: number) => {
    const sent = c.req.header('authorization')?.replace(/^Bearer /, '')
    const clientId = sent ? clients.get(sent) : undefined
    if (!clientId) {
      const failed = failureLimiter(`ip:${addressOf(c)}`)
      if (!failed.allowed) {
        return problem(c, 429, {
          'retry-after': String(failed.retryAfterSeconds),
        })
      }
      return problem(c, 401, { 'www-authenticate': 'Bearer realm="example"' })
    }

    const key = keyBy === 'ip' ? `ip:${addressOf(c)}` : `client:${clientId}`
    const d = limiter(key, cost)
    // RateLimit のヘッダーはドラフト（draft-12）。Retry-After が優先される
    const headers = {
      'ratelimit-policy': `"default";q=${d.limit};w=${d.policySeconds}`,
      ratelimit: `"default";a=${d.available};w=${d.windowSeconds}`,
    }
    if (!d.allowed) {
      if (!enforce) {
        log(`[observe] would reject ${key} cost=${cost} ${c.req.path}`)
      } else {
        return problem(
          c,
          429,
          { ...headers, 'retry-after': String(d.retryAfterSeconds) },
          `${d.retryAfterSeconds}秒後に再開できます`,
        )
      }
    }
    for (const [name, value] of Object.entries(headers)) c.header(name, value)
    return undefined
  }

  app.get('/events/evt_1', (c) => {
    const stop = limit(c, 1)
    if (stop) return stop
    return c.json({ id: 'evt_1', title: 'API 設計の勉強会' })
  })

  // 参加者一覧の書き出しは重いので、5回分として数える
  app.post('/events/evt_1/exports', (c) => {
    const stop = limit(c, 5)
    if (stop) return stop
    return c.json({ id: 'exp_1', eventId: 'evt_1' }, 201)
  })

  // 本文の大きさの上限。超えたら読み切らずに 413
  app.post(
    '/events',
    async (c, next) => limit(c, 1) ?? next(),
    bodyLimit({
      maxSize: 1024,
      onError: (c) => problem(c, 413, {}, '本文は 1024 バイトまでです'),
    }),
    (c) => c.json({ id: 'evt_2' }, 201),
  )

  return app
}
