// この本のエラーの形（RFC 9457 の Problem Details）
import type { Context } from 'hono'

type Status = 401 | 413 | 429

const titles: Record<Status, string> = {
  401: 'Unauthorized',
  413: 'Content Too Large',
  429: 'Too Many Requests',
}

// どれもステータスで意味が足りるので、type は about:blank にする
export function problem(
  c: Context,
  status: Status,
  headers: Record<string, string> = {},
  detail?: string,
) {
  return c.body(
    JSON.stringify({
      type: 'about:blank',
      title: titles[status],
      status,
      detail,
    }),
    status,
    { 'content-type': 'application/problem+json', ...headers },
  )
}
