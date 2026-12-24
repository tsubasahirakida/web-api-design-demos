// JSON-RPC 2.0 の処理。受け取り方（HTTP、標準入出力）には関係しない
import { z } from 'zod'
import type { Store } from './store.js'

const request = z.object({
  jsonrpc: z.literal('2.0'),
  method: z.string(),
  // params は省略できる。z.unknown() だけだと、省略が誤りになる
  params: z.unknown().optional(),
  id: z.union([z.string(), z.number(), z.null()]).optional(),
})

const getParams = z.object({ eventId: z.string() })

type Id = string | number | null

const failure = (id: Id, code: number, message: string) => ({
  jsonrpc: '2.0',
  error: { code, message },
  id,
})

// 1件を処理する。通知（id がない要求）には、何も返さない
function handleOne(store: Store, message: unknown) {
  const parsed = request.safeParse(message)
  if (!parsed.success) return failure(null, -32600, 'Invalid Request')
  const { method, params, id } = parsed.data

  const reply = (() => {
    if (method !== 'events.get') {
      return failure(id ?? null, -32601, 'Method not found')
    }
    const input = getParams.safeParse(params)
    if (!input.success) return failure(id ?? null, -32602, 'Invalid params')
    const event = store.findEvent(input.data.eventId)
    // 1001 は、このアプリで決めた番号
    if (!event) return failure(id ?? null, 1001, 'Event not found')
    return { jsonrpc: '2.0', result: event, id: id ?? null }
  })()

  return id === undefined ? undefined : reply
}

// 受け取った文字列を処理し、返す文字列を作る。返すものがなければ undefined
export function handleJsonRpc(store: Store, text: string) {
  let message: unknown
  try {
    message = JSON.parse(text)
  } catch {
    return JSON.stringify(failure(null, -32700, 'Parse error'))
  }

  if (!Array.isArray(message)) {
    const reply = handleOne(store, message)
    return reply && JSON.stringify(reply)
  }

  // バッチ。空の配列は Invalid Request
  if (message.length === 0) {
    return JSON.stringify(failure(null, -32600, 'Invalid Request'))
  }
  const replies = message
    .map((one) => handleOne(store, one))
    .filter((reply) => reply !== undefined)
  return replies.length > 0 ? JSON.stringify(replies) : undefined
}
