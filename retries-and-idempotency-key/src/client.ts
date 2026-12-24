import { z } from 'zod'
import { problemTypes } from './problem.js'

export type RetryOptions = {
  url: string
  eventId: string
  userId: string
  // 1回の意図に、キーは1つ。送る回ごとに呼ばれる
  keyFor: () => string | undefined
  // このキーで前に送って、結果が分かっていないなら true
  resultUnknown?: boolean
  maxAttempts?: number
  timeoutMs?: number
  sleep?: (ms: number) => Promise<void>
  random?: () => number
  log?: (line: string) => void
}

const problemType = async (res: Response) =>
  z
    .object({ type: z.string() })
    .catch({ type: 'about:blank' })
    .parse(
      await res
        .clone()
        .json()
        .catch(() => undefined),
    ).type

// done: 結果が確定した。unknown: 予約できたかどうか分からない（キーを捨てない）
export type Outcome =
  | { state: 'done'; res: Response }
  | { state: 'unknown'; status: number | undefined }

// 間隔を倍にしながら、0 から上限の間でばらつかせる。
// Retry-After（秒）があれば、それより早くは送らない
export function backoffMs(
  attempt: number,
  retryAfter: string | null,
  random: () => number,
) {
  const spread = random() * Math.min(10_000, 500 * 2 ** (attempt - 1))
  const seconds = /^\d+$/.test(retryAfter ?? '') ? Number(retryAfter) : 0
  return Math.round(seconds * 1000 + spread)
}

// この関数は、冪等キーを受け付けるサーバに、キーを付けて使う
export async function reserveWithRetry({
  url,
  eventId,
  userId,
  keyFor,
  resultUnknown = false,
  maxAttempts = 3,
  timeoutMs = 5000,
  sleep = (ms) => new Promise((done) => setTimeout(done, ms)),
  random = Math.random,
  log = () => {},
}: RetryOptions): Promise<Outcome> {
  let unknown = resultUnknown
  let status: number | undefined
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const key = keyFor()
    let res: Response | undefined
    try {
      res = await fetch(`${url}/events/${eventId}/reservations`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          // ドラフトでは、値は引用符で囲んだ文字列
          ...(key ? { 'idempotency-key': `"${key}"` } : {}),
        },
        body: JSON.stringify({ userId }),
        signal: AbortSignal.timeout(timeoutMs),
      })
      log(`${attempt}回目: ${res.status} ${await res.clone().text()}`)
      status = res.status
      const type = await problemType(res)
      const inProgress = type === problemTypes.inProgress
      const retry =
        inProgress || [408, 429, 500, 502, 503, 504].includes(res.status)
      // キーの記録を通ったあとにしか返らない応答
      const recorded =
        res.ok ||
        type === problemTypes.eventFull ||
        type === problemTypes.alreadyReserved
      // 不明を挟んだあとは、401 などが返っても確定にしない
      if (recorded || (!retry && !unknown)) return { state: 'done', res }
      unknown ||= inProgress || res.status === 408 || res.status >= 500
      if (!retry) return { state: 'unknown', status }
    } catch (error) {
      // 届いたのかどうか分からない
      unknown = true
      status = undefined
      log(`${attempt}回目: 応答なし（${describe(error)}）`)
    }
    if (attempt < maxAttempts) {
      const ms = backoffMs(
        attempt,
        res?.headers.get('retry-after') ?? null,
        random,
      )
      log(`  ${ms}ms 待って送り直す`)
      await sleep(ms)
    }
  }
  // 使い切っても、失敗したとは言い切れない
  return { state: 'unknown', status }
}

const describe = (error: unknown) => {
  const cause = error instanceof Error ? error.cause : undefined
  return cause instanceof Error ? cause.message : String(error)
}
