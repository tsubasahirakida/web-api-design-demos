import { z } from 'zod'

const page = z.object({
  items: z.array(z.object({ id: z.string() })),
  nextCursor: z.string().nullable().optional(),
})

export async function getPage(url: string) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return {
    ...page.parse(await res.json()),
    link: res.headers.get('link'),
  }
}

export const ids = (items: { id: string }[]) =>
  items.map((item) => item.id).join(' ')

// nextCursor がなくなるまで読む。件数が limit より少なくても、終わりとは限らない
export async function readAll(base: string, limit: number) {
  const pages: string[] = []
  let cursor: string | null | undefined
  do {
    const query = new URLSearchParams({ limit: String(limit) })
    if (cursor) query.set('cursor', cursor)
    const result = await getPage(`${base}/events?${query}`)
    pages.push(ids(result.items))
    cursor = result.nextCursor
  } while (cursor)
  return pages
}
