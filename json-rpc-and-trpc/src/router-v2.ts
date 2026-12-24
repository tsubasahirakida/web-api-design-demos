// 変更後のサーバ。応答の capacity を maxAttendees に、
// 入力の userId を attendeeId に変えた
import { TRPCError } from '@trpc/server'
import { z } from 'zod'
import type { Store } from './store.js'
import { reserveError, t } from './trpc.js'

export function createRouterV2(store: Store) {
  return t.router({
    event: t.router({
      get: t.procedure
        .input(z.object({ id: z.string() }))
        .query(({ input }) => {
          const event = store.findEvent(input.id)
          if (!event) throw new TRPCError({ code: 'NOT_FOUND' })
          const { id, title, capacity, reservedCount } = event
          return { id, title, maxAttendees: capacity, reservedCount }
        }),
    }),
    reservation: t.router({
      create: t.procedure
        .input(
          z.object({
            eventId: z.string(),
            attendeeId: z.string(),
            requestId: z.string().min(1),
          }),
        )
        .mutation(({ input }) => {
          const { eventId, attendeeId, requestId } = input
          const result = store.reserve({
            eventId,
            userId: attendeeId,
            requestId,
          })
          if (!result.ok) throw reserveError(result.reason)
          return { reservationId: result.reservationId }
        }),
    }),
  })
}

export type AppRouterV2 = ReturnType<typeof createRouterV2>
