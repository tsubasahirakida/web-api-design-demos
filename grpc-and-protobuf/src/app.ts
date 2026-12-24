import { createServer } from 'node:http'
import { createServer as createHttp2Server } from 'node:http2'
import { setTimeout as sleep } from 'node:timers/promises'
import { Code, ConnectError, type ConnectRouter } from '@connectrpc/connect'
import { connectNodeAdapter } from '@connectrpc/connect-node'
import { BookingService } from './gen/booking/v1/booking_pb.js'
import type { ReserveResult, Store } from './store.js'

export type Options = {
  // 予約を書く前と、書いたあとに待つ時間（期限切れを起こすため）
  beforeWriteMs?: number
  afterWriteMs?: number
  // 書く直前に、期限が切れていないかを確かめる
  checkSignal?: boolean
  onFinish?: () => void
}

const errors = {
  not_found: ['event not found', Code.NotFound],
  full: ['event is full', Code.FailedPrecondition],
  already: ['already reserved', Code.AlreadyExists],
  key_reused: ['request_id is already used', Code.InvalidArgument],
} as const

function toResponse(result: ReserveResult) {
  if (result.ok) return { reservationId: result.reservationId }
  const [message, code] = errors[result.reason]
  throw new ConnectError(message, code)
}

export function bookingRoutes(store: Store, options: Options = {}) {
  return (router: ConnectRouter) => {
    router.service(BookingService, {
      getEvent({ eventId }) {
        const event = store.findEvent(eventId)
        if (!event) throw new ConnectError('event not found', Code.NotFound)
        return { event }
      },
      async createReservation(request, context) {
        // 空文字は「指定なし」と区別できないので、まとめて断る
        const { eventId, userId, requestId } = request
        if (!eventId || !userId || !requestId) {
          throw new ConnectError(
            'event_id, user_id, request_id are required',
            Code.InvalidArgument,
          )
        }
        try {
          await sleep(options.beforeWriteMs ?? 0)
          if (options.checkSignal) context.signal.throwIfAborted()
          const result = store.reserve({ eventId, userId, requestId })
          await sleep(options.afterWriteMs ?? 0)
          return toResponse(result)
        } finally {
          options.onFinish?.()
        }
      },
    })
  }
}

type Routes = (router: ConnectRouter) => void

// gRPC は HTTP/2 を使う。手元で試すため、TLS なしで起動する
export const createGrpcServer = (routes: Routes) =>
  createHttp2Server(connectNodeAdapter({ routes }))

// 同じ処理を HTTP/1.1 でも受ける。Connect のプロトコル（JSON も使える）向け
export const createConnectServer = (routes: Routes) =>
  createServer(connectNodeAdapter({ routes }))
