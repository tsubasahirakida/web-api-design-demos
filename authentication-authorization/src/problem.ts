// この本のエラーの形（RFC 9457 の Problem Details）
import type { Context } from 'hono'

type Status = 401 | 403 | 404 | 412 | 415 | 422 | 428

const titles: Record<Status, string> = {
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  412: 'Precondition Failed',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Content',
  428: 'Precondition Required',
}

type Extra = {
  type?: string
  title?: string
  errors?: { pointer: string; detail: string }[]
  headers?: Record<string, string>
}

// ステータスで意味が足りるものは、type を about:blank にする
export function problem(c: Context, status: Status, extra: Extra = {}) {
  const {
    type = 'about:blank',
    title = titles[status],
    errors,
    headers,
  } = extra
  return c.body(JSON.stringify({ type, title, status, errors }), status, {
    'content-type': 'application/problem+json',
    ...headers,
  })
}
