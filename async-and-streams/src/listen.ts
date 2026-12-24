import { serve } from '@hono/node-server'
import type { Hono } from 'hono'
import { WebSocketServer } from 'ws'

// 空いているポートでサーバを起動し、URL と停止する関数を返す
export function listen(app: Hono) {
  const wss = new WebSocketServer({ noServer: true })
  return new Promise<{ url: string; close: () => Promise<void> }>((resolve) => {
    const server = serve(
      { fetch: app.fetch, port: 0, websocket: { server: wss } },
      (info) => {
        resolve({
          url: `http://localhost:${info.port}`,
          close: () =>
            new Promise<void>((done, fail) => {
              wss.clients.forEach((client) => client.terminate())
              server.close((error) => (error ? fail(error) : done()))
              // 開いたままの SSE があると、close だけでは終わらない
              if ('closeAllConnections' in server) server.closeAllConnections()
            }),
        })
      },
    )
  })
}
