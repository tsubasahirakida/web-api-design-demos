// 一覧の画面と詳細の画面を、3つの作り方で読む。送った量と受け取った量を数える
import { z } from 'zod'

export type Traffic = { requests: number; sent: number; received: number }

const auth = { authorization: 'Bearer example-token-usr_1' }

// 本文と URL のバイト数だけを数える（ヘッダーと圧縮は含めない）
export function createMeter(base: string) {
  const traffic: Traffic = { requests: 0, sent: 0, received: 0 }
  async function send(path: string, init: RequestInit = {}) {
    const body = typeof init.body === 'string' ? init.body : ''
    const res = await fetch(`${base}${path}`, init)
    const text = await res.text()
    traffic.requests += 1
    traffic.sent += Buffer.byteLength(path) + Buffer.byteLength(body)
    traffic.received += Buffer.byteLength(text)
    return { status: res.status, text, json: JSON.parse(text) as unknown }
  }
  return { traffic, send }
}

export type Send = ReturnType<typeof createMeter>['send']

export const LIST_QUERY = `query EventList {
  upcomingEvents(first: 3) {
    edges { node { id title startsAt organizer { name } } }
    pageInfo { hasNextPage endCursor }
  }
}`

export const DETAIL_QUERY = `query EventDetail($id: ID!) {
  event(by: { id: $id }) {
    title startsAt description capacity reservedCount
    organizer { name }
    myReservation { id status canCancel }
  }
}`

export const graphql = (
  send: Send,
  query: string,
  variables: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) =>
  send('/graphql', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/graphql-response+json',
      ...auth,
      ...headers,
    },
    body: JSON.stringify({ query, variables }),
  })

const eventRow = z.object({ id: z.string(), organizerId: z.string() })
const listBody = z.object({ items: z.array(eventRow) })

// リソースごとの URL：一覧、主催者の名前、詳細、自分の予約を別々に読む
export async function restList(send: Send) {
  const { items } = listBody.parse((await send('/events')).json)
  for (const id of new Set(items.map((e) => e.organizerId))) {
    await send(`/users/${id}`)
  }
}

export async function restDetail(send: Send, id: string) {
  const res = await send(`/events/${id}`)
  const event = eventRow.parse(res.json)
  await send(`/users/${event.organizerId}`)
  await send('/users/usr_1/reservations', { headers: auth })
}

export const screenList = (send: Send) => send('/screens/event-list')
export const screenDetail = (send: Send, id: string) =>
  send(`/screens/event-detail/${id}`, { headers: auth })
