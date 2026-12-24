import { createApp, type Options } from './app.js'
import { persisted, post, summary } from './client.js'
import { createDb } from './db.js'
import { listen } from './listen.js'
import {
  ALIASES,
  DOUBLING,
  FRAGMENT,
  hashOf,
  LIST,
  NESTED,
  trustedDocuments,
} from './queries.js'

async function run(options: Options, scenario: (url: string) => Promise<void>) {
  const server = await listen(createApp(options))
  try {
    await scenario(server.url)
  } finally {
    await server.close()
  }
}

console.log('\n--- 1. 勉強会10件と主催者の名前を読むときの SQL')
for (const dataLoader of [false, true]) {
  const db = createDb()
  await run({ db, dataLoader }, async (url) => {
    const res = await post(url, { query: LIST })
    console.log(
      `DataLoader ${dataLoader ? 'あり' : 'なし'}: ${summary(res)}、SQL ${db.log.length}回`,
    )
    if (dataLoader) {
      for (const sql of db.log) console.log(`  ${sql.replace(/\s+/g, ' ')}`)
    }
  })
}

console.log('\n--- 2. 実行の前にコストを見積もる（上限 1000）')
await run({}, async (url) => {
  const cases = [
    ['一覧の画面', { query: LIST }],
    ['入れ子（100件×100件）', { query: NESTED, variables: { n: 100 } }],
    ['変数で100000件', { query: NESTED, variables: { n: 100000 } }],
    ['別名で50回', { query: ALIASES }],
    ['edges をフラグメントに入れる', { query: FRAGMENT }],
    ['倍々のフラグメント20段', { query: DOUBLING }],
    ['first: 0', { query: NESTED, variables: { n: 0 } }],
    [
      '別名で300個（大きすぎる文書）',
      {
        query: `{ ${Array.from({ length: 300 }, (_, i) => `a${i}: viewer { __typename }`).join(' ')} }`,
      },
    ],
    ['introspection', { query: '{ __schema { types { name } } }' }],
  ] as const
  for (const [label, body] of cases) {
    const res = await post(url, body)
    console.log(`${label}: ${summary(res)}`)
  }
})

console.log('\n--- 3. 量で数えるレート制限（容量2000、毎秒100補充）')
await run({ now: () => 0 }, async (url) => {
  const query = `{ upcomingEvents(first: 100) { edges { node { title organizer { name } } } } }`
  for (let n = 1; n <= 6; n += 1) {
    console.log(`${n}回目: ${summary(await post(url, { query }))}`)
  }
})

console.log('\n--- 4. 登録したクエリだけを受ける')
await run({ trusted: trustedDocuments }, async (url) => {
  console.log(
    `クエリの文章を送る: ${summary(await post(url, { query: LIST }))}`,
  )
  console.log(
    `知らないハッシュ: ${summary(await post(url, persisted(hashOf('{ viewer { __typename } }'))))}`,
  )
  console.log(
    `登録した一覧: ${summary(await post(url, persisted(hashOf(LIST))))}`,
  )
  const heavy = persisted(hashOf(NESTED), { n: 100000 })
  console.log(`登録したクエリに n=100000: ${summary(await post(url, heavy))}`)
})

console.log('\n--- 5. usr_2 が、usr_1 の予約 rsv_1 を別の経路から読む')
await run({}, async (url) => {
  const paths = [
    ['reservation(id)', '{ reservation(id: "rsv_1") { id } }'],
    ['node(id)', '{ node(id: "rsv_1") { id } }'],
    [
      '勉強会の予約の一覧',
      '{ node(id: "evt_1") { ... on Event { reservations(first: 10) { edges { node { id } } } } } }',
    ],
    [
      '自分の予約の一覧',
      '{ viewer { reservations(first: 10) { edges { node { id } } } } }',
    ],
    [
      '取り消し',
      'mutation { cancelReservation(input: { reservationId: "rsv_1" }) { __typename } }',
    ],
  ] as const
  for (const [label, query] of paths) {
    const res = await post(url, { query }, 'usr_2')
    console.log(
      `${label}: ${res.status} ${res.text.replace(/"locations":\[[^\]]*\],/g, '')}`,
    )
  }
})
