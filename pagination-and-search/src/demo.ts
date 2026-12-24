import { createApp, type Options } from './app.js'
import { getPage, ids, readAll } from './client.js'
import { listen } from './listen.js'
import { createStore, event, sameTimes, type Store } from './store.js'

async function run(options: Options, scenario: (url: string) => Promise<void>) {
  const server = await listen(createApp(options))
  try {
    await scenario(server.url)
  } finally {
    await server.close()
  }
}

// 1ページ目を読み、一覧を変えてから、2ページ目を読む
async function twoPages(
  paging: 'offset' | 'cursor',
  change: (store: Store) => void,
) {
  const store = createStore()
  await run({ store, paging }, async (url) => {
    const first = await getPage(`${url}/events?limit=3`)
    console.log(`[${paging}] 1ページ目: ${ids(first.items)}`)
    change(store)
    const query =
      paging === 'offset' ? 'page=2' : `cursor=${first.nextCursor ?? ''}`
    const second = await getPage(`${url}/events?limit=3&${query}`)
    console.log(`[${paging}] 2ページ目: ${ids(second.items)}`)
  })
}

console.log('\n--- 1. 1ページ目のあとで、先頭に evt_0 を足す')
const add = (store: Store) =>
  store.add(event('evt_0', '2027-03-31T19:00:00+09:00'))
await twoPages('offset', add)
await twoPages('cursor', add)

console.log('\n--- 2. 1ページ目のあとで、evt_2 が一覧から外れる')
const remove = (store: Store) => store.remove('evt_2')
await twoPages('offset', remove)
await twoPages('cursor', remove)

console.log('\n--- 3. evt_2、evt_3、evt_4 が同じ時刻に始まる')
for (const paging of ['startsAt-only', 'cursor'] as const) {
  await run({ store: createStore(sameTimes()), paging }, async (url) => {
    const pages = await readAll(url, 3)
    console.log(`[${paging}] ${pages.join(' | ')}`)
  })
}

console.log('\n--- 4. 次のページの示し方と、誤ったクエリ')
await run({}, async (url) => {
  const first = await getPage(`${url}/events?limit=3`)
  // カーソルは長く、実行のたびに変わるので、先を省いて表示する
  console.log(`Link: ${first.link?.replace(/cursor=[^>]+/, 'cursor=...')}`)

  const cases = [
    [
      '条件を変えてカーソルを使う',
      `limit=3&minCapacity=30&cursor=${first.nextCursor ?? ''}`,
    ],
    ['項目名の打ち間違い', 'titleContain=API'],
  ]
  for (const [label, query] of cases) {
    const res = await fetch(`${url}/events?${query}`)
    console.log(`${label}: ${res.status}`)
    console.log(`  ${await res.text()}`)
  }
})

console.log('\n--- 5. ページ番号の一覧')
await run({ paging: 'offset' }, async (url) => {
  for (const query of ['page=2&limit=2', 'page=3&limit=2&includeTotal=true']) {
    const res = await fetch(`${url}/events?${query}`)
    const body = (await res.json()) as { items: { id: string }[] }
    console.log(`GET /events?${query}`)
    console.log(
      `  ${JSON.stringify({ ...body, items: body.items.map((e) => e.id) })}`,
    )
  }
})
