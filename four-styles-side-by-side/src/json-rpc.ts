import { Hono } from 'hono'
import { z } from 'zod'
import type { Store } from './store.js'

const request = z.object({
  jsonrpc: z.literal('2.0'),
  method: z.string(),
  // JSON-RPC 2.0 では省略できる
  params: z.unknown().optional(),
  id: z.union([z.string(), z.number(), z.null()]).optional(),
})

const getParams = z.object({ eventId: z.string() })
const createParams = z.object({ eventId: z.string(), userId: z.string() })

type Outcome =
  { result: unknown } | { error: { code: number; message: string } }

const fail = (code: number, message: string): Outcome => ({
  error: { code, message },
})

// -32768 〜 -32000 は仕様の予約領域。アプリのエラーは、その外の番号にする
const appErrors = {
  not_found: fail(1001, 'Event not found'),
  full: fail(1002, 'Event is full'),
}

function call(store: Store, method: string, params: unknown): Outcome {
  switch (method) {
    case 'events.get': {
      const parsed = getParams.safeParse(params)
      if (!parsed.success) return fail(-32602, 'Invalid params')
      const event = store.findEvent(parsed.data.eventId)
      return event ? { result: event } : appErrors.not_found
    }
    case 'reservations.create': {
      const parsed = createParams.safeParse(params)
      if (!parsed.success) return fail(-32602, 'Invalid params')
      const result = store.reserve(parsed.data.eventId, parsed.data.userId)
      if (!result.ok) return appErrors[result.reason]
      return { result: { reservationId: result.reservationId } }
    }
    default:
      return fail(-32601, 'Method not found')
  }
}

// バッチ（配列で複数の呼び出しを送る）は、このデモでは扱わない
export function jsonRpcApp(store: Store) {
  return new Hono().post('/rpc', async (c) => {
    let json: unknown
    try {
      json = await c.req.json()
    } catch {
      return c.json({
        jsonrpc: '2.0',
        ...fail(-32700, 'Parse error'),
        id: null,
      })
    }

    const parsed = request.safeParse(json)
    if (!parsed.success) {
      return c.json({
        jsonrpc: '2.0',
        ...fail(-32600, 'Invalid Request'),
        id: null,
      })
    }

    const { method, params, id } = parsed.data
    const outcome = call(store, method, params)
    // id がない要求は通知。仕様により応答を返さない
    if (id === undefined) return c.body(null, 204)
    return c.json({ jsonrpc: '2.0', ...outcome, id })
  })
}
