// 受け取った応答を検証してから使うクライアント
import { z } from 'zod'
import { seatMessage } from './old-client.js'

// z.object は、ここに書いていない項目を読み飛ばす
export const studyEventSchema = z.object({
  id: z.string(),
  title: z.string(),
  capacity: z.int().nonnegative(),
  reservedCount: z.int().nonnegative(),
})

export async function runValidatingClient(baseUrl: string): Promise<void> {
  const res = await fetch(`${baseUrl}/events/evt_1`)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)

  const result = studyEventSchema.safeParse(await res.json())
  if (!result.success) {
    console.log(`HTTP ${res.status} だが、応答の形が違う`)
    for (const issue of result.error.issues) {
      console.log(`  ${issue.path.join('.')}: ${issue.message}`)
    }
    console.log('画面の表示: 読み込めませんでした')
    return
  }

  console.log(`画面の表示: ${seatMessage(result.data)}`)
}
