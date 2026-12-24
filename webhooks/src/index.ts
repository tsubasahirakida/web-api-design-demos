// curl で試すための受け手
import { serve } from '@hono/node-server'
import { z } from 'zod'
import { createApp } from './app.js'

// 環境変数も外から来る値なので、検証する
const env = z
  .object({
    PORT: z.coerce.number().int().min(0).max(65535).default(0), // 0 は空きポート
    // 例の値。本物の鍵は環境変数で渡し、コードに書かない
    WEBHOOK_SECRET: z
      .string()
      .startsWith('whsec_')
      .default(
        `whsec_${Buffer.from('demo-only-old-secret-do-not-use').toString('base64')}`,
      ),
  })
  .parse(process.env)

const { app, processPending, db } = createApp({ secrets: [env.WEBHOOK_SECRET] })

setInterval(() => {
  processPending()
  if (db.mails.length) console.log(db.mails.splice(0).join(' / '))
}, 1000)

serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`http://localhost:${info.port}/webhooks`)
})
