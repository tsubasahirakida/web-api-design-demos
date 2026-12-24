import { readdir, readFile, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { format } from 'prettier'
import { describe, expect, it } from 'vitest'
import { createApp } from './app.js'
import { checkResponse, closed } from './contract.js'
import { generate } from './generate.js'
import { loadSpec, specPath } from './spec.js'

// テストだけ、書いていない項目を禁止して照らす
const spec = closed(loadSpec())
const event = { path: '/events/{eventId}', method: 'get' }
const reserve = { path: '/events/{eventId}/reservations', method: 'post' }

const get = (eventId: string) => () => createApp().request(`/events/${eventId}`)

const post = (body: string, eventId: string) => () =>
  createApp().request(`/events/${eventId}/reservations`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  })

// 仕様に書いた、操作とステータスの組を1つずつ呼ぶ
const calls = [
  { operation: event, status: 200, send: get('evt_1') },
  { operation: event, status: 404, send: get('evt_999') },
  { operation: reserve, status: 201, send: post('{}', 'evt_1') },
  { operation: reserve, status: 400, send: post('{', 'evt_1') },
  { operation: reserve, status: 404, send: post('{}', 'evt_999') },
  { operation: reserve, status: 422, send: post('{"note":1}', 'evt_1') },
]

describe('実際の応答が、仕様のとおり', () => {
  it.each(calls)(
    '$operation.method $operation.path の $status',
    async ({ operation, status, send }) => {
      const res = await send()
      expect(res.status).toBe(status)
      expect(await checkResponse(spec, operation, res)).toEqual([])
    },
  )

  it('仕様のステータスは、すべて呼んでいる', () => {
    const documented = Object.entries(spec.paths).flatMap(([path, item]) =>
      Object.entries(item).flatMap(([method, operation]) =>
        Object.keys(operation.responses).map((s) => `${method} ${path} ${s}`),
      ),
    )
    const called = calls.map(
      (c) => `${c.operation.method} ${c.operation.path} ${c.status}`,
    )
    expect(called.sort()).toEqual(documented.sort())
  })

  it.each(['capacity-as-string', 'no-reserved-count', 'leaks-email'] as const)(
    '%s は不合格',
    async (variant) => {
      const res = await createApp(variant).request('/events/evt_1')
      expect(await checkResponse(spec, event, res)).not.toEqual([])
    },
  )
})

it('生成した型が、今の仕様と一致する', async () => {
  const normalize = async (file: URL) =>
    format(await readFile(file, 'utf8'), {
      parser: 'typescript',
      semi: false,
      singleQuote: true,
    })
  const tmp = new URL('../.tmp/test/', import.meta.url)
  try {
    await generate(fileURLToPath(specPath), fileURLToPath(tmp))
    const names = await readdir(tmp)
    const generated = new URL('./generated/', import.meta.url)
    expect((await readdir(generated)).sort()).toEqual(names.sort())
    for (const name of names) {
      const committed = new URL(`./generated/${name}`, import.meta.url)
      expect(await normalize(committed)).toBe(
        await normalize(new URL(name, tmp)),
      )
    }
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
})
