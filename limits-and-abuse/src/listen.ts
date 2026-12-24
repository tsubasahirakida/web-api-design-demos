import { serve } from '@hono/node-server'
import type { Hono } from 'hono'

// 空いているポートでサーバを起動し、URL と停止する関数を返す
export function listen(app: Pick<Hono, 'fetch'>) {
  return new Promise<{ url: string; close: () => Promise<void> }>((resolve) => {
    const server = serve({ fetch: app.fetch, port: 0 }, (info) => {
      resolve({
        url: `http://localhost:${info.port}`,
        close: () =>
          new Promise<void>((done, fail) => {
            server.close((error) => (error ? fail(error) : done()))
          }),
      })
    })
  })
}
