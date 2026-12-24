import { createApp } from './app.js'
import { ERRORS_QUERY, readErrors, readTyped, RESERVE_QUERY } from './client.js'
import { listen } from './listen.js'
import type { Options } from './schema.js'
import { createStore, type Store } from './store.js'

async function run(
  options: Options,
  scenario: (url: string, store: Store) => Promise<void>,
) {
  const store = createStore()
  const server = await listen(createApp(options, store))
  try {
    await scenario(server.url, store)
  } finally {
    await server.close()
  }
}

async function post(
  url: string,
  query: string,
  variables: Record<string, unknown> = {},
) {
  const res = await fetch(`${url}/graphql`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/graphql-response+json',
    },
    body: JSON.stringify({ query, variables }),
  })
  const text = await res.text()
  return { status: res.status, text, json: JSON.parse(text) as unknown }
}

// 長い locations を省いて表示する
const show = (text: string) => text.replaceAll(/"locations":\[[^\]]*\],/g, '')

const ONE = '{ event(id: "evt_2") { title capacity organizer { name } } }'
const LIST = '{ events { title organizer { name } } }'

console.log('\n--- 1. evt_2 の主催者の名前だけが取れない（1件を読む）')
const variants: [string, Options][] = [
  ['organizer: Organizer!, name: String!', {}],
  ['organizer: Organizer!, name: String', { name: 'String' }],
  ['organizer: Organizer, name: String!', { organizer: 'Organizer' }],
]
for (const [label, options] of variants) {
  await run(options, async (url) => {
    const res = await post(url, ONE)
    console.log(`[${label}]\n${res.status} ${show(res.text)}`)
  })
}

console.log('\n--- 2. 一覧の3件のうち、2件目だけが失敗する')
const lists: [string, Options][] = [
  ['[Event!]!', {}],
  ['[Event]!', { listItem: 'Event' }],
  ['[Event!]!、name: String', { name: 'String' }],
]
for (const [label, options] of lists) {
  await run(options, async (url) => {
    const res = await post(url, LIST)
    console.log(`[${label}]\n${res.status} ${show(res.text)}`)
  })
}

console.log('\n--- 3. 満席を、errors で返す場合と型で返す場合')
const styles = [
  ['errors の code', { failures: 'errors' }, ERRORS_QUERY, readErrors],
  [
    'errors の code を CAPACITY_EXCEEDED に改名',
    { failures: 'errors', fullCode: 'CAPACITY_EXCEEDED' },
    ERRORS_QUERY,
    readErrors,
  ],
  ['型（union）', {}, RESERVE_QUERY, readTyped],
] as const
for (const [label, options, query, read] of styles) {
  await run(options, async (url) => {
    const res = await post(url, query, { eventId: 'evt_1' })
    console.log(`[${label}]\n${res.status} ${show(res.text)}`)
    console.log(`  クライアント: ${read(res.status, res.json)}`)
  })
}

console.log('\n--- 4. 型を足したスキーマに、古いクエリを送る')
await run({ newTypes: true }, async (url) => {
  for (const eventId of ['evt_limit', 'evt_wait', 'evt_closed']) {
    const res = await post(url, RESERVE_QUERY, { eventId })
    console.log(`${res.status} ${show(res.text)}`)
    console.log(`  クライアント: ${readTyped(res.status, res.json)}`)
  }
})

console.log('\n--- 5. 予約のあとで、応答の中の項目が失敗する')
const NESTED = `mutation {
  a: reserveEvent(input: { eventId: "evt_4" }) { ...R }
  b: reserveEvent(input: { eventId: "evt_2" }) { ...R }
}
fragment R on ReserveResult {
  __typename
  ... on ReserveSuccess {
    reservation { id event { organizer { name } } }
  }
}`
const mutations: [string, Options][] = [
  ['ReserveResult!、name: String!', { reserveResult: 'ReserveResult!' }],
  ['ReserveResult、name: String!', {}],
  ['ReserveResult、name: String', { name: 'String' }],
]
for (const [label, options] of mutations) {
  await run(options, async (url, store) => {
    const before = store.reservations.length
    const res = await post(url, NESTED)
    console.log(`[${label}]\n${res.status} ${show(res.text)}`)
    console.log(`  増えた予約: ${store.reservations.length - before}件`)
  })
}
