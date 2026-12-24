import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { createApp, type Options } from './app.js'
import { createBookingSchema } from './schema.js'
import { createStore } from './store.js'
import { deprecatedUsage, type Usage } from './usage.js'

const resultSchema = z.object({
  data: z.unknown().optional(),
  errors: z
    .array(
      z.object({
        message: z.string(),
        extensions: z.object({ code: z.string().optional() }).optional(),
      }),
    )
    .optional(),
})

async function run(
  query: string,
  options: Options = {},
  headers: Record<string, string> = {},
  app = createApp(options),
) {
  const res = await app.request('/graphql', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/graphql-response+json',
      ...headers,
    },
    body: JSON.stringify({ query }),
  })
  return { status: res.status, ...resultSchema.parse(await res.json()) }
}

const viewer = { authorization: 'Bearer example-token-usr_1' }
const ids = z.object({
  upcomingEvents: z.object({
    edges: z.array(
      z.object({ cursor: z.string(), node: z.object({ id: z.string() }) }),
    ),
    pageInfo: z.object({ hasNextPage: z.boolean() }),
  }),
})

describe('Connection', () => {
  it('カーソルの次から読める', async () => {
    const q = (args: string) =>
      `{ upcomingEvents(${args}) { edges { cursor node { id } } pageInfo { hasNextPage } } }`
    const first = ids.parse((await run(q('first: 2'))).data).upcomingEvents
    expect(first.edges.map((e) => e.node.id)).toEqual(['evt_1', 'evt_2'])
    expect(first.pageInfo.hasNextPage).toBe(true)
    const cursor = first.edges[1]?.cursor ?? ''
    const next = ids.parse(
      (await run(q(`first: 2, after: "${cursor}"`))).data,
    ).upcomingEvents
    expect(next.edges.map((e) => e.node.id)).toEqual(['evt_3'])
    expect(next.pageInfo.hasNextPage).toBe(false)
  })

  it.each(['first: 0', 'first: -1', 'first: 2, after: "xxxx"'])(
    '%s は断る',
    async (args) => {
      const res = await run(`{ upcomingEvents(${args}) { edges { cursor } } }`)
      expect(res.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT')
    },
  )
})

describe('予約', () => {
  const cancel = `mutation {
    cancelReservation(input: { reservationId: "rsv_1" }) {
      reservation { status canCancel }
    }
  }`

  it('ログインしていなければ取り消せない', async () => {
    const res = await run(cancel)
    expect(res.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED')
  })

  it('本人は取り消せる。2回目は取り消せない', async () => {
    const app = createApp()
    const first = await run(cancel, {}, viewer, app)
    expect(first.data).toEqual({
      cancelReservation: {
        reservation: { status: 'CANCELLED', canCancel: false },
      },
    })
    const second = await run(cancel, {}, viewer, app)
    expect(second.errors?.[0]?.extensions?.code).toBe('NOT_CANCELLABLE')
  })

  it('予約した日時は、edge で返る', async () => {
    const res = await run(
      '{ viewer { reservedEvents(first: 5) { edges { reservedAt node { id } } } } }',
      {},
      viewer,
    )
    expect(res.data).toEqual({
      viewer: {
        reservedEvents: {
          edges: [
            { reservedAt: '2027-03-01T03:00:00Z', node: { id: 'evt_1' } },
          ],
        },
      },
    })
  })
})

describe('非推奨の項目', () => {
  it('呼んだクライアントが記録される。消すと要求全体が失敗する', async () => {
    const usage: Usage = new Map()
    const query = '{ event(by: { slug: "types" }) { title organizerName } }'
    await run(query, { usage }, { 'x-client-name': 'mobile/1.4' })
    const schema = createBookingSchema(createStore())
    expect(deprecatedUsage(schema, usage)).toEqual([
      'Event.organizerName <- mobile/1.4: 1回',
    ])
    const removed = await run(query, { removeOrganizerName: true })
    expect(removed.status).toBe(400)
    expect(removed.data).toBeUndefined()
  })

  it('名前付きの操作を operationName なしで送っても数える', async () => {
    const usage: Usage = new Map()
    const res = await run(
      'query EventDetail { event(by: { id: "evt_2" }) { organizerName } }',
      { usage },
    )
    expect(res.errors).toBeUndefined()
    expect(usage.get('Event.organizerName')?.get('unknown')).toBe(1)
  })

  it('フラグメントで指定しても数える', async () => {
    const usage: Usage = new Map()
    await run(
      `query { event(by: { id: "evt_2" }) { ...Name } }
       fragment Name on Event { organizerName }`,
      { usage },
    )
    expect(usage.get('Event.organizerName')?.get('unknown')).toBe(1)
  })
})

it('@oneOf は、2つ指定すると断る', async () => {
  const res = await run(
    '{ event(by: { id: "evt_2", slug: "types" }) { title } }',
  )
  expect(res.status).toBe(400)
  expect(res.data).toBeUndefined()
})
