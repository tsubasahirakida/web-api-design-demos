import { z } from 'zod'

const bodySchema = z.object({
  data: z.unknown().optional(),
  errors: z
    .array(
      z.object({
        message: z.string(),
        extensions: z
          .object({ code: z.string().optional(), cost: z.number().optional() })
          .optional(),
      }),
    )
    .optional(),
})

export type Request = {
  query?: string
  variables?: Record<string, unknown>
  extensions?: Record<string, unknown>
}

export const tokenOf = (userId: string) => `Bearer example-token-${userId}`

export async function post(url: string, body: Request, userId = 'usr_1') {
  const res = await fetch(`${url}/graphql`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/graphql-response+json',
      authorization: tokenOf(userId),
    },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  return {
    status: res.status,
    text,
    retryAfter: res.headers.get('retry-after'),
    ...bodySchema.parse(JSON.parse(text)),
  }
}

// 1行にまとめる
export function summary(res: Awaited<ReturnType<typeof post>>) {
  const error = res.errors?.[0]
  if (!error) return `${res.status} 成功`
  const { code, cost } = error.extensions ?? {}
  return [
    res.status,
    code,
    cost === undefined ? undefined : `cost=${cost}`,
    code === undefined ? error.message : undefined,
    res.retryAfter ? `Retry-After: ${res.retryAfter}` : undefined,
  ]
    .filter((part) => part !== undefined)
    .join(' ')
}

export const persisted = (
  sha256Hash: string,
  variables: Record<string, unknown> = {},
): Request => ({
  variables,
  extensions: { persistedQuery: { version: 1, sha256Hash } },
})
