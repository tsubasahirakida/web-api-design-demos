// curl で試すためのサーバ。gRPC は別のポートで起動する
import type { AddressInfo } from 'node:net'
import { serve } from '@hono/node-server'
import { z } from 'zod'
import { createApp } from './app.js'
import { createGrpcServer } from './grpc.js'
import { createStore } from './store.js'

// 環境変数も外から来る値なので、検証する
const port = z.coerce.number().int().min(0).max(65535).default(0)
const env = z.object({ PORT: port, GRPC_PORT: port }).parse(process.env)

const store = createStore()

serve({ fetch: createApp(store).fetch, port: env.PORT }, (info) => {
  console.log(`HTTP/1.1: http://localhost:${info.port}/events/evt_2`)
})

const grpc = createGrpcServer(store)
grpc.listen(env.GRPC_PORT, () => {
  const { port } = grpc.address() as AddressInfo
  console.log(`gRPC: localhost:${port}`)
})
