// Standard Webhooks の共通鍵の署名（v1）
import { createHmac, timingSafeEqual } from 'node:crypto'

// 鍵は "whsec_" + base64。HMAC には base64 を戻したバイト列を使う
export function sign(
  secret: string,
  id: string,
  timestamp: number,
  body: string,
) {
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64')
  const mac = createHmac('sha256', key)
    .update(`${id}.${timestamp}.${body}`)
    .digest('base64')
  return `v1,${mac}`
}

export type Verdict =
  'ok' | 'missing-header' | 'bad-signature' | 'bad-timestamp'

const TOLERANCE_SECONDS = 5 * 60

const same = (a: string, b: string) => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)]
  return x.length === y.length && timingSafeEqual(x, y)
}

export function verify(options: {
  secrets: string[] // 鍵の入れ替え中は、2つ持てる
  id: string | undefined
  timestamp: string | undefined
  signatures: string | undefined
  body: string // 届いた本文そのまま
  now: number // ミリ秒
}): Verdict {
  const { secrets, id, timestamp, signatures, body, now } = options
  if (!id || !timestamp || !signatures) return 'missing-header'
  if (!/^\d+$/.test(timestamp)) return 'bad-timestamp'
  // 署名は空白区切りで複数並ぶ。どれか1つが、手元の鍵で作った値と一致すればよい
  const matched = secrets.some((secret) => {
    const expected = sign(secret, id, Number(timestamp), body)
    return signatures.split(' ').some((given) => same(given, expected))
  })
  if (!matched) return 'bad-signature'
  // 署名の対象に時刻が入っているので、書き換えた時刻では署名が合わない
  const age = Math.abs(now / 1000 - Number(timestamp))
  return age <= TOLERANCE_SECONDS ? 'ok' : 'bad-timestamp'
}
