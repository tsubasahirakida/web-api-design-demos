// curl で試すためのサーバ。gRPC と Connect を別のポートで起動する
import type { AddressInfo } from 'node:net'
import { z } from 'zod'
import { bookingRoutes, createConnectServer, createGrpcServer } from './app.js'
import { createStore } from './store.js'

// 環境変数も外から来る値なので、検証する
const port = z.coerce.number().int().min(0).max(65535).default(0)
const env = z.object({ PORT: port, GRPC_PORT: port }).parse(process.env)

const routes = bookingRoutes(createStore())

const connectServer = createConnectServer(routes)
connectServer.listen(env.PORT, () => {
  const { port } = connectServer.address() as AddressInfo
  console.log(`Connect (HTTP/1.1): http://localhost:${port}`)
})

const grpc = createGrpcServer(routes)
grpc.listen(env.GRPC_PORT, () => {
  const { port } = grpc.address() as AddressInfo
  console.log(`gRPC (HTTP/2): localhost:${port}`)
})
