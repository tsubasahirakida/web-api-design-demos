import { Code, ConnectError } from '@connectrpc/connect'
import {
  bookingRoutes,
  createConnectServer,
  createGrpcServer,
  type Options,
} from './app.js'
import { breaking, categories } from './breaking.js'
import { listen } from './listen.js'
import { connect, readEvent, seatMessage } from './old-client.js'
import { createStore } from './store.js'
import {
  removedRoutes,
  renamedRoutes,
  renumberedRoutes,
  reusedRoutes,
} from './variants.js'

console.log('--- 1. 変更案のサーバを、古い定義のクライアントで読む（gRPC）')
const servers = [
  ['変更前', bookingRoutes(createStore())],
  ['改名（番号は同じ）', renamedRoutes],
  ['番号の変更（4 -> 5）', renumberedRoutes],
  ['番号の使い回し（4 を別の項目に）', reusedRoutes],
  ['削除して reserved', removedRoutes],
] as const

for (const [name, routes] of servers) {
  const server = await listen(createGrpcServer(routes))
  try {
    const { capacity, reservedCount } = await readEvent(server.url)
    console.log(
      `${name} | capacity=${capacity} reservedCount=${reservedCount}` +
        ` | 残り${capacity - reservedCount}` +
        ` | ${seatMessage({ capacity, reservedCount })}`,
    )
  } finally {
    await server.close()
  }
}

console.log('\n--- 2. 改名したサーバを、JSON で読む（Connect）')
{
  const server = await listen(createConnectServer(renamedRoutes))
  try {
    const res = await fetch(
      `${server.url}/booking.v1.BookingService/GetEvent`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ eventId: 'evt_1' }),
      },
    )
    const text = await res.text()
    console.log(`${res.status} ${text}`)
    // 古いクライアントは capacity と reservedCount を読む
    const { event } = JSON.parse(text) as {
      event: { capacity: number; reservedCount: number }
    }
    console.log(
      `残り${event.capacity - event.reservedCount} | ${seatMessage(event)}`,
    )
  } finally {
    await server.close()
  }
}

console.log('\n--- 3. buf breaking（公開中の定義 released/ と比べる）')
for (const variant of ['renamed', 'renumbered', 'reused', 'removed']) {
  const results = categories.map((category) => {
    const { exitCode } = breaking(variant, category)
    return `${category}: ${exitCode === 0 ? '通る' : '止める'}`
  })
  console.log(`${variant.padEnd(10)} ${results.join(' / ')}`)
}
{
  const { exitCode, output } = breaking('reused', 'FILE')
  console.log(`[reused, FILE の出力] 終了コード: ${exitCode}`)
  console.log(output)
}

console.log('\n--- 4. 期限（クライアントは 100ms、サーバは 300ms かかる）')
const cases = [
  ['書く前に待つ。期限を確かめない', { beforeWriteMs: 300 }],
  [
    '書く前に待つ。書く直前に確かめる',
    { beforeWriteMs: 300, checkSignal: true },
  ],
  ['書いたあとに待つ', { afterWriteMs: 300, checkSignal: true }],
] as const satisfies readonly (readonly [string, Options])[]

for (const [name, options] of cases) {
  const store = createStore()
  const count = () => store.findEvent('evt_2')!.reservedCount
  const finished = Promise.withResolvers<void>()
  const server = await listen(
    createGrpcServer(
      bookingRoutes(store, { ...options, onFinish: finished.resolve }),
    ),
  )
  const { client, close } = connect(server.url)
  const request = { eventId: 'evt_2', userId: 'usr_1', requestId: 'req_1' }
  console.log(`[${name}]`)
  try {
    const before = count()
    await client.createReservation(request, { timeoutMs: 100 })
    console.log(`  クライアント: 成功（${before}）`)
  } catch (error) {
    const { code } = ConnectError.from(error)
    console.log(`  クライアント: ${Code[code]}`)
    // サーバの処理が終わるまで待ってから、数を見る
    await finished.promise
    console.log(`  サーバの予約数: 12 -> ${count()}`)
    // 同じ request_id で送り直す
    const retry = await client.createReservation(request)
    console.log(
      `  同じ request_id で送り直す: ${retry.reservationId}、予約数 ${count()}`,
    )
  } finally {
    close()
    await server.close()
  }
}

console.log('\n--- 5. 同じ処理を、Connect のプロトコルと JSON で呼ぶ')
{
  const server = await listen(createConnectServer(bookingRoutes(createStore())))
  try {
    for (const eventId of ['evt_2', 'evt_999']) {
      const res = await fetch(
        `${server.url}/booking.v1.BookingService/GetEvent`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ eventId }),
        },
      )
      console.log(`POST GetEvent {"eventId":"${eventId}"}`)
      console.log(`  ${res.status} ${await res.text()}`)
    }
  } finally {
    await server.close()
  }
}
