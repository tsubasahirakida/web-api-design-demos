// コストの量で数えるトークンバケット（第11章）
export function createLimiter(
  capacity: number,
  refillPerSecond: number,
  now: () => number = Date.now,
) {
  const buckets = new Map<string, { tokens: number; at: number }>()

  // 通れば 0、通らなければ再開できるまでの秒数を返す
  return (key: string, cost: number) => {
    const time = now()
    const bucket = buckets.get(key) ?? { tokens: capacity, at: time }
    const refilled = ((time - bucket.at) / 1000) * refillPerSecond
    bucket.tokens = Math.min(capacity, bucket.tokens + refilled)
    bucket.at = time
    buckets.set(key, bucket)

    if (bucket.tokens >= cost) {
      bucket.tokens -= cost
      return 0
    }
    return Math.ceil((cost - bucket.tokens) / refillPerSecond)
  }
}
