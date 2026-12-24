import { createHash } from 'node:crypto'
import { Hono } from 'hono'
import { getCookie } from 'hono/cookie'
import { z } from 'zod'
import { problem } from './problem.js'

export type Options = {
  // 更新に If-Match を必須にする
  requireIfMatch?: boolean
  // 言語で変わる応答に Vary を付ける
  vary?: boolean
  // 利用者ごとの応答に private を付ける
  privateResponse?: boolean
}

const patchBody = z.strictObject({
  title: z.string().min(1).optional(),
  description: z.string().optional(),
})

// If-None-Match は弱い比較（W/ を無視）、If-Match は強い比較
const listed = (header: string) => header.split(',').map((tag) => tag.trim())
const weakMatch = (header: string, etag: string) =>
  header.trim() === '*' ||
  listed(header).some((tag) => tag.replace(/^W\//, '') === etag)
const strongMatch = (header: string, etag: string) =>
  listed(header).includes(etag)

// 本文のハッシュから作る ETag。中身が変われば、必ず変わる
const hashTag = (body: object) =>
  `"${createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 16)}"`

export function createApp(options: Options = {}) {
  const { requireIfMatch = true, vary = true, privateResponse = true } = options
  // 主催者が編集する項目と、その版
  const settings = {
    title: 'API 設計の勉強会',
    description: '持ち物：ノートPC',
  }
  let version = 1
  let reservedCount = 20
  // 版番号から作る、強い ETag。settings が変わるたびに version を増やす
  const settingsTag = () => `"v${version}"`
  // 公開の応答。第1章と同じ項目を返し続ける
  const publicEvent = () => ({
    id: 'evt_1',
    title: settings.title,
    capacity: 20,
    reservedCount,
  })
  const app = new Hono()

  // 公開の読み取り。reservedCount が変われば ETag も変わる。304 にだけ使う
  app.get('/events/evt_1', (c) => {
    const body = publicEvent()
    const etag = hashTag(body)
    c.header('ETag', etag)
    c.header('Cache-Control', 'no-cache') // 保存してよいが、使う前に確かめる
    const condition = c.req.header('if-none-match')
    if (condition && weakMatch(condition, etag)) return c.body(null, 304)
    return c.json(body)
  })

  // 予約の取り消し。公開の応答の reservedCount だけが変わる
  app.post('/reservations/rsv_1/cancel', (c) => {
    reservedCount = 19
    return c.body(null, 204)
  })

  // 主催者の編集用。実際の API では、先に認証と認可を確かめる（第10章）
  app.get('/events/evt_1/settings', (c) => {
    c.header('ETag', settingsTag())
    c.header('Cache-Control', 'private, no-cache')
    const condition = c.req.header('if-none-match')
    if (condition && weakMatch(condition, settingsTag())) {
      return c.body(null, 304)
    }
    return c.json(settings)
  })

  app.patch('/events/evt_1/settings', async (c) => {
    const type = c.req.header('content-type')?.split(';')[0]?.trim()
    if (type !== 'application/merge-patch+json') return problem(c, 415)
    const json: unknown = await c.req.json().catch(() => undefined)
    const body = patchBody.safeParse(json)
    if (!body.success) return problem(c, 422)

    // ここから下に await を入れない。版の確認と書き換えを、まとめて行う
    const condition = c.req.header('if-match')
    // * は版を指定していないので、付いていないのと同じに扱う
    if (condition === undefined || condition.trim() === '*') {
      if (requireIfMatch) {
        return problem(
          c,
          428,
          'GET の応答の ETag を、If-Match に指定してください',
        )
      }
    } else if (!strongMatch(condition, settingsTag())) {
      return problem(c, 412, '取得したあとで、内容が変わっています')
    }
    settings.title = body.data.title ?? settings.title
    settings.description = body.data.description ?? settings.description
    version += 1
    c.header('ETag', settingsTag())
    return c.json(settings)
  })

  // 言語で内容が変わる、公開の案内
  app.get('/events/evt_1/guide', (c) => {
    const english = c.req.header('accept-language')?.startsWith('en')
    c.header('Cache-Control', 'public, max-age=60')
    c.header('Content-Language', english ? 'en' : 'ja')
    if (vary) c.header('Vary', 'Accept-Language')
    return c.json({
      message: english
        ? 'Please bring a laptop'
        : 'ノートPCを持ってきてください',
    })
  })

  // 利用者ごとの応答。Cookie の値をそのまま使うのはデモだけ（認証は第10章）
  app.get('/users/usr_1/reservations', (c) => {
    c.header(
      'Cache-Control',
      privateResponse ? 'private, max-age=60' : 'max-age=60',
    )
    if (getCookie(c, 'session') !== 'usr_1') return problem(c, 404)
    return c.json({ items: [{ id: 'rsv_1', eventId: 'evt_1' }] })
  })

  return app
}
