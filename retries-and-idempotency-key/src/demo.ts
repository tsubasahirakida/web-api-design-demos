import { createApp, type Options } from './app.js'
import { reserveWithRetry, type RetryOptions } from './client.js'
import { listen } from './listen.js'

// 例の値。実際には、予約の意図ごとに新しい UUID を作る
const KEY = '8e03978e-40d5-43e8-bc93-6894a57f9324'
const OTHER_KEYS = [
  '1b4e28ba-2fa1-41d2-883f-0016d3cca427',
  '6fa459ea-ee8a-4ca4-894e-db77e160355e',
]

async function run(options: Options, scenario: (url: string) => Promise<void>) {
  const server = await listen(createApp(options))
  try {
    await scenario(server.url)
  } finally {
    await server.close()
  }
}

// 最初の応答が失われる状況で、予約して、送り直す
async function lostResponse(
  label: string,
  options: Options,
  keyFor: RetryOptions['keyFor'],
) {
  console.log(`\n--- ${label}`)
  await run({ ...options, loseResponses: 1 }, async (url) => {
    await reserveWithRetry({
      url,
      eventId: 'evt_2',
      userId: 'usr_1',
      keyFor,
      random: () => 0.5, // デモは毎回同じ結果にする
      sleep: async () => {}, // 実際には待たない
      log: console.log,
    })
    const res = await fetch(`${url}/events/evt_2/reservations`)
    const { items } = (await res.json()) as { items: unknown[] }
    console.log(`予約の数: ${items.length}`)
  })
}

await lostResponse(
  '1. キーなし、一意制約なしで送り直す',
  { requireKey: false, unique: false },
  () => undefined,
)

await lostResponse(
  '2. 同じキーで送り直す（一意制約なし）',
  { unique: false },
  () => KEY,
)

let used = 0
await lostResponse(
  '3. 送り直すたびに、新しいキーを作る（誤り）',
  { unique: false },
  () => OTHER_KEYS[used++],
)

await lostResponse(
  '4. キーなし、一意制約だけで送り直す',
  { requireKey: false },
  () => undefined,
)

const post = async (url: string, body: unknown, key?: string) => {
  const res = await fetch(`${url}/events/evt_2/reservations`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(key ? { 'idempotency-key': `"${key}"` } : {}),
    },
    body: JSON.stringify(body),
  })
  console.log(`  ${res.status} ${await res.text()}`)
}

console.log('\n--- 5. 応答なしのあとに 401')
for (const keepKey of [false, true]) {
  console.log(keepKey ? '[同じキーで送り直す]' : '[401 でキーを捨てる（誤り）]')
  const server = await listen(
    createApp({ unique: false, loseResponses: 1, unauthorizedAt: 2 }),
  )
  try {
    const send = (key: string, resultUnknown: boolean) =>
      reserveWithRetry({
        url: server.url,
        eventId: 'evt_2',
        userId: 'usr_1',
        keyFor: () => key,
        resultUnknown,
        random: () => 0.5,
        sleep: async () => {},
        log: console.log,
      })
    const first = await send(KEY, false)
    console.log(`結果: ${first.state}`)
    console.log('（ログインし直す）')
    if (keepKey) await send(KEY, first.state === 'unknown')
    else await send(OTHER_KEYS[0], false)
    const res = await fetch(`${server.url}/events/evt_2/reservations`)
    const { items } = (await res.json()) as { items: unknown[] }
    console.log(`予約の数: ${items.length}`)
  } finally {
    await server.close()
  }
}

console.log('\n--- 6. 断る場合')
const entered = Promise.withResolvers<void>()
const release = Promise.withResolvers<void>()
await run(
  {
    beforeReserve: () => {
      entered.resolve()
      return release.promise
    },
  },
  async (url) => {
    console.log('キーがない')
    await post(url, { userId: 'usr_1' })

    const first = post(url, { userId: 'usr_1' }, KEY)
    await entered.promise // 1件目が処理中になるまで待つ
    console.log('同じキーを、1件目の処理中に送る')
    await post(url, { userId: 'usr_1' }, KEY)
    console.log('1件目の応答')
    release.resolve()
    await first

    console.log('同じキーで、本文を変える')
    await post(url, { userId: 'usr_1', note: '2名分' }, KEY)
  },
)
