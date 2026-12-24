import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { createCursorCodec } from './cursor.js'
import { problem, problemTypes } from './problem.js'
import { createStore, type Store, type StudyEvent } from './store.js'

export type Options = {
  store?: Store
  // offset: ページ番号、cursor: (startsAt, id) の次、
  // startsAt-only: startsAt だけの次（抜けが出る、誤った例）
  paging?: 'offset' | 'cursor' | 'startsAt-only'
}

const DEFAULT_LIMIT = 20
const MAX_LIMIT = 100

const positiveInt = z
  .string()
  .regex(/^[1-9]\d*$/, { error: '1以上の整数にしてください' })
  .transform(Number)

// 上限を超える値は、エラーにせず上限に丸める
const limit = positiveInt
  .transform((n) => Math.min(n, MAX_LIMIT))
  .default(DEFAULT_LIMIT)

const filters = {
  titleContains: z.string().default(''),
  minCapacity: z
    .string()
    .regex(/^\d+$/, { error: '0以上の整数にしてください' })
    .transform(Number)
    .default(0),
}

// strictObject なので、知らない項目（打ち間違いなど）はエラーになる
const offsetQuery = z.strictObject({
  ...filters,
  limit,
  page: positiveInt.default(1),
  includeTotal: z.enum(['true', 'false']).default('false'),
})

const cursorQuery = z.strictObject({
  ...filters,
  limit,
  cursor: z.string().optional(),
})

// 並び順は (startsAt, id)。オフセット付きの文字列は、時刻に直して比べる
const compare = (
  a: { startsAt: string; id: string },
  b: { startsAt: string; id: string },
) =>
  Date.parse(a.startsAt) - Date.parse(b.startsAt) ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

const invalidQuery = (c: Context, error: z.ZodError) =>
  problem(
    c,
    problemTypes.invalidQuery,
    'Invalid query',
    error.issues
      .map((i) => [i.path.join('.'), i.message].filter(Boolean).join(': '))
      .join(', '),
  )

export function createApp(options: Options = {}) {
  const { store = createStore(), paging = 'cursor' } = options
  const codec = createCursorCodec()
  const app = new Hono()

  const select = (titleContains: string, minCapacity: number): StudyEvent[] =>
    store
      .all()
      .filter(
        (e) => e.title.includes(titleContains) && e.capacity >= minCapacity,
      )
      .sort(compare)

  app.get('/events', (c) => {
    if (paging === 'offset') {
      const query = offsetQuery.safeParse(c.req.query())
      if (!query.success) return invalidQuery(c, query.error)
      const { titleContains, minCapacity, page, limit, includeTotal } =
        query.data
      const rows = select(titleContains, minCapacity)
      const start = (page - 1) * limit // 先頭から何件を読み飛ばすか
      // 1件多く読んで、次のページがあるかを判断する
      const found = rows.slice(start, start + limit + 1)
      return c.json({
        items: found.slice(0, limit),
        page,
        limit,
        hasNext: found.length > limit,
        // 総件数は、頼まれたときだけ数えて返す
        ...(includeTotal === 'true' ? { totalCount: rows.length } : {}),
      })
    }

    const query = cursorQuery.safeParse(c.req.query())
    if (!query.success) return invalidQuery(c, query.error)
    const { titleContains, minCapacity, limit, cursor } = query.data

    const invalidCursor = (detail: string) =>
      problem(c, problemTypes.invalidCursor, 'Invalid cursor', detail)
    const after = cursor === undefined ? undefined : codec.decode(cursor)
    if (cursor !== undefined && !after) {
      return invalidCursor('カーソルを読めません')
    }
    if (
      after &&
      (after.titleContains !== titleContains ||
        after.minCapacity !== minCapacity)
    ) {
      return invalidCursor('絞り込みの条件が、カーソルを作ったときと違います')
    }

    const rows = select(titleContains, minCapacity).filter((e) => {
      if (!after) return true
      if (paging === 'startsAt-only') {
        return Date.parse(e.startsAt) > Date.parse(after.startsAt)
      }
      return compare(e, after) > 0
    })

    // 1件多く読んで、次があるかを判断する
    const found = rows.slice(0, limit + 1)
    const items = found.slice(0, limit)
    const last = items.at(-1)
    const nextCursor =
      found.length > limit && last
        ? codec.encode({
            startsAt: last.startsAt,
            id: last.id,
            titleContains,
            minCapacity,
          })
        : null

    if (nextCursor) {
      // 次のページの URL は、サーバが組み立てて返す（RFC 8288）
      const next = new URL(c.req.url)
      next.searchParams.set('cursor', nextCursor)
      c.header('Link', `<${next.pathname}${next.search}>; rel="next"`)
    }
    return c.json({ items, nextCursor })
  })

  return app
}
