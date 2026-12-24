import { expect, it } from 'vitest'
import { createApp } from './app.js'
import { oldLabel, tolerantLabel } from './client.js'

it('数値の ID は桁が落ち、文字列の ID は落ちない', async () => {
  const app = createApp()
  const legacy = await app.request('/legacy/events/1')
  expect(((await legacy.json()) as { id: number }).id).toBe(9007199254740992)

  const res = await app.request('/events/1')
  expect(await res.json()).toMatchObject({ id: '9007199254740993' })
})

it('古いクライアントは、知らない状態を予約済みと表示する', () => {
  expect(oldLabel('waitlisted')).toBe('予約済み')
  expect(tolerantLabel('waitlisted')).toContain('確認できません')
})

it('値がない項目は、省かずに null を返す', async () => {
  const res = await createApp().request('/events/1')
  expect(await res.json()).toHaveProperty('cancelledAt', null)
})
