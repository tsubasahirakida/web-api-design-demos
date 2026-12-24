import { createApp, type Options } from './app.js'
import { fetchUntil, type Strategy } from './client.js'
import { createClock } from './clock.js'
import { fixedWindow, tokenBucket } from './limiter.js'
import { listen } from './listen.js'

async function run(options: Options, scenario: (url: string) => Promise<void>) {
  const server = await listen(createApp(options))
  try {
    await scenario(server.url)
  } finally {
    await server.close()
  }
}

const auth = (name: string) => ({ authorization: `Bearer example_key_${name}` })

console.log('\n--- 1. 1分に10回。59秒目に10回、2秒後にもう10回')
for (const kind of ['固定の時間枠', 'トークンバケット']) {
  const clock = createClock(59_000)
  const limiter =
    kind === '固定の時間枠'
      ? fixedWindow(10, 60, clock.now)
      : tokenBucket(10, 10 / 60, clock.now)
  await run({ limiter }, async (url) => {
    const burst = async () => {
      let ok = 0
      for (let i = 0; i < 10; i++) {
        const res = await fetch(`${url}/events/evt_1`, { headers: auth('a') })
        await res.body?.cancel()
        if (res.ok) ok += 1
      }
      return ok
    }
    const first = await burst()
    clock.advance(2000)
    const second = await burst()
    console.log(
      `${kind}: 59秒目に ${first} 回、61秒目に ${second} 回、合わせて ${first + second} 回通った`,
    )
  })
}

console.log('\n--- 1b. 0秒から60秒まで、毎秒、断られるまで送る')
for (const [capacity, refill] of [
  [10, 10],
  [5, 5],
] as const) {
  const clock = createClock()
  const limiter = tokenBucket(capacity, refill / 60, clock.now)
  await run({ limiter }, async (url) => {
    let ok = 0
    for (let second = 0; second <= 60; second++) {
      for (;;) {
        const res = await fetch(`${url}/events/evt_1`, { headers: auth('a') })
        await res.body?.cancel()
        if (!res.ok) break
        ok += 1
      }
      clock.advance(1000)
    }
    console.log(`容量${capacity}、1分に${refill}個補充: ${ok} 回通った`)
  })
}

console.log('\n--- 2. 429 の中身')
{
  const clock = createClock()
  await run({ limiter: tokenBucket(5, 1 / 10, clock.now) }, async (url) => {
    const get = () => fetch(`${url}/events/evt_1`, { headers: auth('a') })
    for (let i = 0; i < 5; i++) await (await get()).body?.cancel()
    const res = await get()
    console.log(`${res.status}`)
    for (const name of ['retry-after', 'ratelimit-policy', 'ratelimit']) {
      console.log(`  ${name}: ${res.headers.get(name)}`)
    }
    console.log(`  ${await res.text()}`)
  })
}

console.log('\n--- 3. 容量5、10秒に1回補充。10回成功するまで呼ぶ')
for (const strategy of ['impatient', 'respectful'] satisfies Strategy[]) {
  const clock = createClock()
  await run({ limiter: tokenBucket(5, 1 / 10, clock.now) }, async (url) => {
    const { requests, succeeded } = await fetchUntil(
      () => fetch(`${url}/events/evt_1`, { headers: auth('a') }),
      10,
      strategy,
      {
        sleep: clock.advance,
        now: clock.now,
        random: () => 0.5, // 本番は Math.random。出力を固定するための値
      },
    )
    const label =
      strategy === 'impatient' ? '1秒後に送り直す' : 'Retry-After を待つ'
    console.log(
      `${label}: 要求 ${requests} 回、成功 ${succeeded} 回、経過 ${clock.now() / 1000} 秒`,
    )
  })
}

console.log('\n--- 4. 同じ回線の2社。client_a が使い切ったあとの client_b')
for (const keyBy of ['ip', 'client'] as const) {
  const clock = createClock()
  await run(
    { keyBy, limiter: tokenBucket(5, 1 / 10, clock.now) },
    async (url) => {
      const call = (name: string) =>
        fetch(`${url}/events/evt_1`, {
          headers: { ...auth(name), 'x-real-ip': '203.0.113.7' },
        })
      for (let i = 0; i < 5; i++) await (await call('a')).body?.cancel()
      const res = await call('b')
      await res.body?.cancel()
      const label = keyBy === 'ip' ? 'IP ごと' : '認証した相手ごと'
      console.log(`${label}: client_b -> ${res.status}`)
    },
  )
}

console.log('\n--- 5. 書き出し（5回分）と、本文の上限')
{
  const clock = createClock()
  await run({ limiter: tokenBucket(10, 1 / 6, clock.now) }, async (url) => {
    for (let i = 0; i < 3; i++) {
      const res = await fetch(`${url}/events/evt_1/exports`, {
        method: 'POST',
        headers: auth('a'),
      })
      await res.body?.cancel()
      const wait = res.headers.get('retry-after')
      console.log(
        `POST /events/evt_1/exports -> ${res.status}${wait ? ` Retry-After: ${wait}` : ''}`,
      )
    }
    const res = await fetch(`${url}/events`, {
      method: 'POST',
      headers: { ...auth('b'), 'content-type': 'application/json' },
      body: JSON.stringify({ description: 'x'.repeat(2000) }),
    })
    console.log(`POST /events（2000文字の本文） -> ${res.status}`)
    console.log(`  ${await res.text()}`)
  })
}

console.log('\n--- 6. 断らずに記録する')
{
  const clock = createClock()
  const lines: string[] = []
  await run(
    {
      limiter: tokenBucket(5, 1 / 10, clock.now),
      enforce: false,
      log: (line) => lines.push(line),
    },
    async (url) => {
      let ok = 0
      for (let i = 0; i < 7; i++) {
        const res = await fetch(`${url}/events/evt_1`, { headers: auth('a') })
        await res.body?.cancel()
        if (res.ok) ok += 1
      }
      console.log(`7回送って ${ok} 回成功`)
      for (const line of lines) console.log(line)
    },
  )
}
