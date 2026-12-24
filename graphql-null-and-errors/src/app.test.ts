import {
  getNamedType,
  isInterfaceType,
  isObjectType,
  isUnionType,
} from 'graphql'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { createApp } from './app.js'
import { ERRORS_QUERY, readErrors, readTyped, RESERVE_QUERY } from './client.js'
import { createDemoSchema, type Options } from './schema.js'
import { createStore } from './store.js'

const responseSchema = z.object({
  data: z.unknown().optional(),
  errors: z
    .array(
      z.object({
        message: z.string(),
        path: z.array(z.unknown()).optional(),
      }),
    )
    .optional(),
})

async function run(
  query: string,
  options: Options = {},
  variables: Record<string, unknown> = {},
  store = createStore(),
) {
  const res = await createApp(options, store).request('/graphql', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/graphql-response+json',
    },
    body: JSON.stringify({ query, variables }),
  })
  const raw: unknown = await res.json()
  return { status: res.status, raw, ...responseSchema.parse(raw) }
}

const ONE = '{ event(id: "evt_2") { title organizer { name } } }'

describe('null の伝わり方', () => {
  it('途中が non-null だと、勉強会ごと null になる', async () => {
    const res = await run(ONE)
    expect(res.data).toEqual({ event: null })
    // 内部の文章は隠れる
    expect(res.errors?.[0]?.message).toBe('Unexpected error.')
    expect(res.errors?.[0]?.path).toEqual(['event', 'organizer', 'name'])
  })

  it('name が nullable なら、名前だけ null になる', async () => {
    const res = await run(ONE, { name: 'String' })
    expect(res.data).toEqual({
      event: { title: '型の勉強会', organizer: { name: null } },
    })
  })

  it('一覧の要素まで non-null だと、data ごと null になる', async () => {
    const res = await run('{ events { organizer { name } } }')
    expect(res.data).toBeNull()
  })
})

describe('予約の結果', () => {
  it.each([
    ['evt_4', '予約できたと表示する'],
    ['evt_1', 'キャンセル待ちを案内する'],
    ['evt_3', '予約の内容を表示する'],
  ])('%s', async (eventId, expected) => {
    const res = await run(RESERVE_QUERY, {}, { eventId })
    expect(readTyped(res.status, res.raw)).toBe(expected)
  })

  it('code を改名すると、errors で分けるクライアントは静かに外れる', async () => {
    const options: Options = {
      failures: 'errors',
      fullCode: 'CAPACITY_EXCEEDED',
    }
    const res = await run(ERRORS_QUERY, options, { eventId: 'evt_1' })
    expect(readErrors(res.status, res.raw)).toBe(
      '結果が分からないと伝え、予約の一覧を確かめる',
    )
  })

  it('知らない型が来ても、成功とは表示しない', async () => {
    for (const eventId of ['evt_limit', 'evt_wait', 'evt_closed']) {
      const res = await run(RESERVE_QUERY, { newTypes: true }, { eventId })
      expect(readTyped(res.status, res.raw)).not.toBe('予約できたと表示する')
    }
  })

  it('クエリの誤りは、実行の前に断られる', async () => {
    const res = await run('mutation { reserveEvent { nope } }')
    expect(res.data).toBeUndefined()
    expect(readTyped(res.status, res.raw)).toBe(
      '送った要求に誤りがある（未実行）',
    )
  })

  it('401 と 429 は、本文より先に見る', () => {
    expect(readTyped(401, { title: 'Unauthorized' })).toBe('ログインし直す')
    expect(readTyped(429, { title: 'Too Many Requests' })).toBe(
      '待ってから、もう一度送れるようにする',
    )
  })

  it.each([
    ['RATE_LIMITED', '待ってから、もう一度送れるようにする'],
    ['QUERY_TOO_EXPENSIVE', '送った要求に誤りがある（未実行）'],
  ])('data の項目がない %s は、path がなくても未実行', (code, expected) => {
    const body = { errors: [{ message: 'x', extensions: { code } }] }
    expect(readTyped(400, body)).toBe(expected)
  })

  it('GraphQL でないエラーの本文は、未実行と扱わない', () => {
    expect(readTyped(502, { title: 'Bad Gateway' })).toBe(
      '結果が分からないと伝え、予約の一覧を確かめる',
    )
  })

  it('書き換えの前に返すと約束した code は、未実行と扱う', async () => {
    const res = await run(RESERVE_QUERY, {}, { eventId: 'evt_none' })
    expect(res.errors?.[0]?.path).toEqual(['reserveEvent'])
    expect(readTyped(res.status, res.raw)).toBe(
      '勉強会が見つからないと表示する',
    )
  })

  it('別名を付けたら、path の先頭の別名で自分の失敗を探す', async () => {
    const res = await run(`mutation {
      a: reserveEvent(input: { eventId: "evt_4" }) { __typename }
      b: reserveEvent(input: { eventId: "evt_none" }) { __typename }
    }`)
    expect(res.errors?.[0]?.path).toEqual(['b'])
    expect(readTyped(res.status, res.raw, 'a')).toBe('予約できたと表示する')
    expect(readTyped(res.status, res.raw, 'b')).toBe(
      '勉強会が見つからないと表示する',
    )
  })

  it.each([
    ['path が項目より下', 'NOT_FOUND', ['reserveEvent', 'reservation']],
    ['知らない code', 'SOMETHING_NEW', ['reserveEvent']],
  ])('%s なら、不明と扱う', (_label, code, path) => {
    const body = {
      data: { reserveEvent: null },
      errors: [{ message: 'x', path, extensions: { code } }],
    }
    expect(readTyped(200, body)).toBe(
      '結果が分からないと伝え、予約の一覧を確かめる',
    )
  })

  it('応答の項目が失敗しても、予約は残る', async () => {
    const store = createStore()
    const query = `mutation {
      reserveEvent(input: { eventId: "evt_2" }) {
        ... on ReserveSuccess {
          reservation { event { organizer { name } } }
        }
      }
    }`
    const options: Options = { reserveResult: 'ReserveResult!' }
    const res = await run(query, options, {}, store)
    expect(res.data).toBeNull()
    expect(store.findReservation('evt_2', 'usr_2')).toBeDefined()
  })
})

// 失敗の型は ReserveError を実装する、という約束を守れているか調べる
it('ReserveResult の成功以外の型は、ReserveError を実装する', () => {
  const schema = createDemoSchema(createStore())
  const union = schema.getType('ReserveResult')
  const error = schema.getType('ReserveError')
  if (!union || !isUnionType(union)) throw new Error('union がない')
  if (!error || !isInterfaceType(error)) throw new Error('interface がない')
  const others = union
    .getTypes()
    .filter((type) => getNamedType(type).name !== 'ReserveSuccess')
  for (const type of others) {
    expect(isObjectType(type) && schema.isSubType(error, type)).toBe(true)
  }
})
