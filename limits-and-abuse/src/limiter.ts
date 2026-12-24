// 回数の制限。時計は外から渡し、デモとテストで時間を進められるようにする
export type Decision = {
  allowed: boolean
  limit: number
  // この時点で使える数
  available: number
  // available を超えて使えない秒数
  windowSeconds: number
  // 断った場合に、待ってほしい秒数
  retryAfterSeconds: number
  // limit が何秒分の割り当てか（RateLimit-Policy の w）
  policySeconds: number
}

export type Limiter = (key: string, cost?: number) => Decision

export type Clock = () => number // ミリ秒

// 固定の時間枠。枠が変わると、数え直す
export function fixedWindow(
  limit: number,
  windowSeconds: number,
  now: Clock,
): Limiter {
  const counters = new Map<string, { window: number; used: number }>()
  return (key, cost = 1) => {
    const window = Math.floor(now() / 1000 / windowSeconds)
    let counter = counters.get(key)
    if (!counter || counter.window !== window) {
      counter = { window, used: 0 }
      counters.set(key, counter)
    }
    const allowed = counter.used + cost <= limit
    if (allowed) counter.used += cost
    const rest = Math.ceil((window + 1) * windowSeconds - now() / 1000)
    return {
      allowed,
      limit,
      available: limit - counter.used,
      windowSeconds: rest,
      retryAfterSeconds: allowed ? 0 : rest,
      policySeconds: windowSeconds,
    }
  }
}

// トークンバケット。容量までためて、一定の速さで補充する
export function tokenBucket(
  capacity: number,
  refillPerSecond: number,
  now: Clock,
): Limiter {
  const buckets = new Map<string, { tokens: number; at: number }>()
  return (key, cost = 1) => {
    // 容量より重い要求は、待っても通らない。設定の誤りとして扱う
    if (cost > capacity) throw new Error('cost が容量を超えています')
    const time = now()
    const bucket = buckets.get(key) ?? { tokens: capacity, at: time }
    const refilled = ((time - bucket.at) / 1000) * refillPerSecond
    bucket.tokens = Math.min(capacity, bucket.tokens + refilled)
    bucket.at = time
    buckets.set(key, bucket)

    // 小数の誤差で、1個分の補充を足りないと判定しないようにする
    const allowed = bucket.tokens >= cost - 1e-9
    // 断った要求は数えない。数えると、送り続ける相手は永久に通らない
    if (allowed) bucket.tokens -= cost
    const available = Math.max(0, Math.floor(bucket.tokens + 1e-9))
    // 小数の誤差で1秒増えないように、少し引いてから切り上げる
    const wait = (need: number) =>
      Math.max(1, Math.ceil((need - bucket.tokens) / refillPerSecond - 1e-9))
    return {
      allowed,
      limit: capacity,
      available,
      windowSeconds: wait(Math.min(capacity, available + 1)),
      retryAfterSeconds: allowed ? 0 : wait(cost),
      policySeconds: Math.round(capacity / refillPerSecond),
    }
  }
}
