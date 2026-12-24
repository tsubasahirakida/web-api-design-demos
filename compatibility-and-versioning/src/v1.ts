// v1 の形と、新しい形の変換。処理は持たない
import type { Event } from './store.js'

// v1 は、開催回が1つの勉強会だけを正しく表せる
export function toV1(event: Event) {
  const [session, ...rest] = event.sessions
  if (!session || rest.length > 0) return undefined
  const { startsAt, capacity, reservedCount } = session
  return {
    session,
    body: {
      id: event.id,
      title: event.title,
      startsAt,
      capacity,
      reservedCount,
    },
  }
}
