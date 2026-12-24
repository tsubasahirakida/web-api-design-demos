// この本のエラーの形（RFC 9457 の Problem Details）
import type { Context } from 'hono'

// type の URI は例。実際の API では、自分が管理するドメインにする
const base = 'https://example.com/problems'

export const problemTypes = {
  blank: 'about:blank', // ステータス以上の意味がないとき
  invalidJson: `${base}/invalid-json`,
  validation: `${base}/validation-error`,
  eventFull: `${base}/event-full`,
  alreadyReserved: `${base}/already-reserved`,
  keyMissing: `${base}/idempotency-key-missing`,
  keyReused: `${base}/idempotency-key-reused`,
  inProgress: `${base}/request-in-progress`,
} as const

export type Status = 400 | 404 | 409 | 422

// 応答にする前の形。冪等キーの記録として保存できる
export type Result = {
  status: 201 | Status
  body: Record<string, unknown>
  location?: string
}

export const failure = (
  status: Status,
  type: string,
  title: string,
  extra: Record<string, unknown> = {},
): Result => ({ status, body: { type, title, status, ...extra } })

export function send(c: Context, result: Result) {
  return c.body(JSON.stringify(result.body), result.status, {
    'content-type':
      result.status === 201 ? 'application/json' : 'application/problem+json',
    ...(result.location ? { location: result.location } : {}),
  })
}
