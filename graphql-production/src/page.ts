// 件数の上限と、カーソル。resolver とコストの計算が、同じ pageSize を使う
import { GraphQLError } from 'graphql'
import { z } from 'zod'

export const MAX_PAGE = 100

export const invalid = (message: string) =>
  new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } })

export function pageSize(first: number) {
  if (!Number.isInteger(first) || first < 1) {
    throw invalid('first は1以上の整数にしてください')
  }
  return Math.min(first, MAX_PAGE) // 上限に丸める
}

export const encodeCursor = (value: string[]) =>
  Buffer.from(JSON.stringify(value)).toString('base64url')

export function decodeCursor<T>(cursor: string, schema: z.ZodType<T>): T {
  try {
    const text = Buffer.from(cursor, 'base64url').toString('utf8')
    return schema.parse(JSON.parse(text))
  } catch {
    throw invalid('after のカーソルが使えません')
  }
}

export const eventCursor = z.tuple([z.string(), z.string()])
export const idCursor = z.tuple([z.string()])

// 1件多く読んだ rows から、Connection を作る
export function connection<T>(
  rows: T[],
  size: number,
  cursorOf: (row: T) => string[],
  hasPreviousPage: boolean,
) {
  const edges = rows
    .slice(0, size)
    .map((node) => ({ cursor: encodeCursor(cursorOf(node)), node }))
  return {
    edges,
    pageInfo: {
      hasNextPage: rows.length > size,
      hasPreviousPage,
      startCursor: edges[0]?.cursor ?? null,
      endCursor: edges.at(-1)?.cursor ?? null,
    },
  }
}
