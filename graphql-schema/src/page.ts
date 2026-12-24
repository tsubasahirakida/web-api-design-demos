// Connection の1ページを作る。考え方は第7章のカーソルと同じ
import { GraphQLError } from 'graphql'
import { z } from 'zod'

export const MAX_PAGE = 100

// 並び順の位置。(時刻, ID) の組
export type Position = readonly [time: string, id: string]

export const compare = (a: Position, b: Position) =>
  Date.parse(a[0]) - Date.parse(b[0]) || a[1].localeCompare(b[1])

const position = z.tuple([z.iso.datetime({ offset: true }), z.string()])

const invalid = (message: string) =>
  new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } })

// カーソルは中身を読ませないために base64url にする。
// 社外が相手なら、第7章のように暗号化する
const encode = (value: Position) =>
  Buffer.from(JSON.stringify(value)).toString('base64url')

function decode(cursor: string): Position {
  try {
    const text = Buffer.from(cursor, 'base64url').toString('utf8')
    return position.parse(JSON.parse(text))
  } catch {
    throw invalid('after のカーソルが使えません')
  }
}

// rows は、keyOf の順に並べてから渡す
export function page<T, E extends { cursor: string }>(
  rows: T[],
  args: { first: number; after?: string | null | undefined },
  keyOf: (row: T) => Position,
  toEdge: (row: T, cursor: string) => E,
) {
  if (args.first < 1) throw invalid('first は1以上にしてください')
  const size = Math.min(args.first, MAX_PAGE) // 上限に丸める

  // 「この位置より後ろ」で探すので、その行が消えていても続きが読める
  const after = args.after == null ? undefined : decode(args.after)
  const rest = after
    ? rows.filter((row) => compare(keyOf(row), after) > 0)
    : rows

  const slice = rest.slice(0, size)
  const edges = slice.map((row) => toEdge(row, encode(keyOf(row))))
  return {
    edges,
    pageInfo: {
      hasNextPage: rest.length > size,
      hasPreviousPage: rest.length < rows.length,
      startCursor: edges[0]?.cursor ?? null,
      endCursor: edges.at(-1)?.cursor ?? null,
    },
  }
}
