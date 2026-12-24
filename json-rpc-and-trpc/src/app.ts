import type { AnyTRPCRouter } from '@trpc/server'
import { fetchRequestHandler } from '@trpc/server/adapters/fetch'
import { Hono } from 'hono'
import { handleJsonRpc } from './json-rpc.js'
import type { Store } from './store.js'

export type Exchange = {
  method: string
  path: string
  requestBody: string
  status: number
  responseBody: string
}

export function createApp(
  store: Store,
  router: AnyTRPCRouter,
  log?: Exchange[],
  // tRPC の失敗を、関数ごとに受け取る（監視で数える）
  onError?: (path: string | undefined, code: string) => void,
) {
  const app = new Hono()

  // デモ用の記録。実際のサーバでは、本文をそのままログに書かない
  app.use(async (c, next) => {
    const requestBody = await c.req.raw.clone().text()
    await next()
    const { pathname, search } = new URL(c.req.url)
    log?.push({
      method: c.req.method,
      path: pathname + search,
      requestBody,
      status: c.res.status,
      responseBody: await c.res.clone().text(),
    })
  })

  // tRPC
  app.all('/trpc/*', (c) =>
    fetchRequestHandler({
      endpoint: '/trpc',
      req: c.req.raw,
      router,
      onError: ({ path, error }) => onError?.(path, error.code),
    }),
  )

  // 比べるための REST
  app.get('/events/:id', (c) => {
    const event = store.findEvent(c.req.param('id'))
    if (event) return c.json(event)
    return c.body(
      JSON.stringify({ type: 'about:blank', title: 'Not Found', status: 404 }),
      404,
      { 'content-type': 'application/problem+json' },
    )
  })

  // JSON-RPC（HTTP）
  app.post('/rpc', async (c) => {
    const reply = handleJsonRpc(store, await c.req.text())
    if (reply === undefined) return c.body(null, 204)
    return c.body(reply, 200, { 'content-type': 'application/json' })
  })

  return app
}
