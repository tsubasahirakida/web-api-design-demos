// curl で試すためのサーバ
import { serve } from '@hono/node-server'
import { WebSocketServer } from 'ws'
import { z } from 'zod'
import { createApp } from './app.js'

// 環境変数も外から来る値なので、検証する
const env = z
  .object({
    PORT: z.coerce.number().int().min(0).max(65535).default(0), // 0 は空きポート
  })
  .parse(process.env)

const { app, jobs } = createApp()

// ワーカーの代わり。作られたジョブを、3秒ごとに1段階進める
let next = 1
setInterval(() => {
  const job = jobs.get(`exp_${next}`)
  if (!job) return
  if (job.status === 'queued') jobs.start(job.id)
  else if (job.progress < 80) jobs.progress(job.id, job.progress + 40)
  else {
    jobs.succeed(job.id)
    next += 1
  }
}, 3000)

serve(
  {
    fetch: app.fetch,
    port: env.PORT,
    websocket: { server: new WebSocketServer({ noServer: true }) },
  },
  (info) => {
    console.log(`http://localhost:${info.port}`)
  },
)
