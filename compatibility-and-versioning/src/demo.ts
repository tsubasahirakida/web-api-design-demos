import { createApp, type Options } from './app.js'
import { cases, check, correct } from './check.js'
import { listen } from './listen.js'

async function run(options: Options, scenario: (url: string) => Promise<void>) {
  const server = await listen(createApp(options))
  try {
    await scenario(server.url)
  } finally {
    await server.close()
  }
}

console.log('\n--- 1. 変更ごとに、古いクライアントを動かす')
console.log(
  `変更前の画面: ${correct.detail} / 次: ${correct.next} / ${correct.count}件 / ${correct.attendees} / ${correct.reserve}`,
)
for (const item of cases) {
  console.log(`${item.label} | ${await check(item)}`)
}

// 応答を1行で表示する
async function show(url: string, method: string, path: string, body?: object) {
  const res = await fetch(`${url}${path}`, {
    method,
    headers: {
      'user-agent': 'example-app/1.0',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  console.log(`${method} ${path} -> ${res.status} ${await res.text()}`)
  return res
}

const before = () => new Date('2027-02-01T00:00:00Z')
const usage = new Map<string, number>()

console.log('\n--- 2. /v1 は、同じ処理の前後で形を変える')
await run({ now: before, usage }, async (url) => {
  await show(url, 'GET', '/v2/events/evt_1')
  await show(url, 'GET', '/v1/events/evt_1')
  await show(url, 'POST', '/v1/events/evt_1/reservations')
  await show(url, 'GET', '/v2/events/evt_1')
  await show(url, 'GET', '/v1/events/evt_2')
})

console.log('\n--- 3. v1 の応答のヘッダーと、呼んでいる相手の記録')
await run({ now: before, usage }, async (url) => {
  const res = await fetch(`${url}/v1/events/evt_1`, {
    headers: { 'user-agent': 'partner-batch/0.9' },
  })
  await res.body?.cancel()
  for (const name of ['deprecation', 'sunset', 'link']) {
    console.log(`${name}: ${res.headers.get(name)}`)
  }
  for (const [client, count] of usage) console.log(`${client}: ${count}回`)
})

console.log('\n--- 4. 短時間だけ止める、終了する')
for (const time of ['2027-06-01T02:30:00Z', '2027-07-01T00:00:00Z']) {
  console.log(`[${time}]`)
  await run({ now: () => new Date(time) }, async (url) => {
    const res = await show(url, 'GET', '/v1/events/evt_1')
    const wait = res.headers.get('retry-after')
    if (wait) console.log(`  retry-after: ${wait}`)
    await show(url, 'GET', '/v2/events/evt_1')
  })
}
