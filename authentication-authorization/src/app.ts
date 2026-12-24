import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'
import { createKeyRing, type KeyRing } from './keys.js'
import { problem } from './problem.js'
import { createStore, type Event } from './store.js'

export type Options = {
  // 対象ごとの認可を確かめる。false は「認証だけ」の悪い例
  checkOwner?: boolean
  // 書き換えられる項目を列挙する。false は届いた JSON を保存に渡す悪い例
  allowList?: boolean
  tokens?: KeyRing
}

// 利用者のトークンの代わりの簡略版。実際は OAuth などで発行し、期限を持つ。
// 値は例。推測できない乱数にして、コードに書かない
export const exampleToken = (userId: string) => `example_token_${userId}`

export function createSeededTokens() {
  const tokens = createKeyRing()
  for (const id of ['usr_1', 'usr_2', 'usr_3', 'usr_4']) {
    tokens.issue(id, exampleToken(id))
  }
  return tokens
}

const settingsBody = z.strictObject({
  title: z.string().min(1).optional(),
  description: z.string().optional(),
})

type Env = { Variables: { userId: string } }

export function createApp(options: Options = {}) {
  const {
    checkOwner = true,
    allowList = true,
    tokens = createSeededTokens(),
  } = options
  const store = createStore(checkOwner)
  const app = new Hono<Env>()

  // HTTP で届いた資格情報は、もう漏れたものとして扱う（RFC 10095）。
  // x-forwarded-proto は、利用者に最も近い入口が決めた値を、
  // 最後まで保つ構成でだけ信じる。これは、記録と 403 を経たあとの段階
  app.use(async (c, next) => {
    const sent = c.req.header('authorization')
    if (c.req.header('x-forwarded-proto') !== 'http' || !sent) return next()
    tokens.revoke(sent.replace(/^Bearer /, ''))
    // 正しくても誤っていても、同じ応答にする
    return problem(c, 403)
  })

  // 認証。「誰か」を決めるだけで、何をしてよいかは各操作で確かめる
  const authenticate = createMiddleware<Env>(async (c, next) => {
    const sent = c.req.header('authorization')
    if (!sent?.startsWith('Bearer ')) {
      return problem(c, 401, {
        headers: { 'www-authenticate': 'Bearer realm="example"' },
      })
    }
    const userId = tokens.find(sent.slice('Bearer '.length))
    if (!userId) {
      return problem(c, 401, {
        headers: {
          'www-authenticate': 'Bearer realm="example", error="invalid_token"',
        },
      })
    }
    c.set('userId', userId)
    // 利用者ごとの応答は、共有キャッシュに保存させない
    c.header('Cache-Control', 'private, no-cache')
    await next()
  })

  // 公開の読み取り。認証は要らない
  app.get('/events/:eventId', (c) => {
    const event = store.findEvent(c.req.param('eventId'))
    if (!event) return problem(c, 404)
    const { id, title, capacity } = event
    return c.json({ id, title, capacity })
  })

  app.get('/reservations/:id', authenticate, (c) => {
    const found = store.findReservation(c.req.param('id'), c.var.userId)
    // ないのか、読めないのかを区別させない
    if (!found) return problem(c, 404)
    return c.json(found)
  })

  app.post('/reservations/:id/cancel', authenticate, (c) => {
    const found = store.findReservation(c.req.param('id'), c.var.userId)
    if (!found) return problem(c, 404)
    // 主催者は読めるが、取り消しは本人だけ。存在は知っているので 403
    if (checkOwner && found.userId !== c.var.userId) return problem(c, 403)
    found.status = 'cancelled'
    return c.json(found)
  })

  app.get('/users/:userId/reservations', authenticate, (c) => {
    const userId = c.req.param('userId')
    if (checkOwner && userId !== c.var.userId) return problem(c, 404)
    return c.json({
      items: store.reservationsOfUser(userId),
      nextCursor: null,
    })
  })

  // 勉強会があることは公開なので、主催者以外は 403
  const organizerOnly = (eventId: string, userId: string) => {
    const event = store.findEvent(eventId)
    if (!event) return { status: 404 as const }
    if (checkOwner && !store.isOrganizer(eventId, userId)) {
      return { status: 403 as const }
    }
    return { event }
  }

  app.get('/events/:eventId/reservations', authenticate, (c) => {
    const eventId = c.req.param('eventId')
    const access = organizerOnly(eventId, c.var.userId)
    if (!access.event) return problem(c, access.status)
    return c.json({
      items: store.reservationsOfEvent(eventId),
      nextCursor: null,
    })
  })

  app.post('/events/:eventId/exports', authenticate, (c) => {
    const eventId = c.req.param('eventId')
    const access = organizerOnly(eventId, c.var.userId)
    if (!access.event) return problem(c, access.status)
    const created = store.addExport(eventId)
    c.header('Location', `/exports/${created.id}`)
    return c.json(created, 201)
  })

  app.get('/exports/:exportId', authenticate, (c) => {
    const found = store.findExport(c.req.param('exportId'), c.var.userId)
    if (!found) return problem(c, 404)
    return c.json(found)
  })

  // 応答に出す項目は、1つずつ書く
  const settingsOf = ({ title, description }: Event) => ({ title, description })
  const tagOf = (event: Event) => `"v${event.version}"`

  app.get('/events/:eventId/settings', authenticate, (c) => {
    const access = organizerOnly(c.req.param('eventId'), c.var.userId)
    if (!access.event) return problem(c, access.status)
    c.header('ETag', tagOf(access.event))
    return c.json(settingsOf(access.event))
  })

  app.patch('/events/:eventId/settings', authenticate, async (c) => {
    // 認可は、本文を読むより、If-Match を比べるより先に確かめる
    const access = organizerOnly(c.req.param('eventId'), c.var.userId)
    if (!access.event) return problem(c, access.status)
    const { event } = access
    const type = c.req.header('content-type')?.split(';')[0]?.trim()
    if (type !== 'application/merge-patch+json') return problem(c, 415)
    const json: unknown = await c.req.json().catch(() => undefined)

    // 悪い例は、届いた項目をそのまま保存に渡す
    const schema = allowList ? settingsBody : z.record(z.string(), z.unknown())
    const body = schema.safeParse(json)
    if (!body.success) {
      return problem(c, 422, {
        type: 'https://example.com/problems/validation-error',
        title: 'Invalid input',
        errors: body.error.issues.flatMap((issue) =>
          issue.code === 'unrecognized_keys'
            ? issue.keys.map((key) => ({
                pointer: `#/${key}`,
                detail: 'この項目は変更できません',
              }))
            : [
                {
                  pointer: `#/${issue.path.join('/')}`,
                  detail: issue.message,
                },
              ],
        ),
      })
    }

    // 主催者が途中で代わることもあるので、書き換える直前にもう一度確かめる
    if (checkOwner && !store.isOrganizer(event.id, c.var.userId)) {
      return problem(c, 403)
    }
    const condition = c.req.header('if-match')
    if (condition === undefined || condition === '*') return problem(c, 428)
    if (condition !== tagOf(event)) return problem(c, 412)
    Object.assign(event, body.data)
    event.version += 1
    c.header('ETag', tagOf(event))
    return c.json(settingsOf(event))
  })

  return app
}
