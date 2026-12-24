// 送り手（予約 API の側）
import { sign } from './signature.js'

// Standard Webhooks の再送の例。前の試行からの間隔（秒）
export const SCHEDULE_SECONDS = [
  0, 5, 300, 1800, 7200, 18000, 36000, 50400, 72000, 86400,
]

export type Message = {
  id: string // webhook-id。何回送っても同じ
  body: string // 一度作った本文を、そのまま送り直す
  attempts: number
  state: 'pending' | 'delivered' | 'failed'
}

export type Attempt = { timestamp: number; signature: string; result: string }

export function createSender(options: {
  url: string
  secrets: () => string[] // 入れ替え中は、新旧の2つを返す
  now: () => number
  log?: (line: string) => void
}) {
  const { url, secrets, now, log = () => {} } = options

  async function attempt(message: Message): Promise<Attempt> {
    message.attempts += 1
    // 時刻と署名は、送るたびに作り直す
    const timestamp = Math.floor(now() / 1000)
    const signature = secrets()
      .map((secret) => sign(secret, message.id, timestamp, message.body))
      .join(' ')
    let result: string
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'webhook-id': message.id,
          'webhook-timestamp': String(timestamp),
          'webhook-signature': signature,
        },
        body: message.body,
        redirect: 'manual', // 3xx はたどらず、失敗にする
        signal: AbortSignal.timeout(15_000),
      })
      result = String(res.status)
      if (res.ok) message.state = 'delivered'
    } catch {
      result = '応答なし'
    }
    if (
      message.state !== 'delivered' &&
      message.attempts >= SCHEDULE_SECONDS.length
    ) {
      message.state = 'failed' // ここから先は、人に知らせる
    }
    log(`送信 ${message.id} ${message.attempts}回目 → ${result}`)
    return { timestamp, signature, result }
  }

  return { attempt }
}

export function createMessage(
  id: string,
  type: string,
  occurredAt: string,
  data: { reservationId: string; status: string; version: number },
): Message {
  return {
    id,
    body: JSON.stringify({ type, timestamp: occurredAt, data }),
    attempts: 0,
    state: 'pending',
  }
}
