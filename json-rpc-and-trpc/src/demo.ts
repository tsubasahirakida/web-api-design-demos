import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { TRPCClientError } from '@trpc/client'
import type { AnyTRPCRouter } from '@trpc/server'
import { createApp, type Exchange } from './app.js'
import {
  createBatchClient,
  createClient,
  isUnknown,
  seatMessage,
} from './client.js'
import { listen } from './listen.js'
import { createRouterV2 } from './router-v2.js'
import { createRouter } from './router.js'
import { createStore, type Store } from './store.js'

async function withServer(
  store: Store,
  router: AnyTRPCRouter,
  run: (url: string) => Promise<void>,
) {
  const log: Exchange[] = []
  const server = await listen(createApp(store, router, log))
  try {
    await run(server.url)
  } finally {
    await server.close()
  }
  return log
}

function show(log: Exchange[]) {
  for (const e of log) {
    console.log(`> ${e.method} ${e.path}`)
    if (e.requestBody) console.log(`  ${e.requestBody}`)
    console.log(`< ${e.status} ${e.responseBody}`)
  }
}

const request = { eventId: 'evt_2', userId: 'usr_1', requestId: 'req_1' }

console.log('--- 1. tRPC の通信')
{
  const store = createStore()
  const log = await withServer(store, createRouter(store), async (url) => {
    const client = createClient(url)
    await client.event.get.query({ id: 'evt_2' })
    await client.reservation.create.mutate(request)
    await client.event.get.query({ id: 'evt_999' }).catch(() => undefined)
  })
  show(log)
}

console.log('\n--- 2. 同じ読み取りを REST で呼ぶ')
{
  const store = createStore()
  const log = await withServer(store, createRouter(store), async (url) => {
    await (await fetch(`${url}/events/evt_2`)).text()
    await (await fetch(`${url}/events/evt_999`)).text()
  })
  show(log)
}

console.log('\n--- 3. まとめて送る（httpBatchLink）')
{
  const store = createStore()
  const log = await withServer(store, createRouter(store), async (url) => {
    const client = createBatchClient(url)
    await Promise.allSettled([
      client.event.get.query({ id: 'evt_2' }),
      client.event.get.query({ id: 'evt_999' }),
    ])
  })
  for (const e of log) console.log(`${e.method} ${e.path}\n< ${e.status}`)
}

console.log('\n--- 4. サーバの型を変えて、型チェックする')
{
  const root = fileURLToPath(new URL('..', import.meta.url))
  const tsc = fileURLToPath(
    new URL('../node_modules/.bin/tsc', import.meta.url),
  )
  const result = spawnSync(tsc, ['-p', 'type-check', '--pretty', 'false'], {
    cwd: root,
    encoding: 'utf8',
  })
  console.log(`tsc の終了コード: ${result.status}`)
  console.log(result.stdout.trim())
}

console.log('\n--- 5. 古いクライアントを、変更後のサーバに当てる')
{
  const store = createStore()
  await withServer(store, createRouterV2(store), async (url) => {
    const client = createClient(url)
    const event = await client.event.get.query({ id: 'evt_1' })
    console.log(`受け取った値: ${JSON.stringify(event)}`)
    console.log(`残り: ${event.capacity - event.reservedCount}`)
    console.log(`画面の表示: ${seatMessage(event)}`)
    try {
      await client.reservation.create.mutate(request)
    } catch (error) {
      if (!(error instanceof TRPCClientError)) throw error
      const data = error.data as { code: string; httpStatus: number }
      console.log(`予約: ${data.httpStatus} ${data.code}`)
    }
  })
}

console.log('\n--- 6. 予約を書いたあとに、時間切れになる')
{
  const store = createStore()
  const count = () => store.findEvent('evt_2')!.reservedCount
  const router = createRouter(store, { afterWriteMs: 300 })
  await withServer(store, router, async (url) => {
    const client = createClient(url)
    try {
      await client.reservation.create.mutate(request, {
        signal: AbortSignal.timeout(100),
      })
    } catch (error) {
      console.log(`クライアント: ${isUnknown(error) ? '結果は不明' : '失敗'}`)
      console.log(`サーバの予約数: 12 -> ${count()}`)
    }
    const retry = await client.reservation.create.mutate(request)
    console.log(
      `同じ requestId で送り直す: ${retry.reservationId}、予約数 ${count()}`,
    )
  })
}

// 同じ要求を、HTTP と標準入出力の両方で送る
const messages = [
  '{"jsonrpc":"2.0","method":"events.get","params":{"eventId":"evt_2"},"id":1}',
  // id がないので通知。応答はない
  '{"jsonrpc":"2.0","method":"events.get","params":{"eventId":"evt_2"}}',
  '[{"jsonrpc":"2.0","method":"events.get","params":{"eventId":"evt_999"},"id":2},{"jsonrpc":"2.0","method":"events.list","id":3}]',
]

console.log('\n--- 7. JSON-RPC を HTTP で送る')
{
  const store = createStore()
  await withServer(store, createRouter(store), async (url) => {
    for (const body of messages) {
      const res = await fetch(`${url}/rpc`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      })
      console.log(`> ${body}`)
      console.log(`< ${res.status} ${await res.text()}`.trimEnd())
    }
  })
}

console.log('\n--- 8. 同じ要求を、標準入出力で送る')
{
  const stdio = fileURLToPath(new URL('./stdio.ts', import.meta.url))
  const result = spawnSync(process.execPath, ['--import', 'tsx', stdio], {
    input: messages.map((m) => `${m}\n`).join(''),
    encoding: 'utf8',
    timeout: 10_000,
  })
  if (result.status !== 0) throw new Error(result.stderr)
  console.log('標準出力:')
  console.log(result.stdout.trim())
}
