import { createHash } from 'node:crypto'
import type { HttpBindings } from '@hono/node-server'
import { Hono } from 'hono'
import { z } from 'zod'
import { failure, problemTypes, send, type Result } from './problem.js'
import { toErrors } from './validation.js'

export type Options = {
  // 冪等キーを必須にする
  requireKey?: boolean
  // 1人1件の確認（一意制約に当たる）
  unique?: boolean
  // 最初の何件かは、処理のあとで応答を返さずに接続を切る（デモ用）
  loseResponses?: number
  // この回目の POST は、キーの記録を見る前に 401 で断る（トークンの期限切れ）
  unauthorizedAt?: number
  // 予約を作る直前に待つ（処理中の再送を試すため）
  beforeReserve?: () => Promise<void>
  now?: () => number
}

const RETENTION_MS = 24 * 60 * 60 * 1000

const reservationBody = z.object({
  userId: z
    .string({ error: '文字列で指定してください' })
    .min(1, { error: '1文字以上にしてください' }),
  note: z.string({ error: '文字列で指定してください' }).default(''),
})

// 受け付けるキーの形を決めておく：引用符で囲んだ UUID
const idempotencyKey = z
  .string()
  .regex(/^"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"$/i)

type Record_ = { fingerprint: string; expiresAt: number } & (
  { state: 'processing' } | { state: 'done'; result: Result }
)

export function createApp(options: Options = {}) {
  const {
    requireKey = true,
    unique = true,
    beforeReserve,
    now = Date.now,
  } = options
  let responsesToLose = options.loseResponses ?? 0

  const events = new Map([
    ['evt_2', { capacity: 20, reservedCount: 12 }],
    ['evt_3', { capacity: 20, reservedCount: 0 }],
  ])
  const reservations: { id: string; eventId: string; userId: string }[] = []
  const records = new Map<string, Record_>()

  // 業務の判断と、予約の作成
  function reserve(eventId: string, userId: string): Result {
    const event = events.get(eventId)
    if (!event) return failure(404, problemTypes.blank, 'Not Found')
    if (
      unique &&
      reservations.some((r) => r.eventId === eventId && r.userId === userId)
    ) {
      return failure(409, problemTypes.alreadyReserved, 'Already reserved')
    }
    if (event.reservedCount >= event.capacity) {
      return failure(409, problemTypes.eventFull, 'Event is full')
    }
    const id = `rsv_${reservations.length + 1}`
    reservations.push({ id, eventId, userId })
    event.reservedCount += 1
    return {
      status: 201,
      body: { id, eventId, userId },
      location: `/reservations/${id}`,
    }
  }

  const app = new Hono()

  // 処理は済んだのに、応答がクライアントに届かない状況を作る
  app.use(async (c, next) => {
    await next()
    if (c.req.method === 'POST' && responsesToLose > 0) {
      responsesToLose -= 1
      // @hono/node-server で動かすと、env から Node の要求を取り出せる
      ;(c.env as HttpBindings).incoming.socket.destroy()
    }
  })

  // 認証は、多くの場合、冪等キーを調べるより手前にある
  let posts = 0
  app.use(async (c, next) => {
    if (c.req.method === 'POST' && ++posts === options.unauthorizedAt) {
      c.header('WWW-Authenticate', 'Bearer')
      c.header('Content-Type', 'application/problem+json')
      return c.body(
        JSON.stringify({
          type: problemTypes.blank,
          title: 'Unauthorized',
          status: 401,
        }),
        401,
      )
    }
    await next()
  })

  app.get('/events/:id/reservations', (c) =>
    c.json({
      items: reservations.filter((r) => r.eventId === c.req.param('id')),
    }),
  )

  app.post('/events/:id/reservations', async (c) => {
    const eventId = c.req.param('id')
    const json: unknown = await c.req.json().catch(() => undefined)
    // 読めない本文と検証の失敗は、実行の前なので記録しない
    if (json === undefined) {
      return send(c, failure(400, problemTypes.invalidJson, 'Invalid JSON'))
    }
    const body = reservationBody.safeParse(json)
    if (!body.success) {
      return send(
        c,
        failure(422, problemTypes.validation, 'Invalid input', {
          errors: toErrors(body.error),
        }),
      )
    }
    const { userId } = body.data

    if (!requireKey) {
      await beforeReserve?.()
      return send(c, reserve(eventId, userId))
    }

    const key = idempotencyKey.safeParse(c.req.header('idempotency-key'))
    if (!key.success) {
      return send(
        c,
        failure(
          400,
          problemTypes.keyMissing,
          'Idempotency-Key is missing or invalid',
        ),
      )
    }

    // キーは、利用者と操作ごとに区切る
    const scope = JSON.stringify([userId, 'POST reservations', key.data])
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([eventId, body.data]))
      .digest('hex')

    let record = records.get(scope)
    if (record && record.expiresAt <= now()) {
      records.delete(scope)
      record = undefined
    }
    if (record) {
      if (record.fingerprint !== fingerprint) {
        return send(
          c,
          failure(
            422,
            problemTypes.keyReused,
            'Idempotency-Key is already used',
          ),
        )
      }
      if (record.state === 'processing') {
        return send(
          c,
          failure(409, problemTypes.inProgress, 'Request is in progress'),
        )
      }
      return send(c, record.result) // 1回目の結果を、そのまま返す
    }

    // 記録がないことの確認と「処理中」の登録の間に、await を入れない
    const expiresAt = now() + RETENTION_MS
    records.set(scope, { fingerprint, expiresAt, state: 'processing' })
    try {
      await beforeReserve?.()
      // 予約と結果の記録は、まとめて確定させる（DB なら同じトランザクション）
      const result = reserve(eventId, userId)
      records.set(scope, { fingerprint, expiresAt, state: 'done', result })
      return send(c, result)
    } catch (error) {
      records.delete(scope) // 予約していないので、送り直せるようにする
      throw error
    }
  })

  return app
}
