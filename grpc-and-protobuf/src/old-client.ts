// 変更前の定義（src/gen）で作り、配ったままのクライアント
import { createClient } from '@connectrpc/connect'
import {
  createGrpcTransport,
  Http2SessionManager,
} from '@connectrpc/connect-node'
import { BookingService } from './gen/booking/v1/booking_pb.js'

export function connect(url: string) {
  const session = new Http2SessionManager(url)
  const client = createClient(
    BookingService,
    createGrpcTransport({
      baseUrl: url,
      sessionManager: session,
      // 呼び出しごとに指定し忘れても、期限が付く
      defaultTimeoutMs: 2000,
    }),
  )
  return { client, close: () => session.abort() }
}

export function seatMessage(event: {
  capacity: number
  reservedCount: number
}) {
  return event.capacity - event.reservedCount <= 0 ? '満席' : '予約できます'
}

export async function readEvent(url: string) {
  const { client, close } = connect(url)
  try {
    const { event } = await client.getEvent({ eventId: 'evt_1' })
    if (!event) throw new Error('event がない')
    return event
  } finally {
    close()
  }
}
