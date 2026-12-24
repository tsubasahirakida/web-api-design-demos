// 変更前の型（AppRouter）でビルドして、配ったクライアント
import {
  createTRPCClient,
  httpBatchLink,
  httpLink,
  TRPCClientError,
} from '@trpc/client'
import type { AppRouter } from './router.js'

export const createClient = (url: string) =>
  createTRPCClient<AppRouter>({
    links: [httpLink({ url: `${url}/trpc` })],
  })

export const createBatchClient = (url: string) =>
  createTRPCClient<AppRouter>({
    links: [httpBatchLink({ url: `${url}/trpc` })],
  })

export function seatMessage(event: {
  capacity: number
  reservedCount: number
}) {
  return event.capacity - event.reservedCount <= 0 ? '満席' : '予約できます'
}

// 予約が書かれたかどうか分からない失敗か
export function isUnknown(error: unknown) {
  if (!(error instanceof TRPCClientError)) return true
  // tRPC の形の応答がない（通信の失敗、時間切れ、プロキシの HTML など）
  const data = (error as TRPCClientError<AppRouter>).data
  return !data || data.httpStatus >= 500 || data.httpStatus === 408
}
