import { describe, expect, it } from 'vitest'
import { createApp, type Options } from './app.js'
import { createStore, event, sameTimes } from './store.js'

type Page = { items: { id: string }[]; nextCursor?: string | null }

async function get(app: ReturnType<typeof createApp>, query: string) {
  const res = await app.request(`/events?${query}`)
  const body = (await res.json()) as Page
  return { res, body, ids: body.items?.map((e) => e.id) }
}

const make = (options: Options = {}) => createApp(options)

describe('ページの途中で一覧が変わる', () => {
  it('offset は、先頭に足すと同じ行が二度出る', async () => {
    const store = createStore()
    const app = make({ store, paging: 'offset' })
    await get(app, 'limit=3')
    store.add(event('evt_0', '2027-03-31T19:00:00+09:00'))
    expect((await get(app, 'limit=3&page=2')).ids).toContain('evt_3')
  })

  it('cursor は、削除があっても抜けない', async () => {
    const store = createStore()
    const app = make({ store })
    const first = await get(app, 'limit=3')
    store.remove('evt_3') // カーソルの元になった行が消えても、続きが分かる
    const next = await get(app, `limit=3&cursor=${first.body.nextCursor}`)
    expect(next.ids).toEqual(['evt_4', 'evt_5', 'evt_6'])
    expect(next.body.nextCursor).toBeNull()
  })
})

it('limit は、ページの途中で変えてよい', async () => {
  const app = make()
  const first = await get(app, 'limit=2')
  const next = await get(app, `limit=3&cursor=${first.body.nextCursor}`)
  expect(next.ids).toEqual(['evt_3', 'evt_4', 'evt_5'])
})

it('ページ番号の一覧は、最後のページで hasNext が false', async () => {
  const app = make({ paging: 'offset' })
  const read = async (page: number): Promise<unknown> =>
    (await app.request(`/events?limit=3&page=${page}`)).json()
  expect(await read(1)).toMatchObject({ hasNext: true })
  expect(await read(2)).toMatchObject({ hasNext: false })
  expect(await read(2)).not.toHaveProperty('totalCount')
})

describe('同じ開始時刻', () => {
  const readAll = async (paging: 'cursor' | 'startsAt-only') => {
    const app = make({ store: createStore(sameTimes()), paging })
    const all: string[] = []
    let cursor = ''
    do {
      const page = await get(app, `limit=3${cursor}`)
      all.push(...page.ids)
      cursor = page.body.nextCursor ? `&cursor=${page.body.nextCursor}` : ''
    } while (cursor)
    return all
  }

  it('startsAt だけだと抜ける', async () => {
    expect(await readAll('startsAt-only')).not.toContain('evt_4')
  })

  it('(startsAt, id) の組なら抜けない', async () => {
    expect(await readAll('cursor')).toHaveLength(6)
  })
})

describe('誤ったクエリ', () => {
  it.each(['limit=0', 'limit=abc', 'sort=name', 'cursor=abc'])(
    '%s は 400',
    async (query) => {
      expect((await get(make(), query)).res.status).toBe(400)
    },
  )

  it('書き換えたカーソルは 400', async () => {
    const app = make()
    const cursor = (await get(app, 'limit=3')).body.nextCursor ?? ''
    const changed = (cursor.startsWith('A') ? 'B' : 'A') + cursor.slice(1)
    expect((await get(app, `cursor=${changed}`)).res.status).toBe(400)
  })

  it('上限を超える limit は、上限に丸める', async () => {
    const store = createStore(
      Array.from({ length: 101 }, (_, i) =>
        event(`evt_${i}`, '2027-04-01T19:00:00+09:00'),
      ),
    )
    expect((await get(make({ store }), 'limit=1000')).ids).toHaveLength(100)
  })
})
