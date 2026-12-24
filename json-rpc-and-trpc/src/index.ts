// curl で試すためのサーバ
import { serve } from '@hono/node-server'
import { z } from 'zod'
import { createApp } from './app.js'
import { createRouter } from './router.js'
import { createStore } from './store.js'

// 環境変数も外から来る値なので、検証する
const env = z
  .object({ PORT: z.coerce.number().int().min(0).max(65535).default(0) })
  .parse(process.env)

const store = createStore()
const app = createApp(store, createRouter(store))

serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`http://localhost:${info.port}/events/evt_2`)
})
