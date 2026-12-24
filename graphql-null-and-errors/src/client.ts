// 予約の結果を読むクライアント。型で返す場合と、errors で返す場合
import { z } from 'zod'

const resultSchema = z.object({
  __typename: z.string().optional(),
  message: z.string().optional(),
})

const bodySchema = z.object({
  // キーは書き換えの項目名。別名を付けたら別名になる
  data: z.record(z.string(), resultSchema.nullish()).nullish(),
  errors: z
    .array(
      z.object({
        message: z.string(),
        path: z.array(z.union([z.string(), z.number()])).optional(),
        extensions: z.object({ code: z.string().optional() }).optional(),
      }),
    )
    .optional(),
})

export type Body = z.infer<typeof bodySchema>

// 失敗の型を増やしても、ReserveError を実装していれば message を読める
export const RESERVE_QUERY = `mutation ($eventId: ID!) {
  reserveEvent(input: { eventId: $eventId }) {
    __typename
    ... on ReserveSuccess { reservation { id } }
    ... on ReserveError { message }
  }
}`

export const ERRORS_QUERY = `mutation ($eventId: ID!) {
  reserveEvent(input: { eventId: $eventId }) { id }
}`

// 1. この2つのステータスは、本文より先に見る（第8章の表）
const byStatus = new Map([
  [401, 'ログインし直す'],
  [429, '待ってから、もう一度送れるようにする'],
])

// 型で返すスキーマ向け
export function readTyped(
  status: number,
  raw: unknown,
  field = 'reserveEvent',
): string {
  const early = byStatus.get(status)
  if (early) return early
  const body = bodySchema.parse(raw)
  const result = body.data?.[field]
  if (result) {
    switch (result.__typename) {
      case 'ReserveSuccess':
        return '予約できたと表示する'
      case 'EventFull':
        return 'キャンセル待ちを案内する'
      case 'AlreadyReserved':
        return '予約の内容を表示する'
    }
    // 知らない失敗の型。message は共通の interface で読める
    if (result.message) return `「${result.message}」と表示する`
    // 成功かもしれないので、失敗とは表示しない
    return '結果を確認できないと伝え、予約の一覧を確かめる'
  }
  return readWithoutResult(body, field)
}

// errors の code で分けるクライアント
export function readErrors(
  status: number,
  raw: unknown,
  field = 'reserveEvent',
): string {
  const early = byStatus.get(status)
  if (early) return early
  const body = bodySchema.parse(raw)
  if (body.data?.[field]) return '予約できたと表示する'
  const code = findError(body, field)?.extensions?.code
  if (code === 'EVENT_FULL') return 'キャンセル待ちを案内する'
  if (code === 'ALREADY_RESERVED') return '予約の内容を表示する'
  return readWithoutResult(body, field)
}

// 複数の書き換えを送ることもあるので、path の先頭で自分の失敗を探す
const findError = (body: Body, field: string) =>
  body.errors?.find((error) => error.path?.[0] === field)

const invalid = '送った要求に誤りがある（未実行）'

// 2. 実行の前に返すと約束した code（後ろの2つは Yoga の構文と検証）
const beforeExecution = new Map([
  ['UNAUTHENTICATED', 'ログインし直す'],
  ['RATE_LIMITED', '待ってから、もう一度送れるようにする'],
  ['QUERY_TOO_EXPENSIVE', invalid],
  ['GRAPHQL_PARSE_FAILED', invalid],
  ['GRAPHQL_VALIDATION_FAILED', invalid],
])

// 3. 書き換えの前にだけ返すと約束した code
const beforeWrite = new Map([
  ['UNAUTHENTICATED', 'ログインし直す'],
  ['NOT_FOUND', '勉強会が見つからないと表示する'],
])

const unknownResult = '結果が分からないと伝え、予約の一覧を確かめる'

// 結果がないとき
function readWithoutResult(body: Body, field: string): string {
  // 2. data の項目がなければ、実行の前の失敗。path はなくてよい
  if (body.data === undefined) {
    const code = body.errors?.[0]?.extensions?.code ?? ''
    return beforeExecution.get(code) ?? unknownResult
  }
  // 3. path が書き換えの項目そのもので、結果が null
  const error = findError(body, field)
  const next = beforeWrite.get(error?.extensions?.code ?? '')
  const isNull = body.data === null || body.data[field] === null
  if (next && isNull && error?.path?.length === 1) return next
  // 4. ほかは、書き換えが済んでいるかもしれない
  return unknownResult
}
