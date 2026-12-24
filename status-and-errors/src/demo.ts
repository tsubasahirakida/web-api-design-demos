import type { Hono } from 'hono'
import { createApp, createBrokenProxy, type Options } from './app.js'
import { actionByMessage, actionByType, reserve } from './client.js'
import { listen } from './listen.js'

async function run(app: Hono, scenario: (url: string) => Promise<void>) {
  const server = await listen(app)
  try {
    await scenario(server.url)
  } finally {
    await server.close()
  }
}

// 応答をそのまま出す
async function show(res: Response) {
  console.log(`${res.status} ${res.headers.get('content-type')}`)
  console.log(`  ${await res.text()}`)
}

async function branch(
  options: Options,
  action: (res: Response) => Promise<string>,
) {
  console.log(`[形: ${options.format}、文章: ${options.wording}]`)
  await run(createApp(options), async (url) => {
    for (const eventId of ['evt_1', 'evt_2']) {
      const res = await reserve(url, eventId)
      await show(res.clone())
      console.log(`  クライアント: ${await action(res)}`)
    }
  })
}

console.log('\n--- 1. 文章で分岐するクライアント')
await branch({ format: 'adhoc', wording: 'v1' }, actionByMessage)
await branch({ format: 'adhoc', wording: 'v2' }, actionByMessage)

console.log('\n--- 2. type で分岐するクライアント')
await branch({ format: 'problem', wording: 'v1' }, actionByType)
await branch({ format: 'problem', wording: 'v2' }, actionByType)

console.log('\n--- 3. 失敗を 200 で返す')
await branch({ format: 'ok200', wording: 'v1' }, actionByType)

console.log('\n--- 4. 入力の誤りと、壊れた JSON')
await run(createApp(), async (url) => {
  for (const body of [
    '{"title":"","capacity":0,"startsAt":"4月1日"}',
    '{"title":',
  ]) {
    console.log(`POST /events ${body}`)
    await show(
      await fetch(`${url}/events`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      }),
    )
  }
})

console.log('\n--- 5. サーバの内部の失敗')
await run(createApp(), async (url) => {
  await show(await fetch(`${url}/events/evt_broken`))
})

console.log('\n--- 6. プロキシが HTML の 502 を返す')
await run(createBrokenProxy(), async (url) => {
  const res = await reserve(url, 'evt_1')
  console.log(`${res.status} ${res.headers.get('content-type')}`)
  try {
    await res.clone().json()
  } catch (error) {
    console.log(`  res.json(): ${String(error)}`)
  }
  console.log(`  クライアント: ${await actionByType(res)}`)
})
