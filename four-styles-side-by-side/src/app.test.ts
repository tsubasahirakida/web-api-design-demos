import { describe, expect, it } from 'vitest'
import { createApp } from './app.js'
import { createStore } from './store.js'

const post = (path: string, body: unknown) =>
  createApp(createStore()).request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

describe('ない勉強会を読んだときの HTTP ステータス', () => {
  it('REST は 404', async () => {
    const res = await createApp(createStore()).request('/events/evt_999')
    expect(res.status).toBe(404)
  })

  it('GraphQL は 200 で event が null', async () => {
    const res = await post('/graphql', {
      query: '{ event(id: "evt_999") { title } }',
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: { event: null } })
  })

  it('JSON-RPC は 200 で error', async () => {
    const res = await post('/rpc', {
      jsonrpc: '2.0',
      method: 'events.get',
      params: { eventId: 'evt_999' },
      id: 1,
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ error: { code: 1001 }, id: 1 })
  })
})

it('GraphQL の構文の誤りは、Accept でステータスが変わる', async () => {
  const send = (accept: string) =>
    createApp(createStore()).request('/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept },
      body: JSON.stringify({ query: '{ event(' }),
    })
  expect((await send('application/graphql-response+json')).status).toBe(400)
  expect((await send('application/json')).status).toBe(200)
})

it('満席の勉強会は予約できない', async () => {
  const res = await post('/events/evt_1/reservations', { userId: 'usr_1' })
  expect(res.status).toBe(409)
})

it('JSON-RPC は、params を省いた要求も形の誤りにしない', async () => {
  const res = await post('/rpc', { jsonrpc: '2.0', method: 'unknown', id: 1 })
  expect(await res.json()).toMatchObject({ error: { code: -32601 }, id: 1 })
})
