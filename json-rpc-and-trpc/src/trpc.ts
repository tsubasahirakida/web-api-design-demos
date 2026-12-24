import { initTRPC, TRPCError } from '@trpc/server'
import type { ReserveFailure } from './store.js'

// 業務の失敗の理由。クライアントは message の文章ではなく、こちらで分岐する
export class ReserveError extends Error {
  constructor(readonly reason: ReserveFailure) {
    super(reason)
  }
}

export const t = initTRPC.create({
  // 既定では、NODE_ENV が production でないと、応答にスタックトレースが入る
  isDev: false,
  errorFormatter: ({ shape, error }) => ({
    ...shape,
    // 想定外のエラーの message は、そのままだとクライアントに届くので置き換える
    message:
      error.code === 'INTERNAL_SERVER_ERROR' ? 'internal error' : shape.message,
    data: {
      ...shape.data,
      reason: error.cause instanceof ReserveError ? error.cause.reason : null,
    },
  }),
})

const codes = {
  not_found: 'NOT_FOUND',
  full: 'CONFLICT',
  already: 'CONFLICT',
  key_reused: 'UNPROCESSABLE_CONTENT',
} as const

export const reserveError = (reason: ReserveFailure) =>
  new TRPCError({ code: codes[reason], cause: new ReserveError(reason) })
