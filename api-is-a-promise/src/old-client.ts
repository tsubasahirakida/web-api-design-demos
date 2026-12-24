// 配布済みのクライアント。サーバが変わっても、このコードは変わらない

// クライアントをビルドした時点の、応答の形
export type StudyEvent = {
  id: string
  title: string
  capacity: number
  reservedCount: number
}

export function seatMessage(event: StudyEvent): string {
  const remaining = event.capacity - event.reservedCount
  return remaining <= 0 ? '満席' : '予約できます'
}

export async function runOldClient(baseUrl: string): Promise<void> {
  const res = await fetch(`${baseUrl}/events/evt_1`)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)

  // as は型を付けるだけで、実行時には何も確かめない
  const event = (await res.json()) as StudyEvent

  console.log(`HTTP ${res.status} ${JSON.stringify(event)}`)
  console.log(`残り: ${event.capacity - event.reservedCount}`)
  console.log(`画面の表示: ${seatMessage(event)}`)
}
