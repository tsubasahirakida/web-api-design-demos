import { setTimeout as sleep } from 'node:timers/promises'
import { TRPCError } from '@trpc/server'
import { z } from 'zod'
import type { Store } from './store.js'
import { reserveError, t } from './trpc.js'

export type Options = {
  // 予約を書いたあとに待つ時間（時間切れを起こすため）
  afterWriteMs?: number
}

export function createRouter(store: Store, options: Options = {}) {
  return t.router({
    event: t.router({
      get: t.procedure
        .input(z.object({ id: z.string() }))
        .query(({ input }) => {
          const event = store.findEvent(input.id)
          if (!event) throw new TRPCError({ code: 'NOT_FOUND' })
          return event
        }),
    }),
    reservation: t.router({
      create: t.procedure
        .input(
          z.object({
            eventId: z.string(),
            userId: z.string(),
            // 送り直しを見分ける値
            requestId: z.string().min(1),
          }),
        )
        .mutation(async ({ input }) => {
          const result = store.reserve(input)
          await sleep(options.afterWriteMs ?? 0)
          if (!result.ok) throw reserveError(result.reason)
          return { reservationId: result.reservationId }
        }),
    }),
  })
}

// クライアントが取り込むのは、この型だけ
export type AppRouter = ReturnType<typeof createRouter>
