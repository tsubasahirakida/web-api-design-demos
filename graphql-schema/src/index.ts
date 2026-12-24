// curl やブラウザの GraphiQL で試すためのサーバ
import { serve } from '@hono/node-server'
import { z } from 'zod'
import { createApp } from './app.js'

// 環境変数も外から来る値なので、検証する
const env = z
  .object({
    PORT: z.coerce.number().int().min(0).max(65535).default(0), // 0 は空きポート
  })
  .parse(process.env)

serve({ fetch: createApp().fetch, port: env.PORT }, (info) => {
  console.log(`http://localhost:${info.port}/graphql`)
})
