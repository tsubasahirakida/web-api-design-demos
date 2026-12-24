// 受け手（Webhook を受け取る側）
import type { HttpBindings } from '@hono/node-server'
import { Hono } from 'hono'
import { z } from 'zod'
import { createDb, type Db, type WebhookEvent } from './db.js'
import { verify } from './signature.js'

export type Options = {
  secrets: string[]
  db?: Db
  now?: () => number
  // inline: その場で処理する
  // memory: 2xx を返してから、メモリの上で後で処理する
  // inbox: 通知を保存してから 2xx を返し、後で処理する
  mode?: 'inline' | 'memory' | 'inbox'
  dedupe?: boolean // webhook-id の重複を捨てる
  checkVersion?: boolean // 古い版の通知で上書きしない
  failProcessing?: number // 最初の何回か、処理を失敗させる
  loseResponses?: number // 最初の何回か、処理のあとで応答を返さない
}

const envelope = z.object({
  type: z.string(),
  timestamp: z.string(),
  data: z.unknown(),
})

// この受け手が処理する種類と、その data の形
const knownTypes = new Set(['reservation.created', 'reservation.cancelled'])
const reservationData = z.object({
  reservationId: z.string(),
  status: z.string(),
  version: z.int().positive(),
})

export function createApp(options: Options) {
  const {
    secrets,
    db = createDb(),
    now = Date.now,
    mode = 'inbox',
    dedupe = true,
    checkVersion = true,
  } = options
  let failures = options.failProcessing ?? 0
  let responsesToLose = options.loseResponses ?? 0
  const queue: WebhookEvent[] = [] // メモリの上の待ち行列

  // 業務の処理。DB では、この中を1つのトランザクションにする
  function handle(event: WebhookEvent) {
    if (failures > 0) {
      failures -= 1
      throw new Error('processing failed')
    }
    // 知らない種類は何もしない（inbox には本文が残る）
    if (!knownTypes.has(event.type)) return
    const { reservationId, status, version } = reservationData.parse(event.data)
    const current = db.reservations.get(reservationId)
    // 同じか古い版は、何もしない
    if (checkVersion && current && current.version >= version) return
    db.reservations.set(reservationId, { status, version })
    if (event.type === 'reservation.created') {
      db.mails.push(`予約の案内 ${reservationId}`)
    }
    if (event.type === 'reservation.cancelled') {
      db.mails.push(`取り消しの案内 ${reservationId}`)
    }
  }

  // inbox に残っている通知を処理する。失敗したら、残したままにする
  function processPending() {
    for (const item of db.inbox.values()) {
      if (item.done) continue
      try {
        handle(item.event)
        item.done = true
      } catch {
        // 実際には、回数と原因を記録し、続けば人に知らせる
      }
    }
    while (queue.length > 0) handle(queue.shift()!)
  }

  const app = new Hono()
  // 処理の失敗は 500。送り手はあとで送り直す
  app.onError((_error, c) => c.json({ error: 'internal' }, 500))

  app.post('/webhooks', async (c) => {
    // 先に JSON にせず、届いた本文そのままを読む
    const body = await c.req.text()
    const id = c.req.header('webhook-id')
    const verdict = verify({
      secrets,
      id,
      timestamp: c.req.header('webhook-timestamp'),
      signatures: c.req.header('webhook-signature'),
      body,
      now: now(),
    })
    if (verdict !== 'ok' || !id) return c.json({ error: verdict }, 400)

    let parsed
    try {
      parsed = envelope.safeParse(JSON.parse(body))
    } catch {
      return c.json({ error: 'invalid-json' }, 400)
    }
    if (!parsed.success) return c.json({ error: 'invalid-payload' }, 400)
    const event = parsed.data
    // 知らない種類は、形を問わず受け取る。400 にすると送り直しが続く
    if (
      knownTypes.has(event.type) &&
      !reservationData.safeParse(event.data).success
    ) {
      return c.json({ error: 'invalid-payload' }, 400)
    }

    if (mode === 'inline') {
      if (dedupe && db.seen.has(id)) return c.body(null, 204)
      // ID の記録を先に確定すると、処理が失敗しても「受信済み」になる
      db.seen.add(id)
      handle(event)
    } else if (mode === 'memory') {
      if (dedupe && db.seen.has(id)) return c.body(null, 204)
      db.seen.add(id)
      queue.push(event)
    } else {
      // ID の記録と通知の保存は1つの書き込み（DB では一意制約と INSERT）
      // ここに await を挟まないので、同時に2つ届いても1つだけ入る
      if (dedupe && db.inbox.has(id)) return c.body(null, 204)
      db.inbox.set(dedupe ? id : `${id}#${db.inbox.size}`, {
        event,
        done: false,
      })
    }

    if (responsesToLose > 0) {
      responsesToLose -= 1
      // デモ用：保存したあとで、応答を返さずに接続を切る
      processPending()
      ;(c.env as HttpBindings).incoming.socket.destroy()
    }
    return c.body(null, 204)
  })

  return { app, db, processPending }
}
