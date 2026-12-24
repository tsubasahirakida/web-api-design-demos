// client.ts と同じコードを、変更後のサーバの型でビルドする
// このファイルは型エラーになる（npm run typecheck の対象には含めない）
import { createTRPCClient, httpLink } from '@trpc/client'
import type { AppRouterV2 } from '../src/router-v2.js'

const client = createTRPCClient<AppRouterV2>({
  links: [httpLink({ url: 'http://localhost/trpc' })],
})

const event = await client.event.get.query({ id: 'evt_1' })
console.log(event.capacity - event.reservedCount)

await client.reservation.create.mutate({
  eventId: 'evt_2',
  userId: 'usr_1',
  requestId: 'req_1',
})
