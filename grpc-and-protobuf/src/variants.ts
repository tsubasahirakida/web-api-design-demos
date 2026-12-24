// 変更案の定義で作ったサーバ。勉強会を読む操作だけを持つ
// どれも、満席（定員20、予約20）の evt_1 を返す
import type { ConnectRouter } from '@connectrpc/connect'
import { BookingService as Removed } from './gen-variants/removed/booking/v1/booking_pb.js'
import { BookingService as Renamed } from './gen-variants/renamed/booking/v1/booking_pb.js'
import { BookingService as Renumbered } from './gen-variants/renumbered/booking/v1/booking_pb.js'
import { BookingService as Reused } from './gen-variants/reused/booking/v1/booking_pb.js'

const base = { id: 'evt_1', title: 'API 設計の勉強会' }

export const renamedRoutes = (router: ConnectRouter) => {
  router.service(Renamed, {
    getEvent: () => ({
      event: { ...base, maxAttendees: 20, reservedCount: 20 },
    }),
  })
}

export const renumberedRoutes = (router: ConnectRouter) => {
  router.service(Renumbered, {
    getEvent: () => ({
      event: { ...base, capacity: 20, reservedCount: 20 },
    }),
  })
}

export const reusedRoutes = (router: ConnectRouter) => {
  router.service(Reused, {
    // 満席で、3人がキャンセル待ち
    getEvent: () => ({
      event: { ...base, capacity: 20, waitlistCount: 3 },
    }),
  })
}

export const removedRoutes = (router: ConnectRouter) => {
  router.service(Removed, {
    getEvent: () => ({ event: { ...base, capacity: 20 } }),
  })
}
