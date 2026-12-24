// 配布済みのクライアント。サーバが変わっても、このコードは変わらない
import { z } from 'zod'

const eventShape = {
  id: z.string(),
  title: z.string(),
  capacity: z.number(),
  reservedCount: z.number(),
  status: z.string(),
}
const listBody = z.object({
  items: z.array(z.object({ title: z.string() })),
})
// 予約の参加方法は、'onsite' しかないと見なしている
const reservationsBody = z.object({
  items: z.array(z.object({ attendance: z.enum(['onsite']) })),
})

export type Screen = {
  detail: string
  next: string
  count: number
  attendees: string
  reserve: string
}

// strict は、知らない項目を拒む書き方
export async function runOldClient(
  baseUrl: string,
  { strict = false } = {},
): Promise<Screen> {
  const schema = strict ? z.strictObject(eventShape) : z.object(eventShape)
  const res = await fetch(`${baseUrl}/events/evt_1`)
  const parsed = schema.safeParse(await res.json())
  let detail = '読み込めません'
  if (parsed.success) {
    const { capacity, reservedCount, status } = parsed.data
    // 'cancelled' 以外は受付中、と見なしている
    const label = status === 'cancelled' ? '中止' : '受付中'
    detail = `${label} 残り${capacity - reservedCount}`
  }

  const list = listBody.parse(await (await fetch(`${baseUrl}/events`)).json())

  const reservations = reservationsBody.safeParse(
    await (await fetch(`${baseUrl}/events/evt_1/reservations`)).json(),
  )

  const posted = await fetch(`${baseUrl}/events/evt_1/reservations`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      attendance: 'onsite',
      note: 'ノートPCを持っていきます',
    }),
  })
  await posted.body?.cancel()

  return {
    detail,
    // 1件目を「次の勉強会」として表示し、返った件数を全件だと思っている
    next: list.items[0]?.title ?? 'なし',
    count: list.items.length,
    attendees: reservations.success
      ? `参加者 ${reservations.data.items.length}人`
      : '読み込めません',
    reserve: posted.ok ? '予約できた' : `失敗（${posted.status}）`,
  }
}
