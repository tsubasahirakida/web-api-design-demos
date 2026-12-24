// この本のエラーの形（RFC 9457 の Problem Details）
import type { Context } from 'hono'

// type の URI は例。実際の API では、自分が管理するドメインにする
const base = 'https://example.com/problems'

export const problemTypes = {
  invalidQuery: `${base}/invalid-query`,
  invalidCursor: `${base}/invalid-cursor`,
} as const

export function problem(
  c: Context,
  type: string,
  title: string,
  detail: string,
) {
  return c.body(JSON.stringify({ type, title, status: 400, detail }), 400, {
    'content-type': 'application/problem+json',
  })
}
