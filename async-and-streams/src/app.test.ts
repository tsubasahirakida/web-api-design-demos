import { Hono } from 'hono'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { describe, expect, it } from 'vitest'
import { createApp } from './app.js'
import { pollExport, watchExport } from './client.js'
import { listen } from './listen.js'

const post = (app: Hono, key: string) =>
  app.request('/events/evt_1/exports', {
    method: 'POST',
    headers: { 'idempotency-key': key },
  })

describe('書き出しのジョブ', () => {
  it('同じキーで送り直しても、ジョブは1つ', async () => {
    const { app } = createApp()
    const first = await post(app, '"a"')
    const second = await post(app, '"a"')
    expect(first.status).toBe(202)
    expect(second.headers.get('location')).toBe(first.headers.get('location'))
  })

  it('キーがなければ 400', async () => {
    const { app } = createApp()
    const res = await app.request('/events/evt_1/exports', { method: 'POST' })
    expect(res.status).toBe(400)
  })

  it('失敗したジョブも 200 で読め、終われば Retry-After を付けない', async () => {
    const { app, jobs } = createApp()
    await post(app, '"a"')
    jobs.fail('exp_1', 'x')
    const res = await app.request('/exports/exp_1')
    expect(res.status).toBe(200)
    expect(res.headers.get('retry-after')).toBeNull()
  })

  it('期限が過ぎた結果は 410', async () => {
    let time = 0
    const { app, jobs } = createApp({ now: () => time })
    await post(app, '"a"')
    jobs.succeed('exp_1')
    expect((await app.request('/exports/exp_1/file')).status).toBe(200)
    time += 24 * 60 * 60 * 1000
    expect((await app.request('/exports/exp_1/file')).status).toBe(410)
  })
})

describe('SSE', () => {
  it('Last-Event-ID より後のイベントを送り直す', async () => {
    const { app, jobs } = createApp()
    await post(app, '"a"')
    jobs.start('exp_1') // version 2
    jobs.succeed('exp_1') // version 3
    const res = await app.request('/exports/exp_1/events', {
      headers: { 'last-event-id': '1' },
    })
    const text = await res.text() // 終わりのイベントで閉じる
    expect(text).toContain('id: 2\n')
    expect(text).toContain('id: 3\n')
  })

  it('最後まで受け取っていれば 204', async () => {
    const { app, jobs } = createApp()
    await post(app, '"a"')
    jobs.succeed('exp_1')
    const res = await app.request('/exports/exp_1/events', {
      headers: { 'last-event-id': '2' },
    })
    expect(res.status).toBe(204)
  })

  it('何もない間はコメント行を送る', async () => {
    const { app, dropStreams } = createApp({ heartbeatMs: 5 })
    await post(app, '"a"')
    const res = await app.request('/exports/exp_1/events')
    setTimeout(dropStreams, 50)
    expect(await res.text()).toContain(': keep-alive')
  })
})

describe('クライアント', () => {
  it('知らない status は終わっていないものとして待ち、上限で不明にする', async () => {
    const app = new Hono().get('/job', (c) =>
      c.json({
        id: 'exp_1',
        status: 'paused',
        finished: false,
        progress: 0,
        version: 1,
      }),
    )
    const server = await listen(app)
    let time = 0
    const result = await pollExport({
      url: `${server.url}/job`,
      maxWaitMs: 10_000,
      now: () => time,
      sleep: (ms) => void (time += ms),
    })
    expect(result.state).toBe('unknown')
    await server.close()
  })

  it('知らない status でも、finished なら読むのをやめる', async () => {
    let count = 0
    const app = new Hono().get('/job', (c) => {
      count += 1
      return c.json({
        id: 'exp_1',
        status: 'cancelled',
        finished: true,
        progress: 0,
        version: 2,
      })
    })
    const server = await listen(app)
    const result = await pollExport({ url: `${server.url}/job` })
    expect(result.state).toBe('unrecognized')
    expect(count).toBe(1)
    await server.close()
  })

  it('本文が途中で切れても、読み直す', async () => {
    const body = JSON.stringify({
      id: 'exp_1',
      status: 'succeeded',
      finished: true,
      progress: 100,
      version: 2,
    })
    let count = 0
    const server = createServer((_req, res) => {
      count += 1
      res.writeHead(200, { 'content-length': Buffer.byteLength(body) })
      if (count === 1) res.write(body.slice(0, 10), () => res.destroy())
      else res.end(body)
    })
    await new Promise<void>((done) => server.listen(0, done))
    const { port } = server.address() as AddressInfo
    const result = await pollExport({
      url: `http://localhost:${port}/job`,
      sleep: () => {},
    })
    expect(result.state).toBe('done')
    expect(count).toBe(2)
    server.close()
  })

  it('401 なら待たずにやめる', async () => {
    const app = new Hono().get('/job', (c) => c.body(null, 401))
    const server = await listen(app)
    const result = await pollExport({ url: `${server.url}/job` })
    expect(result).toEqual({ state: 'stopped', status: 401 })
    await server.close()
  })

  it('イベントが届かなくても、間隔を空けた GET で追いつく', async () => {
    const built = createApp()
    // イベントを一切送らない中継があるのと同じ状態にする
    const app = new Hono()
      .get('/exports/exp_1/events', () => {
        const body = new ReadableStream({
          start: (controller) =>
            controller.enqueue(new TextEncoder().encode(': open\n\n')),
        })
        return new Response(body, {
          headers: { 'content-type': 'text/event-stream' },
        })
      })
      .route('/', built.app)
    const server = await listen(app)
    await post(app, '"a"')
    const watch = watchExport({
      url: `${server.url}/exports/exp_1`,
      refreshOnOpen: false,
      safetyMs: 20,
    })
    built.jobs.succeed('exp_1')
    expect((await watch.outcome).state).toBe('done')
    await server.close()
  })
})
