// HTTP の入口と、実行の前の検査
import { usePersistedOperations } from '@graphql-yoga/plugin-persisted-operations'
import {
  GraphQLError,
  NoSchemaIntrospectionCustomRule,
  parse,
  type ExecutionArgs,
  type ParseOptions,
  type Source,
} from 'graphql'
import { createYoga, type Plugin } from 'graphql-yoga'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { estimateCost } from './cost.js'
import { createDb, type Db } from './db.js'
import { createLimiter } from './limiter.js'
import { schema, type Context } from './schema.js'
import { createService } from './service.js'

export type Options = {
  db?: Db
  dataLoader?: boolean
  // 指定すると、登録したクエリだけを受ける（ハッシュ -> クエリ）
  trusted?: Map<string, string>
  maxCost?: number
  now?: () => number
}

export const MAX_COST = 1000
const BUCKET = { capacity: 2000, refillPerSecond: 100 } // 例の値

// 例の値のトークン
const tokens = new Map([
  ['Bearer example-token-usr_1', 'usr_1'],
  ['Bearer example-token-usr_2', 'usr_2'],
  ['Bearer example-token-org_1', 'org_1'],
])

// 登録していないクエリを断るときの形
const refused = (code: string) => ({
  message: '登録したクエリだけを受け付けます',
  extensions: { code, http: { status: 400 } },
})

export function createApp(options: Options = {}) {
  const db = options.db ?? createDb()
  const maxCost = options.maxCost ?? MAX_COST
  // 容量より重い要求は待っても通らないので、設定の誤りにする
  if (maxCost > BUCKET.capacity) throw new Error('maxCost が容量を超える')
  const take = createLimiter(
    BUCKET.capacity,
    BUCKET.refillPerSecond,
    options.now,
  )

  const guard: Plugin = {
    // 大きすぎる文書は、構文解析の途中で打ち切る
    onParse({ setParseFn }) {
      setParseFn((source: string | Source, parseOptions?: ParseOptions) =>
        parse(source, { ...parseOptions, maxTokens: 1000 }),
      )
    },
    // introspection は、この見積もりの対象外なので断る
    onValidate({ addValidationRule }) {
      addValidationRule(NoSchemaIntrospectionCustomRule)
    },
    // 実行の前に、コストを見積もって、上限とレート制限を確かめる
    onExecute({ args, setResultAndStopExecution }) {
      const { contextValue, document, operationName, variableValues } =
        args as ExecutionArgs
      const { viewerId } = contextValue as Context
      const reject = (
        message: string,
        code: string,
        status: number,
        extra: { cost?: number; retryAfter?: number } = {},
      ) => {
        const { cost, retryAfter } = extra
        setResultAndStopExecution({
          errors: [
            new GraphQLError(message, {
              extensions: {
                code,
                ...(cost === undefined ? {} : { cost, maxCost }),
                http: {
                  status,
                  headers:
                    retryAfter === undefined
                      ? {}
                      : { 'retry-after': String(retryAfter) },
                },
              },
            }),
          ],
        })
      }

      let cost: number
      try {
        cost = estimateCost(schema, document, operationName, variableValues)
      } catch (error) {
        if (!(error instanceof GraphQLError)) throw error
        const { code } = error.extensions
        return reject(
          error.message,
          typeof code === 'string' ? code : 'BAD_USER_INPUT',
          400,
        )
      }
      if (cost > maxCost) {
        return reject('クエリが重すぎます', 'QUERY_TOO_EXPENSIVE', 400, {
          cost,
        })
      }
      const retryAfter = take(viewerId, cost) // 認証した相手ごとに数える
      if (retryAfter > 0) {
        return reject('しばらく待ってください', 'RATE_LIMITED', 429, {
          cost,
          retryAfter,
        })
      }
    },
  }

  const trusted = options.trusted
  const yoga = createYoga<{ viewerId: string }, Context>({
    schema,
    context: ({ viewerId }) => ({
      viewerId,
      // DataLoader を含む業務の層は、要求ごとに作る
      service: createService(db, viewerId, {
        dataLoader: options.dataLoader ?? true,
      }),
    }),
    plugins: [
      guard,
      ...(trusted
        ? [
            usePersistedOperations({
              getPersistedOperation: (hash) => trusted.get(hash) ?? null,
              // 既定は 200 で返すので、ステータスと code を指定する
              customErrors: {
                persistedQueryOnly: refused('PERSISTED_QUERY_ONLY'),
                notFound: refused('PERSISTED_QUERY_NOT_IN_LIST'),
                keyNotFound: refused('PERSISTED_QUERY_ID_REQUIRED'),
              },
            }),
          ]
        : []),
    ],
    graphiql: false,
    landingPage: false,
    cors: false,
    logging: false,
  })

  const app = new Hono()
  app.use('/graphql', bodyLimit({ maxSize: 16 * 1024 }))
  app.on(['GET', 'POST'], '/graphql', (c) => {
    const viewerId = tokens.get(c.req.header('authorization') ?? '')
    if (!viewerId) {
      c.header('WWW-Authenticate', 'Bearer realm="example"')
      return c.json({ title: 'Unauthorized' }, 401)
    }
    // フォーム形式などは、別のサイトから確認なしで送れるので受けない
    const type = c.req.header('content-type')?.split(';')[0]?.trim()
    if (c.req.method === 'POST' && type !== 'application/json') {
      return c.json({ title: 'Unsupported Media Type' }, 415)
    }
    return yoga.fetch(c.req.raw, { viewerId })
  })
  return app
}
