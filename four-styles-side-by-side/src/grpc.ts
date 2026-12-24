import { createServer } from 'node:http2'
import { Code, ConnectError, type ConnectRouter } from '@connectrpc/connect'
import { connectNodeAdapter } from '@connectrpc/connect-node'
import { BookingService } from './gen/booking/v1/booking_pb.js'
import type { Store } from './store.js'

function routes(store: Store) {
  return (router: ConnectRouter) => {
    router.service(BookingService, {
      getEvent({ eventId }) {
        const event = store.findEvent(eventId)
        if (!event) throw new ConnectError('event not found', Code.NotFound)
        return { event }
      },
      createReservation({ eventId, userId }) {
        const result = store.reserve(eventId, userId)
        if (!result.ok) {
          throw result.reason === 'not_found'
            ? new ConnectError('event not found', Code.NotFound)
            : new ConnectError('event is full', Code.FailedPrecondition)
        }
        return { reservationId: result.reservationId }
      },
    })
  }
}

// gRPC は HTTP/2 を使う。手元で試すため、TLS なしで起動する
export function createGrpcServer(store: Store) {
  return createServer(connectNodeAdapter({ routes: routes(store) }))
}
