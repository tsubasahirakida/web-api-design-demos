import { Code } from '@connectrpc/connect'
import { describe, expect, it } from 'vitest'
import { bookingRoutes, createGrpcServer, type Options } from './app.js'
import { breaking } from './breaking.js'
import { listen } from './listen.js'
import { connect, readEvent, seatMessage } from './old-client.js'
import { createStore, type Store } from './store.js'
import { renumberedRoutes, reusedRoutes } from './variants.js'

type Client = ReturnType<typeof connect>['client']

async function withServer(
  store: Store,
  options: Options,
  run: (client: Client) => Promise<void>,
) {
  const server = await listen(createGrpcServer(bookingRoutes(store, options)))
  const { client, close } = connect(server.url)
  try {
    await run(client)
  } finally {
    close()
    await server.close()
  }
}

const request = { eventId: 'evt_2', userId: 'usr_1', requestId: 'req_1' }

describe('古い定義のクライアント', () => {
  it.each([
    ['番号の変更', renumberedRoutes, 0],
    ['番号の使い回し', reusedRoutes, 3],
  ])('%s: エラーなしで、満席が予約できると出る', async (_, routes, count) => {
    const server = await listen(createGrpcServer(routes))
    try {
      const event = await readEvent(server.url)
      expect(event.reservedCount).toBe(count)
      expect(seatMessage(event)).toBe('予約できます')
    } finally {
      await server.close()
    }
  })
})

describe('期限', () => {
  it('期限が切れても、サーバは予約を書くことがある', async () => {
    const store = createStore()
    const finished = Promise.withResolvers<void>()
    const options = { beforeWriteMs: 200, onFinish: finished.resolve }
    await withServer(store, options, async (client) => {
      await expect(
        client.createReservation(request, { timeoutMs: 50 }),
      ).rejects.toMatchObject({ code: Code.DeadlineExceeded })
      await finished.promise
      expect(store.findEvent('evt_2')?.reservedCount).toBe(13)
    })
  })

  it('書く直前に確かめると、書かない', async () => {
    const store = createStore()
    const finished = Promise.withResolvers<void>()
    const options = {
      beforeWriteMs: 200,
      checkSignal: true,
      onFinish: finished.resolve,
    }
    await withServer(store, options, async (client) => {
      await expect(
        client.createReservation(request, { timeoutMs: 50 }),
      ).rejects.toMatchObject({ code: Code.DeadlineExceeded })
      await finished.promise
      expect(store.findEvent('evt_2')?.reservedCount).toBe(12)
    })
  })
})

describe('request_id', () => {
  it('同じ値なら同じ予約を返し、中身が違えば断る', async () => {
    const store = createStore()
    await withServer(store, {}, async (client) => {
      const first = await client.createReservation(request)
      const second = await client.createReservation(request)
      expect(second.reservationId).toBe(first.reservationId)
      expect(store.findEvent('evt_2')?.reservedCount).toBe(13)
      await expect(
        client.createReservation({ ...request, eventId: 'evt_1' }),
      ).rejects.toMatchObject({ code: Code.InvalidArgument })
    })
  })

  it('別の request_id で二重に予約しようとすると ALREADY_EXISTS', async () => {
    await withServer(createStore(), {}, async (client) => {
      await client.createReservation(request)
      await expect(
        client.createReservation({ ...request, requestId: 'req_2' }),
      ).rejects.toMatchObject({ code: Code.AlreadyExists })
    })
  })
})

describe('buf breaking', () => {
  it('番号の使い回しは WIRE を通り、WIRE_JSON で止まる', () => {
    expect(breaking('reused', 'WIRE').exitCode).toBe(0)
    expect(breaking('reused', 'WIRE_JSON').exitCode).not.toBe(0)
  })

  it('reserved を付けた削除は、FILE だけが止める', () => {
    expect(breaking('removed', 'WIRE_JSON').exitCode).toBe(0)
    expect(breaking('removed', 'FILE').exitCode).not.toBe(0)
  })
})
