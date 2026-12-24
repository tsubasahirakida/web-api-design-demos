// この本のエラーの形（RFC 9457 の Problem Details）
import type { Context } from 'hono'

type Status = 404 | 409 | 410 | 422 | 503

const titles: Record<Status, string> = {
  404: 'Not Found',
  409: 'Conflict',
  410: 'Gone',
  422: 'Unprocessable Content',
  503: 'Service Unavailable',
}

type Extra = {
  type?: string
  title?: string
  detail?: string
  headers?: Record<string, string>
}

export function problem(c: Context, status: Status, extra: Extra = {}) {
  const {
    type = 'about:blank',
    title = titles[status],
    detail,
    headers,
  } = extra
  return c.body(JSON.stringify({ type, title, status, detail }), status, {
    'content-type': 'application/problem+json',
    ...headers,
  })
}
