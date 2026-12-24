// venue がなかったころに作ったクライアント。タイトルだけを直す
import { z } from 'zod'

// z.object は、ここに書いていない項目を読み飛ばす
const oldEvent = z.object({
  id: z.string(),
  title: z.string(),
  capacity: z.int(),
})

// 取得して、直して、全体を PUT する
export async function renameByPut(url: string, id: string, title: string) {
  const res = await fetch(`${url}/events/${id}`)
  const event = oldEvent.parse(await res.json())
  const body = JSON.stringify({ title, capacity: event.capacity })
  console.log(`PUT /events/${id} ${body}`)
  await fetch(`${url}/events/${id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body,
  })
}

// 変える項目だけを PATCH する
export async function patchEvent(
  url: string,
  id: string,
  changes: Record<string, unknown>,
) {
  const body = JSON.stringify(changes)
  console.log(`PATCH /events/${id} ${body}`)
  await fetch(`${url}/events/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/merge-patch+json' },
    body,
  })
}
