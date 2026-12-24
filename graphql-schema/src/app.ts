// GraphQL の入口と、比べるための REST の入口
import type { ExecutionArgs } from 'graphql'
import { createYoga, type Plugin } from 'graphql-yoga'
import { Hono } from 'hono'
import { viewerOf } from './auth.js'
import { createBookingSchema, type Context } from './schema.js'
import { restRoutes } from './rest.js'
import { createStore } from './store.js'
import { recordUsage, type Usage } from './usage.js'

export type Options = {
  removeOrganizerName?: boolean
  usage?: Usage
}

export function createApp(options: Options = {}) {
  const store = createStore()
  const schema = createBookingSchema(store, options)

  // 検証を通って実行する操作の、項目を数える
  const usagePlugin: Plugin = {
    onExecute({ args }) {
      if (!options.usage) return
      // プラグインの args は any なので、型を付けてから使う
      const { contextValue, document, operationName, schema } =
        args as ExecutionArgs
      const { request } = contextValue as { request: Request }
      recordUsage(
        options.usage,
        request.headers.get('x-client-name') ?? 'unknown',
        schema,
        document,
        operationName ?? undefined,
      )
    },
  }

  const yoga = createYoga<object, Context>({
    schema,
    context: ({ request }) => ({
      viewerId: viewerOf(request.headers.get('authorization')),
    }),
    plugins: [usagePlugin],
    logging: false,
  })

  const app = new Hono()
  app.on(['GET', 'POST'], '/graphql', (c) => yoga.fetch(c.req.raw))
  app.route('/', restRoutes(store))
  return app
}
