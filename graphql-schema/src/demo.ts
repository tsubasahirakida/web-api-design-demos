import { createApp, type Options } from './app.js'
import {
  createMeter,
  DETAIL_QUERY,
  graphql,
  LIST_QUERY,
  restDetail,
  restList,
  screenDetail,
  screenList,
  type Send,
} from './client.js'
import { listen } from './listen.js'
import { deprecatedUsage, type Usage } from './usage.js'
import { createBookingSchema } from './schema.js'
import { createStore } from './store.js'

async function run(options: Options, scenario: (url: string) => Promise<void>) {
  const server = await listen(createApp(options))
  try {
    await scenario(server.url)
  } finally {
    await server.close()
  }
}

console.log('\n--- 1. 同じ画面を、3つの作り方で読む')
const screens: [string, (send: Send) => Promise<unknown>][][] = [
  [
    ['GraphQL', (send) => graphql(send, LIST_QUERY)],
    ['REST（リソースごと）', restList],
    ['REST（画面専用）', screenList],
  ],
  [
    ['GraphQL', (send) => graphql(send, DETAIL_QUERY, { id: 'evt_1' })],
    ['REST（リソースごと）', (send) => restDetail(send, 'evt_1')],
    ['REST（画面専用）', (send) => screenDetail(send, 'evt_1')],
  ],
]
await run({}, async (url) => {
  console.log('画面 | 作り方 | 要求の数 | 送る量 | 受け取る量（バイト）')
  for (const [i, ways] of screens.entries()) {
    for (const [name, read] of ways) {
      const { send, traffic } = createMeter(url)
      await read(send)
      console.log(
        `${i === 0 ? '一覧' : '詳細'} | ${name} | ${traffic.requests} | ${traffic.sent} | ${traffic.received}`,
      )
    }
  }
  console.log('[GraphQL の一覧の応答]')
  const { send } = createMeter(url)
  console.log((await graphql(send, LIST_QUERY)).text)
})

console.log('\n--- 2. 項目ごとの使用を記録し、非推奨の項目を呼ぶ相手を見る')
const usage: Usage = new Map()
const WEB = `query { event(by: { id: "evt_2" }) { organizer { name } } }`
const MOBILE = `query { event(by: { id: "evt_2" }) { organizerName } }`
await run({ usage }, async (url) => {
  const { send } = createMeter(url)
  const web = { 'x-client-name': 'web/2.0' }
  const mobile = { 'x-client-name': 'mobile/1.4' }
  await graphql(send, WEB, {}, web)
  await graphql(send, WEB, {}, web)
  await graphql(send, MOBILE, {}, mobile)
})
const schema = createBookingSchema(createStore())
for (const line of deprecatedUsage(schema, usage)) console.log(line)

console.log('\n--- 3. 使われていた非推奨の項目を消す')
await run({ removeOrganizerName: true }, async (url) => {
  const { send } = createMeter(url)
  for (const [name, query] of [
    ['mobile/1.4', MOBILE],
    ['web/2.0', WEB],
  ] as const) {
    const res = await graphql(send, query)
    console.log(`${name}: ${res.status} ${res.text}`)
  }
})

console.log('\n--- 4. @oneOf の入力に、2つ指定する')
await run({}, async (url) => {
  const { send } = createMeter(url)
  const res = await graphql(
    send,
    'query { event(by: { id: "evt_2", slug: "types" }) { title } }',
  )
  console.log(`${res.status} ${res.text}`)
})
