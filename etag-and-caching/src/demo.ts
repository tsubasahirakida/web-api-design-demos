import { createApp, type Options } from './app.js'
import { getSettings, patchSettings } from './client.js'
import { listen } from './listen.js'
import { createSharedCache } from './shared-cache.js'

async function run(options: Options, scenario: (url: string) => Promise<void>) {
  const server = await listen(createApp(options))
  try {
    await scenario(server.url)
  } finally {
    await server.close()
  }
}

console.log('\n--- 1. 変わっていなければ 304')
await run({}, async (url) => {
  const read = async (ifNoneMatch?: string) => {
    const res = await fetch(`${url}/events/evt_1`, {
      headers: ifNoneMatch ? { 'if-none-match': ifNoneMatch } : {},
    })
    const bytes = (await res.arrayBuffer()).byteLength
    const sent = ifNoneMatch ? '前回の ETag を付ける' : '条件なし'
    console.log(
      `GET /events/evt_1（${sent}） -> ${res.status} ETag: ${res.headers.get('etag')} 本文 ${bytes} バイト`,
    )
    return res.headers.get('etag') ?? ''
  }
  const tag = await read()
  await read(tag)
  const { etag } = await getSettings(url)
  await fetch(`${url}/reservations/rsv_1/cancel`, { method: 'POST' })
  console.log('（予約が1件取り消される）')
  await read(tag)
  console.log(
    `設定の ETag: 取り消しの前 ${etag}、後 ${(await getSettings(url)).etag}`,
  )
})

// 2人が同じ内容を読み、A、B の順に保存する
async function twoEditors(url: string, useIfMatch: boolean) {
  const a = await getSettings(url)
  const b = await getSettings(url)
  console.log(`A と B が読んだ説明: ${a.description}`)
  const save = async (
    who: string,
    description: string,
    ifMatch: string | undefined,
  ) => {
    const res = await patchSettings(url, { description }, ifMatch)
    const note = res.ok ? '' : ` ${await res.text()}`
    console.log(`${who} が保存: ${description} -> ${res.status}${note}`)
  }
  await save('A', '持ち物：ノートPC、名刺', useIfMatch ? a.etag : undefined)
  await save('B', '持ち物：ノートパソコン', useIfMatch ? b.etag : undefined)
  console.log(`残った説明: ${(await getSettings(url)).description}`)
}

console.log('\n--- 2. If-Match を使わない')
await run({ requireIfMatch: false }, (url) => twoEditors(url, false))

console.log('\n--- 3. If-Match を使う')
await run({}, async (url) => {
  await twoEditors(url, true)

  console.log('B が If-Match を付けずに送り直す')
  const blind = await patchSettings(url, {
    description: '持ち物：ノートパソコン',
  })
  console.log(`  ${blind.status} ${await blind.text()}`)

  console.log('B が取り直して、A の追記を残した内容にする')
  const latest = await getSettings(url)
  const merged = await patchSettings(
    url,
    { description: '持ち物：ノートパソコン、名刺' },
    latest.etag,
  )
  console.log(`  ${merged.status} ${await merged.text()}`)
})

console.log('\n--- 4. 途中で ETag が書き換えられた場合')
await run({}, async (url) => {
  const { etag } = await getSettings(url)
  // W/ が付く形と、末尾に圧縮の方式が足される形
  for (const changed of [`W/${etag}`, `${etag.slice(0, -1)}-gzip"`]) {
    const res = await patchSettings(url, { description: '変更' }, changed)
    console.log(`If-Match: ${changed} -> ${res.status}`)
  }
})

console.log('\n--- 5. 共有キャッシュと Vary')
for (const vary of [false, true]) {
  console.log(vary ? '[Vary: Accept-Language あり]' : '[Vary なし]')
  await run({ vary }, async (url) => {
    const cachedGet = createSharedCache()
    for (const language of ['ja', 'en']) {
      const res = await cachedGet(`${url}/events/evt_1/guide`, {
        'accept-language': language,
      })
      console.log(`  ${language} の利用者 -> ${res.from}: ${res.body}`)
    }
  })
}

console.log('\n--- 6. 共有キャッシュと利用者ごとの応答')
for (const privateResponse of [false, true]) {
  console.log(privateResponse ? '[private, max-age=60]' : '[max-age=60]')
  await run({ privateResponse }, async (url) => {
    const cachedGet = createSharedCache()
    for (const user of ['usr_1', 'usr_2']) {
      const res = await cachedGet(`${url}/users/usr_1/reservations`, {
        cookie: `session=${user}`,
      })
      console.log(`  ${user} が読む -> ${res.from}: ${res.body}`)
    }
  })
}
