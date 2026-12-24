import {
  buildSchema,
  getNamedType,
  getNullableType,
  isInputObjectType,
  isInterfaceType,
  isListType,
  isNonNullType,
  isObjectType,
  parse,
  type GraphQLType,
} from 'graphql'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { createApp, type Options } from './app.js'
import { persisted, tokenOf, type Request } from './client.js'
import { estimateCost, MUTATION_WEIGHT } from './cost.js'
import { createDb } from './db.js'
import {
  ALIASES,
  DOUBLING,
  FRAGMENT,
  hashOf,
  LIST,
  NESTED,
  trustedDocuments,
} from './queries.js'
import { schema } from './schema.js'

const responseSchema = z.object({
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

async function send(
  body: Request | Request[],
  {
    user = 'usr_1',
    app,
    options,
  }: {
    user?: string
    app?: ReturnType<typeof createApp>
    options?: Options
  } = {},
) {
  const res = await (app ?? createApp(options)).request('/graphql', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/graphql-response+json',
      authorization: tokenOf(user),
    },
    body: JSON.stringify(body),
  })
  const parsed = responseSchema.parse(await res.json())
  return {
    status: res.status,
    retryAfter: res.headers.get('retry-after'),
    code: parsed.errors?.[0]?.extensions?.code,
    ...parsed,
  }
}

const cost = (query: string, variables?: Record<string, unknown>) =>
  estimateCost(schema, parse(query), undefined, variables)

describe('コストの見積もり', () => {
  it('件数を掛けて数える', () => {
    // upcomingEvents 1 + edges 1 + 10 × (node, title, organizer, name)
    expect(cost(LIST)).toBe(42)
  })

  it('別名は1つずつ数える', () => {
    expect(cost(ALIASES)).toBe(50 * 202)
  })

  it('フラグメントの中の edges にも、呼び出し元の件数が掛かる', () => {
    expect(cost(FRAGMENT)).toBe(402)
  })

  it('変数は上限に丸めてから掛ける', () => {
    expect(cost(NESTED, { n: 100000 })).toBe(cost(NESTED, { n: 100 }))
  })

  it('変数の省略時の値も使う', () => {
    const query = `query ($n: Int = 100) {
      upcomingEvents(first: $n) { edges { node { title } } }
    }`
    expect(cost(query)).toBe(202)
  })

  it('倍々のフラグメントも、すぐに計算できる', () => {
    expect(cost(DOUBLING)).toBeGreaterThan(1_000_000)
  })

  it('書き換えは重く数え、別名の分だけ増える', () => {
    const one =
      'a: cancelReservation(input: { reservationId: "x" }) { __typename }'
    const two = one.replace('a:', 'b:')
    expect(cost(`mutation { ${one} ${two} }`)).toBe(2 * (MUTATION_WEIGHT + 1))
    expect(cost(`mutation { ...M } fragment M on Mutation { ${one} }`)).toBe(
      MUTATION_WEIGHT + 1,
    )
  })

  it('件数の上限が分からないリストは、文字列のリストでも断る', () => {
    const tags = buildSchema('type Query { tags: [String!]! }')
    expect(() =>
      estimateCost(tags, parse('{ tags }'), undefined, undefined),
    ).toThrow('コストを見積もれない')
  })

  // 入力のリストを足すなら、件数の上限と、件数の掛け算が要る
  it('引数と入力の項目に、リストはない', () => {
    const types: GraphQLType[] = []
    for (const type of Object.values(schema.getTypeMap())) {
      if (type.name.startsWith('__')) continue
      if (isObjectType(type) || isInterfaceType(type)) {
        for (const field of Object.values(type.getFields())) {
          types.push(...field.args.map((arg) => arg.type))
        }
      }
      if (isInputObjectType(type)) {
        types.push(...Object.values(type.getFields()).map((f) => f.type))
      }
    }
    expect(types.length).toBeGreaterThan(0)
    for (const type of types) {
      expect(isListType(getNullableType(type))).toBe(false)
    }
  })

  // 件数の上限がないリストを足すと、見積もりの前提が崩れる
  it('リストは Connection の edges だけで、first が必須', () => {
    for (const type of Object.values(schema.getTypeMap())) {
      if (type.name.startsWith('__')) continue
      if (!isObjectType(type) && !isInterfaceType(type)) continue
      for (const field of Object.values(type.getFields())) {
        const inner = isNonNullType(field.type) ? field.type.ofType : field.type
        if (isListType(inner)) {
          expect(`${type.name}.${field.name}`).toMatch(/Connection\.edges$/)
        }
        if (getNamedType(field.type).name.endsWith('Connection')) {
          const first = field.args.find((a) => a.name === 'first')
          expect(first && isNonNullType(first.type)).toBe(true)
        }
      }
    }
  })
})

describe('実行の前に断る', () => {
  it.each([
    ['入れ子', { query: NESTED, variables: { n: 100 } }, 'QUERY_TOO_EXPENSIVE'],
    ['別名', { query: ALIASES }, 'QUERY_TOO_EXPENSIVE'],
    ['フラグメント', { query: DOUBLING }, 'QUERY_TOO_EXPENSIVE'],
    ['first: 0', { query: NESTED, variables: { n: 0 } }, 'BAD_USER_INPUT'],
  ])('%s', async (_name, body, code) => {
    const db = createDb()
    const res = await send(body, { options: { db } })
    expect(res.status).toBe(400)
    expect(res.code).toBe(code)
    expect(db.log).toEqual([]) // SQL は1回も実行しない
  })

  it('大きすぎる文書と introspection', async () => {
    const big = `{ ${'viewer { __typename } '.repeat(400)} }`
    expect((await send({ query: big })).status).toBe(400)
    const res = await send({ query: '{ __schema { types { name } } }' })
    expect(res.data).toBeUndefined()
    expect(res.errors).toBeDefined()
  })

  it('まとめて送る要求（batching）は受けない', async () => {
    const res = await createApp().request('/graphql', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: tokenOf('usr_1'),
      },
      body: JSON.stringify([{ query: LIST }, { query: LIST }]),
    })
    expect(res.status).toBe(400)
  })

  it('GET では書き換えない', async () => {
    const db = createDb()
    const query = encodeURIComponent(
      'mutation { cancelReservation(input: { reservationId: "rsv_1" }) { __typename } }',
    )
    const res = await createApp({ db }).request(`/graphql?query=${query}`, {
      headers: { authorization: tokenOf('usr_1') },
    })
    expect(res.status).toBe(405)
    expect(db.log).toEqual([])
  })

  it('フォーム形式の POST は受けない', async () => {
    const res = await createApp().request('/graphql', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        authorization: tokenOf('usr_1'),
      },
      body: 'query=%7Bviewer%7B__typename%7D%7D',
    })
    expect(res.status).toBe(415)
  })

  it('量を使い切ると 429 と Retry-After を返し、時間がたつと通る', async () => {
    let time = 0
    const app = createApp({ now: () => time })
    const query = FRAGMENT // 402
    for (let n = 0; n < 4; n += 1) {
      expect((await send({ query }, { app })).status).toBe(200)
    }
    const limited = await send({ query }, { app })
    expect(limited.status).toBe(429)
    expect(limited.retryAfter).toBe('1')
    // ほかの利用者は通る
    expect((await send({ query }, { app, user: 'usr_2' })).status).toBe(200)
    time += 1000
    expect((await send({ query }, { app })).status).toBe(200)
  })
})

describe('登録したクエリだけを受ける', () => {
  const options = { trusted: trustedDocuments }

  it('文章で送ると断り、登録したハッシュは通る', async () => {
    const refused = await send({ query: LIST }, { options })
    expect(refused.status).toBe(400)
    expect(refused.data).toBeUndefined()
    const ok = await send(persisted(hashOf(LIST)), { options })
    expect(ok.errors).toBeUndefined()
  })

  it('変数は自由なので、コストの確認は要る', async () => {
    const res = await send(persisted(hashOf(NESTED), { n: 100000 }), {
      options,
    })
    expect(res.code).toBe('QUERY_TOO_EXPENSIVE')
  })
})

it('DataLoader で、主催者の読み込みが1回になる', async () => {
  const counts = []
  for (const dataLoader of [false, true]) {
    const db = createDb()
    await send({ query: LIST }, { options: { db, dataLoader } })
    counts.push(db.log.length)
  }
  expect(counts).toEqual([11, 2])
})

describe('認可', () => {
  const attendees =
    '{ node(id: "evt_1") { ... on Event { reservations(first: 10) { edges { node { id } } } } } }'
  const cancel =
    'mutation { cancelReservation(input: { reservationId: "rsv_1" }) { __typename } }'

  it('予約を返す項目は、下でテストしたものだけ', () => {
    const targets = ['Reservation', 'ReservationConnection', 'Node']
    const found: string[] = []
    for (const type of Object.values(schema.getTypeMap())) {
      if (!isObjectType(type) || type.name.startsWith('__')) continue
      for (const field of Object.values(type.getFields())) {
        if (targets.includes(getNamedType(field.type).name)) {
          found.push(`${type.name}.${field.name}`)
        }
      }
    }
    // 項目を足したら、ここと下のテストの両方に足す
    expect(found.sort()).toEqual([
      'CancelReservationSuccess.reservation',
      'Event.reservations',
      'Query.node',
      'Query.reservation',
      'ReservationEdge.node',
      'Viewer.reservations',
    ])
  })

  it.each([
    ['reservation', '{ reservation(id: "rsv_1") { id } }'],
    ['node', '{ node(id: "rsv_1") { id } }'],
    ['勉強会の予約の一覧', attendees],
    [
      '自分の予約の一覧',
      '{ viewer { reservations(first: 10) { edges { node { id } } } } }',
    ],
    ['取り消し', cancel],
  ])('usr_2 は、%s から rsv_1 を読めない', async (_name, query) => {
    const db = createDb()
    const res = await send({ query }, { user: 'usr_2', options: { db } })
    expect(JSON.stringify(res.data ?? null)).not.toContain('rsv_1')
    const after = await send(
      { query: '{ reservation(id: "rsv_1") { status } }' },
      { options: { db } },
    )
    expect(after.data).toEqual({ reservation: { status: 'RESERVED' } })
  })

  it('本人と主催者は読める。取り消せるのは本人だけ', async () => {
    const query = '{ reservation(id: "rsv_1") { id } }'
    for (const user of ['usr_1', 'org_1']) {
      expect((await send({ query }, { user })).data).toEqual({
        reservation: { id: 'rsv_1' },
      })
    }
    expect((await send({ query: cancel }, { user: 'org_1' })).code).toBe(
      'FORBIDDEN',
    )
    expect((await send({ query: cancel })).data).toEqual({
      cancelReservation: { __typename: 'CancelReservationSuccess' },
    })
  })
})
