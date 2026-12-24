import { describe, expect, it } from 'vitest'
import { createApp, type Exchange } from './app.js'
import {
  createBatchClient,
  createClient,
  isUnknown,
  seatMessage,
} from './client.js'
import { handleJsonRpc } from './json-rpc.js'
import { listen } from './listen.js'
import { createRouterV2 } from './router-v2.js'
import { createRouter } from './router.js'
import { createStore } from './store.js'

const request = { eventId: 'evt_2', userId: 'usr_1', requestId: 'req_1' }

describe('tRPC', () => {
  it('古いクライアントは、変更後の応答を検査せずに誤表示する', async () => {
    const store = createStore()
    const server = await listen(createApp(store, createRouterV2(store)))
    try {
      const client = createClient(server.url)
      const event = await client.event.get.query({ id: 'evt_1' })
      expect(seatMessage(event)).toBe('予約できます')
      await expect(
        client.reservation.create.mutate(request),
      ).rejects.toMatchObject({ data: { code: 'BAD_REQUEST' } })
    } finally {
      await server.close()
    }
  })

  it('時間切れは不明で、同じ requestId なら1件のまま', async () => {
    const store = createStore()
    const router = createRouter(store, { afterWriteMs: 200 })
    const server = await listen(createApp(store, router))
    try {
      const client = createClient(server.url)
      const error: unknown = await client.reservation.create
        .mutate(request, { signal: AbortSignal.timeout(50) })
        .catch((e: unknown) => e)
      expect(isUnknown(error)).toBe(true)
      await client.reservation.create.mutate(request)
      expect(store.findEvent('evt_2')?.reservedCount).toBe(13)
    } finally {
      await server.close()
    }
  })

  it('業務の失敗は reason で分かり、不明ではない', async () => {
    const store = createStore()
    const server = await listen(createApp(store, createRouter(store)))
    try {
      const client = createClient(server.url)
      const error: unknown = await client.reservation.create
        .mutate({ ...request, eventId: 'evt_1' })
        .catch((e: unknown) => e)
      expect(error).toMatchObject({ data: { reason: 'full' } })
      expect(JSON.stringify(error)).not.toContain('stack')
      expect(isUnknown(error)).toBe(false)
    } finally {
      await server.close()
    }
  })

  it('まとめて送ると、一部の失敗は 207 になる', async () => {
    const store = createStore()
    const log: Exchange[] = []
    const failures: string[] = []
    const app = createApp(store, createRouter(store), log, (path, code) =>
      failures.push(`${path} ${code}`),
    )
    const server = await listen(app)
    try {
      const client = createBatchClient(server.url)
      await Promise.allSettled([
        client.event.get.query({ id: 'evt_2' }),
        client.event.get.query({ id: 'evt_999' }),
      ])
      expect(log.map((e) => e.status)).toEqual([207])
      expect(failures).toEqual(['event.get NOT_FOUND'])
    } finally {
      await server.close()
    }
  })
})

describe('想定外のエラー', () => {
  it('内部の message を返さない', async () => {
    const store = createStore()
    store.findEvent = () => {
      throw new Error('db password is wrong')
    }
    // REST は findEvent を使わないので、tRPC の応答だけを見る
    const app = createApp(store, createRouter(store))
    const res = await app.request(
      '/trpc/event.get?input=%7B%22id%22%3A%22a%22%7D',
    )
    const text = await res.text()
    expect(res.status).toBe(500)
    expect(text).toContain('internal error')
    expect(text).not.toContain('password')
  })
})

describe('JSON-RPC', () => {
  const run = (message: unknown) => {
    const reply = handleJsonRpc(createStore(), JSON.stringify(message))
    return reply === undefined ? undefined : (JSON.parse(reply) as unknown)
  }
  const get = { jsonrpc: '2.0', method: 'events.get' }

  it('通知には、何も返さない', () => {
    expect(run(get)).toBeUndefined()
    expect(run([get, get])).toBeUndefined()
  })

  it('形の誤りを、決められた番号で返す', () => {
    expect(run([])).toMatchObject({ error: { code: -32600 } })
    expect(handleJsonRpc(createStore(), '{')).toContain('-32700')
    expect(run({ ...get, id: 1 })).toMatchObject({ error: { code: -32602 } })
  })
})
