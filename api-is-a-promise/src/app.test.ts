import { describe, expect, it } from 'vitest'
import { createApp, type Shape } from './app.js'
import { seatMessage, type StudyEvent } from './old-client.js'
import { studyEventSchema } from './validating-client.js'

async function get(shape: Shape): Promise<unknown> {
  const res = await createApp(shape).request('/events/evt_1')
  expect(res.status).toBe(200)
  return res.json()
}

describe('古いクライアントから見た応答', () => {
  it('変更前の形なら満席と表示する', async () => {
    const event = (await get('original')) as StudyEvent
    expect(seatMessage(event)).toBe('満席')
  })

  it('項目名を変えると、満席なのに予約できると表示する', async () => {
    const event = (await get('renamed')) as StudyEvent
    expect(seatMessage(event)).toBe('予約できます')
  })

  it('古い項目を残して足せば、満席と表示する', async () => {
    const event = (await get('both')) as StudyEvent
    expect(seatMessage(event)).toBe('満席')
  })

  it('検証するクライアントは、項目名を変えた応答を受け付けない', async () => {
    expect(studyEventSchema.safeParse(await get('renamed')).success).toBe(false)
    expect(studyEventSchema.safeParse(await get('both')).success).toBe(true)
  })
})

it('主催者のメールアドレスは応答に出さない', async () => {
  expect(await get('original')).not.toHaveProperty('organizerEmail')
})
