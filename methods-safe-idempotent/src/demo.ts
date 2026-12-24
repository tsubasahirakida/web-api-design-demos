import { createApp } from './app.js'
import { listen } from './listen.js'
import { patchEvent, renameByPut } from './old-client.js'

async function run(label: string, scenario: (url: string) => Promise<void>) {
  const server = await listen(createApp())
  try {
    console.log(`\n--- ${label}`)
    await scenario(server.url)
  } finally {
    await server.close()
  }
}

// 要求を送り、ステータスと本文を1行で出す
async function send(url: string, method: string, path: string, body?: unknown) {
  const res = await fetch(`${url}${path}`, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? null : JSON.stringify(body),
  })
  const text = await res.text()
  console.log(`${method} ${path} -> ${res.status} ${text}`.trimEnd())
}

await run('1. POST を2回送る', async (url) => {
  const path = '/events/evt_2/reservations'
  await send(url, 'POST', path, { userId: 'usr_1' })
  await send(url, 'POST', path, { userId: 'usr_1' })
  await send(url, 'GET', path)
})

await run('2. PUT と DELETE を2回送る', async (url) => {
  const attendee = '/events/evt_2/attendees/usr_1'
  await send(url, 'PUT', attendee)
  await send(url, 'PUT', attendee)
  await send(url, 'GET', '/events/evt_2/attendees')
  await send(url, 'DELETE', '/exports/exp_1')
  await send(url, 'DELETE', '/exports/exp_1')
})

await run('3. 古いクライアントが、全体を PUT する', async (url) => {
  await send(url, 'GET', '/events/evt_2')
  await renameByPut(url, 'evt_2', '型の勉強会（第2回）')
  await send(url, 'GET', '/events/evt_2')
})

await run('4. 変える項目だけを PATCH する', async (url) => {
  await patchEvent(url, 'evt_2', { title: '型の勉強会（第2回）' })
  await send(url, 'GET', '/events/evt_2')
  await patchEvent(url, 'evt_2', { venue: null })
  await send(url, 'GET', '/events/evt_2')
})

await run('5. QUERY で検索する', async (url) => {
  const condition = JSON.stringify({ titleContains: '型', minCapacity: 10 })
  // 文字列の本文には fetch が text/plain を付けるので、
  // Content-Type なしを試すときは、バイト列で送る
  const cases: [string, Record<string, string>, BodyInit][] = [
    [
      'Content-Type: application/json',
      { 'content-type': 'application/json' },
      condition,
    ],
    ['Content-Type: text/plain', { 'content-type': 'text/plain' }, condition],
    ['Content-Type なし', {}, new TextEncoder().encode(condition)],
  ]
  for (const [label, headers, body] of cases) {
    const res = await fetch(`${url}/events`, {
      method: 'QUERY',
      headers,
      body,
    })
    console.log(`QUERY /events（${label}） ${condition}`)
    console.log(`  -> ${res.status} ${await res.text()}`)
    console.log(`  accept-query: ${res.headers.get('accept-query')}`)
  }
})
