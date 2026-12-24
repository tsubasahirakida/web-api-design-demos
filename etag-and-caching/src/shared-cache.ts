// 学ぶための、小さな共有キャッシュ（CDN やプロキシの代わり）。
// GET の応答だけを扱い、max-age の時間内にいることを前提にする。
// 実際のキャッシュの規則（RFC 9111）の一部しか実装していない

type Stored = {
  url: string
  vary: [string, string | null][] // Vary に書かれた要求ヘッダーと、その値
  body: string
  headers: Headers
}

function storable(req: Headers, res: Response) {
  const control = res.headers.get('cache-control') ?? ''
  if (res.status !== 200 || !/max-age=[1-9]/.test(control)) return false
  if (/private|no-store|no-cache/.test(control)) return false
  // Authorization 付きの要求への応答は、許す指定がなければ保存しない
  return (
    !req.has('authorization') || /public|s-maxage|must-revalidate/.test(control)
  )
}

export function createSharedCache() {
  const entries: Stored[] = []

  return async function cachedGet(url: string, init: Record<string, string>) {
    const request = new Headers(init)
    const hit = entries.find(
      (e) =>
        e.url === url &&
        e.vary.every(([name, value]) => request.get(name) === value),
    )
    if (hit) {
      return { from: 'cache', body: hit.body, headers: hit.headers }
    }

    const res = await fetch(url, { headers: request })
    const body = await res.text()
    if (storable(request, res)) {
      const names = res.headers.get('vary')?.split(',') ?? []
      entries.push({
        url,
        vary: names.map((n) => [n.trim(), request.get(n.trim())]),
        body,
        headers: res.headers,
      })
    }
    return { from: 'server', body, headers: res.headers }
  }
}
