import { z } from 'zod'
import { problemTypes } from './problem.js'

export const reserve = (url: string, eventId: string, userId = 'usr_1') =>
  fetch(`${url}/events/${eventId}/reservations`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ userId }),
  })

// 文章の中の言葉で分岐する
export async function actionByMessage(res: Response): Promise<string> {
  if (res.ok) return '予約できたと表示する'
  const { error } = z.object({ error: z.string() }).parse(await res.json())
  if (error.includes('満席')) return 'キャンセル待ちを案内する'
  if (error.includes('予約済み')) return '予約の内容を表示する'
  return '「エラーが発生しました」と表示する'
}

// 知らない項目は読み飛ばす。型が違う項目は、なかったものとして扱う
const problemBody = z.object({ type: z.string().catch('about:blank') })

// type で分岐し、知らない type はステータスで扱う
export async function actionByType(res: Response): Promise<string> {
  if (res.ok) return '予約できたと表示する'

  // プロキシなどは、約束した形でないエラーを返すことがある
  const contentType = res.headers.get('content-type') ?? ''
  if (contentType.startsWith('application/problem+json')) {
    const { type } = problemBody.parse(await res.json())
    if (type === problemTypes.eventFull) return 'キャンセル待ちを案内する'
    if (type === problemTypes.alreadyReserved) return '予約の内容を表示する'
  }
  if (res.status >= 500) return '結果が分からないので、予約の一覧を確かめる'
  return '「予約できませんでした」と表示する'
}
