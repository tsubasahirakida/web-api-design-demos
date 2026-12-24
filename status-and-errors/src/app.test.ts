import { describe, expect, it } from 'vitest'
import { createApp, createBrokenProxy, type Options } from './app.js'
import { actionByMessage, actionByType } from './client.js'
import { problemTypes } from './problem.js'

const post = (path: string, body: string, options?: Options) =>
  createApp(options).request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  })

const reserve = (eventId: string, options?: Options) =>
  post(`/events/${eventId}/reservations`, '{"userId":"usr_1"}', options)

describe('クライアントの分岐', () => {
  it('文章で分岐すると、言い回しの変更で壊れる', async () => {
    const res = await reserve('evt_1', { format: 'adhoc', wording: 'v2' })
    expect(await actionByMessage(res)).toBe(
      '「エラーが発生しました」と表示する',
    )
  })

  it('type で分岐すると、言い回しを変えても同じ行動になる', async () => {
    const res = await reserve('evt_1', { format: 'problem', wording: 'v2' })
    expect(await actionByType(res)).toBe('キャンセル待ちを案内する')
  })

  it('同じ 409 でも、満席と予約済みは type が違う', async () => {
    expect(await (await reserve('evt_2')).json()).toMatchObject({
      type: problemTypes.alreadyReserved,
      status: 409,
    })
  })

  it('200 で返したエラーは、成功と見なされる', async () => {
    const res = await reserve('evt_1', { format: 'ok200', wording: 'v1' })
    expect(await actionByType(res)).toBe('予約できたと表示する')
  })

  it('type の型が違えば、ないものとしてステータスで扱う', async () => {
    const res = new Response('{"type":123}', {
      status: 409,
      headers: { 'content-type': 'application/problem+json' },
    })
    expect(await actionByType(res)).toBe('「予約できませんでした」と表示する')
  })

  it('HTML の 502 は、結果が分からないと扱う', async () => {
    const res = await createBrokenProxy().request('/x')
    expect(await actionByType(res)).toBe(
      '結果が分からないので、予約の一覧を確かめる',
    )
  })
})

describe('エラーの応答', () => {
  it('入力の誤りをまとめて返す', async () => {
    const res = await post(
      '/events',
      '{"title":"","capacity":0,"startsAt":"x"}',
    )
    expect(res.status).toBe(422)
    const body = (await res.json()) as { errors: { pointer: string }[] }
    expect(body.errors.map((e) => e.pointer)).toEqual([
      '#/title',
      '#/capacity',
      '#/startsAt',
    ])
  })

  it('JSON として読めなければ 400', async () => {
    expect((await post('/events', '{')).status).toBe(400)
  })

  it('内部の失敗の内容を応答に出さない', async () => {
    const res = await createApp().request('/events/evt_broken')
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('SELECT')
  })
})
