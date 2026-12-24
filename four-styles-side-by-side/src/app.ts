import { Hono } from 'hono'
import { graphqlApp } from './graphql.js'
import { jsonRpcApp } from './json-rpc.js'
import { restApp } from './rest.js'
import type { Store } from './store.js'

// HTTP/1.1 で受ける3つの形式（gRPC は grpc.ts の別のサーバ）
export function createApp(store: Store) {
  return new Hono()
    .route('/', restApp(store))
    .route('/', graphqlApp(store))
    .route('/', jsonRpcApp(store))
}
