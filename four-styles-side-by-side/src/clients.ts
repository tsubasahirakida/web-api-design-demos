// 4つの形式で、同じ3つのことをする
import { fromBinary, toJsonString, type DescMessage } from '@bufbuild/protobuf'
import { createClient } from '@connectrpc/connect'
import {
  createGrpcTransport,
  Http2SessionManager,
} from '@connectrpc/connect-node'
import {
  BookingService,
  CreateReservationRequestSchema,
  CreateReservationResponseSchema,
  GetEventRequestSchema,
  GetEventResponseSchema,
} from './gen/booking/v1/booking_pb.js'

export const operations = [
  '勉強会を読む',
  '予約する',
  'ない勉強会を読む',
] as const

const json = { 'content-type': 'application/json' }

export async function callRest(url: string) {
  await (await fetch(`${url}/events/evt_2`)).text()
  await (
    await fetch(`${url}/events/evt_2/reservations`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ userId: 'usr_1' }),
    })
  ).text()
  await (await fetch(`${url}/events/evt_999`)).text()
}

export async function graphql(
  url: string,
  query: string,
  variables: Record<string, string>,
  accept = 'application/graphql-response+json',
) {
  const res = await fetch(`${url}/graphql`, {
    method: 'POST',
    headers: { ...json, accept },
    body: JSON.stringify({ query, variables }),
  })
  return {
    status: res.status,
    type: res.headers.get('content-type'),
    body: await res.text(),
  }
}

export const readQuery =
  'query($id:ID!){event(id:$id){title capacity reservedCount}}'
export const reserveMutation =
  'mutation($e:ID!,$u:ID!){createReservation(eventId:$e,userId:$u){id}}'

export async function callGraphql(url: string) {
  await graphql(url, readQuery, { id: 'evt_2' })
  await graphql(url, reserveMutation, { e: 'evt_2', u: 'usr_1' })
  await graphql(url, readQuery, { id: 'evt_999' })
}

export async function callJsonRpc(url: string) {
  const calls = [
    ['events.get', { eventId: 'evt_2' }],
    ['reservations.create', { eventId: 'evt_2', userId: 'usr_1' }],
    ['events.get', { eventId: 'evt_999' }],
  ] as const
  for (const [index, [method, params]] of calls.entries()) {
    const res = await fetch(`${url}/rpc`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({
        jsonrpc: '2.0',
        method,
        params,
        id: index + 1,
      }),
    })
    await res.text()
  }
}

export async function callGrpc(url: string) {
  const session = new Http2SessionManager(url)
  const client = createClient(
    BookingService,
    createGrpcTransport({ baseUrl: url, sessionManager: session }),
  )
  try {
    await client.getEvent({ eventId: 'evt_2' })
    await client.createReservation({ eventId: 'evt_2', userId: 'usr_1' })
    // 生成されたクライアントは、失敗を例外にする
    await client.getEvent({ eventId: 'evt_999' }).catch(() => undefined)
  } finally {
    session.abort()
  }
}

// 先頭5バイトは、圧縮の有無（1バイト）と長さ（4バイト）
export function decode(
  path: string,
  side: 'request' | 'response',
  body: Buffer,
) {
  const get = path.endsWith('/GetEvent')
  const schema: DescMessage =
    side === 'request'
      ? get
        ? GetEventRequestSchema
        : CreateReservationRequestSchema
      : get
        ? GetEventResponseSchema
        : CreateReservationResponseSchema
  return toJsonString(schema, fromBinary(schema, body.subarray(5)))
}
