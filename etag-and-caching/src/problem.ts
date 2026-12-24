// この本のエラーの形（RFC 9457 の Problem Details）
import type { Context } from 'hono'

type Status = 404 | 412 | 415 | 422 | 428

const titles: Record<Status, string> = {
  404: 'Not Found',
  412: 'Precondition Failed',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Content',
  428: 'Precondition Required',
}

// どれもステータスで意味が足りるので、type は about:blank にする
export function problem(c: Context, status: Status, detail?: string) {
  return c.body(
    JSON.stringify({
      type: 'about:blank',
      title: titles[status],
      status,
      detail,
    }),
    status,
    { 'content-type': 'application/problem+json' },
  )
}
