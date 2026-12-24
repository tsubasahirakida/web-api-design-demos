// curl で試すためのサーバ。SHAPE で応答の形を選ぶ
import { serve } from '@hono/node-server'
import { z } from 'zod'
import { createApp, shapes } from './app.js'

// 環境変数も外から来る値なので、検証する
const env = z
  .object({
    SHAPE: z.enum(shapes).default('original'),
    PORT: z.coerce.number().int().min(0).max(65535).default(0), // 0 は空きポート
  })
  .parse(process.env)

serve({ fetch: createApp(env.SHAPE).fetch, port: env.PORT }, (info) => {
  console.log(`${env.SHAPE}: http://localhost:${info.port}/events/evt_1`)
})
