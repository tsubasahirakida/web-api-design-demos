// curl で試すためのサーバ。WAITLIST=1 で status が waitlisted になる
import { serve } from '@hono/node-server'
import { z } from 'zod'
import { createApp } from './app.js'

// 環境変数も外から来る値なので、検証する
const env = z
  .object({
    WAITLIST: z.enum(['0', '1']).default('0'),
    PORT: z.coerce.number().int().min(0).max(65535).default(0), // 0 は空きポート
  })
  .parse(process.env)

const app = createApp({ waitlist: env.WAITLIST === '1' })
serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`http://localhost:${info.port}/events/1`)
})
