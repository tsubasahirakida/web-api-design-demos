import { upgradeWebSocket } from '@hono/node-server'
import { Hono, type Context } from 'hono'
import { streamSSE } from 'hono/streaming'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { createJobs, type Job } from './jobs.js'
import { finished, toView } from './view.js'

export type Options = {
  now?: () => number
  // SSE の再接続で、切れていた間のイベントを送り直すか
  keepHistory?: boolean
  // 切れた EventSource が、つなぎ直すまでの時間
  retryMs?: number
  // 何もないときに、コメント行を送る間隔
  heartbeatMs?: number
}

const RETRY_AFTER_SECONDS = 2

function problem(c: Context, status: ContentfulStatusCode, title: string) {
  return c.body(
    JSON.stringify({ type: 'about:blank', title, status }),
    status,
    { 'content-type': 'application/problem+json' },
  )
}

export function createApp(options: Options = {}) {
  const {
    now = Date.now,
    keepHistory = true,
    retryMs = 3000,
    heartbeatMs = 15_000,
  } = options
  const jobs = createJobs(now)
  const keys = new Map<string, string>() // 冪等キー → ジョブの ID
  const requests: string[] = [] // 届いた要求の記録（デモ用）
  const streams = new Set<() => void>() // 開いている SSE を閉じる関数
  const sockets = new Set<() => void>() // 開いている WebSocket を切る関数
  let rejectNextStream: ContentfulStatusCode | undefined

  const app = new Hono()

  app.use(async (c, next) => {
    const lastId = c.req.header('last-event-id')
    requests.push(
      `${c.req.method} ${c.req.path}${lastId ? ` (Last-Event-ID: ${lastId})` : ''}`,
    )
    await next()
  })

  // 認証と認可は省いている。本物では、この後のすべての URL で確かめる
  app.post('/events/:eventId/exports', (c) => {
    const key = c.req.header('idempotency-key')
    if (!key) return problem(c, 400, 'Idempotency-Key is missing')
    const eventId = c.req.param('eventId')
    // 本文がないので、要約は比べない。利用者ごとに区切るのは省く
    const scope = JSON.stringify([eventId, key])
    const existing = keys.get(scope)
    const job = (existing && jobs.get(existing)) || jobs.create(eventId)
    keys.set(scope, job.id)
    c.header('Location', `/exports/${job.id}`)
    c.header('Retry-After', String(RETRY_AFTER_SECONDS))
    return c.json(toView(job), 202)
  })

  app.get('/exports/:exportId', (c) => {
    const job = jobs.get(c.req.param('exportId'))
    if (!job) return problem(c, 404, 'Not Found')
    c.header('Cache-Control', 'no-store')
    if (!finished(job.status)) {
      c.header('Retry-After', String(RETRY_AFTER_SECONDS))
    }
    // 失敗したジョブを読む要求も、読むこと自体は成功なので 200
    return c.json(toView(job), 200)
  })

  app.get('/exports/:exportId/file', (c) => {
    c.header('Cache-Control', 'no-store')
    const job = jobs.get(c.req.param('exportId'))
    if (!job || job.status !== 'succeeded') return problem(c, 404, 'Not Found')
    if (now() >= (job.expiresAt ?? 0)) return problem(c, 410, 'Gone')
    return c.body('name\nAlice\nBob\n', 200, { 'content-type': 'text/csv' })
  })

  app.get('/exports/:exportId/events', (c) => {
    if (rejectNextStream) {
      const status = rejectNextStream
      rejectNextStream = undefined
      return problem(c, status, 'Unavailable')
    }
    const job = jobs.get(c.req.param('exportId'))
    if (!job) return problem(c, 404, 'Not Found')

    const header = c.req.header('last-event-id')
    const lastId = header ? Number(header) : undefined
    // 終わったジョブの最後のイベントまで受け取っていれば、再接続を止める
    if (lastId !== undefined && finished(job.status) && lastId >= job.version) {
      return c.body(null, 204)
    }

    return streamSSE(c, async (stream) => {
      // 過去の分の読み出しと購読は、間に await を挟まない（抜けを防ぐ）
      const pending: Job[] =
        keepHistory && lastId !== undefined
          ? jobs.history(job.id).filter((past) => past.version > lastId)
          : []
      let closed = false
      let wake = () => {}
      const unsubscribe = jobs.subscribe(job.id, (next) => {
        pending.push(next)
        wake()
      })
      const stop = () => {
        closed = true
        wake()
      }
      streams.add(stop)
      stream.onAbort(stop) // クライアントが切った

      await stream.write(`retry: ${retryMs}\n\n`)
      while (!closed) {
        const next = pending.shift()
        if (next) {
          await stream.writeSSE({
            id: String(next.version),
            event: 'job',
            data: JSON.stringify(toView(next)),
          })
          if (finished(next.status)) break
          continue
        }
        let idle = false
        await new Promise<void>((resolve) => {
          const timer = setTimeout(() => {
            idle = true
            resolve()
          }, heartbeatMs)
          wake = () => {
            clearTimeout(timer)
            resolve()
          }
        })
        // ":" で始まる行はコメント。無通信で切る中継への対策
        if (idle) await stream.write(': keep-alive\n\n')
      }
      unsubscribe()
      streams.delete(stop)
    })
  })

  app.get(
    '/exports/:exportId/ws',
    upgradeWebSocket((c) => {
      const id = c.req.param('exportId') ?? ''
      let unsubscribe = () => {}
      let terminate = () => {}
      return {
        onOpen(_event, ws) {
          unsubscribe = jobs.subscribe(id, (job) => {
            ws.send(JSON.stringify(toView(job)))
          })
          const raw = ws.raw as unknown as { terminate(): void }
          terminate = () => raw.terminate()
          sockets.add(terminate)
        },
        onClose() {
          unsubscribe()
          sockets.delete(terminate)
        },
      }
    }),
  )

  return {
    app,
    jobs,
    requests,
    // ここから下は、デモで障害を起こすためのもの
    dropStreams: () => streams.forEach((stop) => stop()),
    dropSockets: () => sockets.forEach((terminate) => terminate()),
    rejectNextStream: (status: ContentfulStatusCode) => {
      rejectNextStream = status
    },
  }
}
