// 429 を受けたあとの待ち方を、2通りで比べる
export type Strategy = 'impatient' | 'respectful'

// Retry-After は、秒数か HTTP の日時。待つミリ秒を返し、読めなければ undefined
export function parseRetryAfter(value: string | null, now: number) {
  if (value === null) return undefined
  if (/^\d+$/.test(value)) return Number(value) * 1000
  const date = value.endsWith(' GMT') ? Date.parse(value) : Number.NaN
  // 過去の日時は、時計のずれかもしれない。読めなかった扱いにする
  return Number.isNaN(date) || date < now ? undefined : date - now
}

// Retry-After が読めないときに、あきらめるまでの回数
const maxBlindRetries = 5

export function waitMs(
  strategy: Strategy,
  retryAfter: string | null,
  random: () => number,
  now: number,
  rejected: number, // 続けて断られた回数
) {
  // 無視：1秒後にすぐ送る
  if (strategy === 'impatient') return 1000
  // 守る：指定より早くしない。読めなければ、間隔を2倍ずつ広げる
  const wait =
    parseRetryAfter(retryAfter, now) ??
    Math.min(60_000, 1000 * 2 ** (rejected - 1))
  // 同じ時刻に戻らないように、少しだけ足す
  return wait + Math.round(random() * 1000)
}

type Timing = {
  sleep: (ms: number) => void
  random: () => number
  now: () => number
}

export async function fetchUntil(
  get: () => Promise<Response>,
  successes: number,
  strategy: Strategy,
  { sleep, random, now }: Timing,
) {
  let requests = 0
  let succeeded = 0
  let rejected = 0
  // 成功しない不具合で止まらないように、要求の数に上限を付ける
  while (succeeded < successes && requests < 1000) {
    requests += 1
    const res = await get()
    await res.body?.cancel()
    if (res.status !== 429) {
      succeeded += 1
      rejected = 0
      continue
    }
    rejected += 1
    const retryAfter = res.headers.get('retry-after')
    const blind = parseRetryAfter(retryAfter, now()) === undefined
    if (strategy === 'respectful' && blind && rejected >= maxBlindRetries) break
    sleep(waitMs(strategy, retryAfter, random, now(), rejected))
  }
  return { requests, succeeded }
}
