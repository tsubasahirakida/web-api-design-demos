import { createYoga } from 'graphql-yoga'
import { Hono } from 'hono'
import { createDemoSchema, type Options } from './schema.js'
import { createStore, type Store } from './store.js'

export function createApp(options: Options = {}, store: Store = createStore()) {
  const yoga = createYoga({
    schema: createDemoSchema(store, options),
    logging: false,
  })
  return new Hono().on(['GET', 'POST'], '/graphql', (c) =>
    yoga.fetch(c.req.raw),
  )
}
