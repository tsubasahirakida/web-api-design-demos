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
  internal: `${base}/internal-error`,
} as const

type Status = 400 | 404 | 409 | 422 | 500

export function problem(
  c: Context,
  status: Status,
  type: string,
  title: string,
  extra: Record<string, unknown> = {},
) {
  // status には、実際の HTTP ステータスと同じ値を入れる
  return c.body(JSON.stringify({ type, title, status, ...extra }), status, {
    'content-type': 'application/problem+json',
  })
}
